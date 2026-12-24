import { existsSync, readFileSync, statSync } from "node:fs";
import { basename } from "node:path";
import { flagBool, flagList, flagString } from "../args.ts";
import type { Command, Output } from "../command.ts";
import { fail, usage } from "../errors.ts";
import type { Api, CallInput, Operation } from "../http.ts";
import type { Dict } from "../json.ts";

/** `key=value` pairs; a value that parses as JSON is sent as that JSON value, anything else as text. */
function pairs(items: string[], flag: string, json: boolean): Dict {
  const out: Dict = {};
  for (const item of items) {
    const eq = item.indexOf("=");
    if (eq <= 0) usage(`--${flag} takes key=value`);
    const raw = item.slice(eq + 1);
    let value: unknown = raw;
    if (json) {
      try {
        value = JSON.parse(raw);
      } catch {
        value = raw;
      }
    }
    out[item.slice(0, eq)] = value;
  }
  return out;
}

function identity(op: Operation): string {
  const d = op.discriminator;
  return `${op.method} ${op.host ? `${op.host}:` : ""}${op.path}${d ? ` [${d.in} ${d.key}=${d.value}]` : ""}`;
}

/** The escape hatch: any declared operation, called directly. Also how the maintain flow looks at one raw answer. */
export function apiCommand<Id extends string>(api: Api<Id>): Command {
  const site = api.site;
  const bin = site.bin;
  const ids = Object.keys(api.operations);
  const uploads = Object.values<Operation>(api.operations).some((op) => op.body === "bytes");
  const spaces = Object.values(site.hosts ?? {}).some((host) => host.spaces);
  return {
    spec: {
      path: "api",
      summary: `Call one declared operation of ${site.name} and print its raw answer; --list shows the operations`,
      positionals: [{ name: "operation", desc: "Operation id as `api --list` prints it" }],
      flags: [
        { name: "list", type: "boolean", desc: "List the declared operations and what each sends" },
        { name: "path", type: "repeat", value: "<key=value>", desc: "Value for a {name} segment of the path; repeat for more" },
        { name: "query", type: "repeat", value: "<key=value>", desc: "Query parameter; repeat for more" },
        { name: "param", short: "p", type: "repeat", value: "<key=value>", desc: "Body value (JSON when it parses as JSON, else text); repeat for more" },
        { name: "file", type: "repeat", value: "<field=path>", desc: `File part of a multipart operation; repeat for more${uploads ? ". For an upload: the one file, its type after a semicolon (file=a.png;image/png)" : ""}` },
        ...(uploads ? [{ name: "header", type: "repeat", value: "<name=value>", desc: "Header of an upload that differs from call to call; repeat for more" } as const] : []),
        ...(spaces ? [{ name: "space", type: "string", value: "<name>", desc: "For an operation of one space of the site: its name below the host, or its own domain" } as const] : []),
        { name: "dry-run", type: "boolean", desc: "Show the exact request; send nothing" },
      ],
      notes: [
        "The operation is sent as declared, once for a write (`api --list` says which is which), and its raw answer is printed",
        "Prefer the named commands: they name the target, add position and next steps. This is for what they do not cover yet, and for the maintain flow",
      ],
      examples: [`${bin} api --list`, `${bin} api ${ids[0] ?? "<operation>"}`, `${bin} api <operation> --path id=12 -p title="New title" --dry-run`],
    },
    run: async (parsed): Promise<Output> => {
      if (flagBool(parsed, "list")) {
        return {
          operations: Object.entries<Operation>(api.operations).map(([id, op]) => ({ operation: id, kind: op.write ? "write" : op.auth ? "sign-in" : "read", sends: identity(op), ...(op.summary ? { what: op.summary } : {}) })),
          help: [`Run \`${bin} api <operation> --dry-run\` to see the exact request of one`],
        };
      }
      const id = parsed.positionals[0];
      if (!id) usage("`api` needs an operation id", [`Run \`${bin} api --list\``]);
      const op = api.operations[id as Id] as Operation | undefined;
      if (!op) usage("no such operation", [`operations: ${ids.join(", ")}`]);
      const input: CallInput = {};
      const path = pairs(flagList(parsed, "path"), "path", false) as Record<string, string>;
      const query = pairs(flagList(parsed, "query"), "query", false) as Record<string, string>;
      const body = pairs(flagList(parsed, "param"), "param", true);
      if (Object.keys(path).length) input.path = path;
      if (Object.keys(query).length) input.query = query;
      if (Object.keys(body).length) input.body = body;
      const space = spaces ? flagString(parsed, "space") : undefined;
      if (space) {
        if (!site.hosts?.[op.host ?? ""]?.spaces) usage("--space is for operations of one space of the site only", [`Run \`${bin} api --list\``]);
        input.space = space;
      }
      const files = pairs(flagList(parsed, "file"), "file", false) as Record<string, string>;
      if (Object.keys(files).length) {
        if (op.body !== "multipart" && op.body !== "bytes") usage("--file is for multipart and upload operations only", [`Run \`${bin} api --list\``]);
        input.files = {};
        for (const [field, given] of Object.entries(files)) {
          const [, file, type] = (op.body === "bytes" && /^(.+);([\w.+-]+\/[\w.+-]+)$/.exec(given)) || [undefined, given, undefined];
          if (!existsSync(file) || !statSync(file).isFile()) fail("IO_ERROR", `no such file for --file ${field}`, ["Give the path of an existing file"]);
          input.files[field] = { name: basename(file), data: readFileSync(file), ...(type ? { type } : {}) };
        }
      }
      if (op.body === "bytes" && Object.keys(files).length !== 1) usage("an upload takes exactly one --file file=<path>");
      const headers = uploads ? (pairs(flagList(parsed, "header"), "header", false) as Record<string, string>) : {};
      if (Object.keys(headers).length) {
        if (op.body !== "bytes") usage("--header is for upload operations only", [`Run \`${bin} api --list\``]);
        input.headers = headers;
      }
      const missing = [...op.path.matchAll(/\{\+?([^}]+)\}/g)].map((m) => m[1] as string).filter((name) => !(name in path));
      if (missing.length) usage(`this operation needs --path ${missing.map((name) => `${name}=<value>`).join(" --path ")}`);
      if (flagBool(parsed, "dry-run")) return { dry_run: "nothing was sent", would_send: await api.client().plan(id, input) };
      const { data, response } = await api.client().exchange(id, input);
      const out: Output = { operation: id, status: response.status, answer: data ?? "(empty)" };
      if (op.write) out.outcome = "accepted";
      return out;
    },
  };
}
