import { spawn } from "node:child_process";
import { readFile } from "node:fs/promises";
import { count, dict, dicts, fail, flagBool, flagList, flagString, head, oneLine, readStdinText, str, usage, view, type Command, type Dict, type Group, type Output, type Parsed } from "axi-site-kit";
import { toolAnswer } from "../../tools.ts";
import { api } from "./api.ts";

const BIN = "notion-axi";

const BODY_FLAGS = [
  { name: "body", type: "string", value: "<json>", desc: "The whole body as JSON; `@<file>` reads a file, `-` reads stdin" },
  { name: "param", short: "p", type: "repeat", value: "<key=value>", desc: "One member of the body (a dot goes down a level; JSON when it parses as JSON, else text); repeat for more" },
] as const;

function put(into: Dict, way: string, text: string): void {
  let value: unknown = text;
  try {
    value = JSON.parse(text);
  } catch {
    // a plain word
  }
  const keys = way.split(".");
  let at = into;
  for (const key of keys.slice(0, -1)) at = (at[key] = dict(at[key])) as Dict;
  at[keys.at(-1) as string] = value;
}

const pair = (item: string): [string, string] => {
  const at = item.indexOf("=");
  return at > 0 ? [item.slice(0, at), item.slice(at + 1)] : usage(`'${item}' is not <key>=<value>`);
};

async function bodyOf(parsed: Parsed): Promise<Dict> {
  const given = flagString(parsed, "body");
  const text = given === "-" ? await readStdinText() : given?.startsWith("@") ? await readFile(given.slice(1), "utf8").catch(() => fail("IO_ERROR", `could not read ${given.slice(1)}`)) : given;
  let body: Dict = {};
  if (text?.trim()) {
    try {
      const read: unknown = JSON.parse(text);
      if (typeof read !== "object" || read === null || Array.isArray(read)) usage("the body is not a JSON object");
      body = read as Dict;
    } catch (error) {
      if (!(error instanceof SyntaxError)) throw error;
      usage(`--body is not JSON: ${error.message}`);
    }
  }
  for (const item of flagList(parsed, "param")) put(body, ...pair(item));
  return body;
}

const VERBS = ["get", "post", "patch", "delete"] as const;

const rest: Command = {
  spec: {
    path: "raw rest",
    summary: "Send any request of the official API (api.notion.com/v1) and print its answer",
    positionals: [
      { name: "method", desc: "GET, POST, PATCH or DELETE", required: true },
      { name: "path", desc: "The path after /v1/, with its query if it has one", required: true },
    ],
    flags: [...BODY_FLAGS, { name: "query", type: "repeat", value: "<key=value>", desc: "One query parameter; repeat for more" }, { name: "dry-run", type: "boolean", desc: "Show the request; send nothing" }],
    examples: [`${BIN} raw rest GET users/me`, `${BIN} raw rest PATCH blocks/<id> --body '{"to_do":{"checked":true}}'`],
    screen: { none: "it prints one raw answer" },
  },
  run: async (parsed) => {
    const verb = (parsed.positionals[0] as string).toLowerCase() as (typeof VERBS)[number];
    if (!VERBS.includes(verb)) usage(`'${parsed.positionals[0]}' is no method`, ["GET, POST, PATCH or DELETE"]);
    const [path = "", inline = ""] = (parsed.positionals[1] as string).replace(/^https:\/\/api\.notion\.com/, "").replace(/^\/?(v1\/)?/, "").split("?");
    // A name given more than once is a list (`filter_properties`).
    const query: Record<string, string | string[]> = {};
    for (const [key, value] of [...new URLSearchParams(inline), ...flagList(parsed, "query").map(pair)]) {
      const had = query[key];
      query[key] = had === undefined ? value : [...(Array.isArray(had) ? had : [had]), value];
    }
    const body = await bodyOf(parsed);
    const bare = verb === "get" || verb === "delete";
    if (bare && Object.keys(body).length) usage(`a ${verb.toUpperCase()} takes no body`, ["Give its parameters with --query"]);
    const input = { path: { path }, query, ...(bare ? {} : { body }) };
    if (flagBool(parsed, "dry-run")) return { dry_run: true, would_send: await api.plan(`rest-raw-${verb}`, input) } as Output;
    return { answer: await api.call(`rest-raw-${verb}`, input) } as Output;
  },
};

const mcpTools = async (): Promise<Dict[]> => dicts(dict(dict(await api.call("mcp-tools", { body: {} })).result).tools);
/** Enough to choose by; the whole text is one call away. */
const brief = (text: string, max: number): string => ((line) => (line.length > max ? `${line.slice(0, max).replace(/\s+\S*$/, "")}...` : line))(oneLine(text));
const bare = (name: string): string => name.replace(/^notion-/, "");

const tools: Command = {
  spec: {
    path: "raw tools",
    summary: "List the tools of the MCP server, or show one with its whole description and schema",
    positionals: [{ name: "tool", desc: "One tool, with or without `notion-` in front" }],
    examples: [`${BIN} raw tools`, `${BIN} raw tools update-page`],
    screen: { none: "it describes another interface" },
  },
  run: async (parsed) => {
    const all = await mcpTools();
    const wanted = parsed.positionals[0];
    if (wanted) {
      const one = all.find((tool) => bare(str(tool.name)) === bare(wanted)) ?? fail("NOT_FOUND", `the MCP server has no tool '${wanted}'`, [`They are: ${all.map((tool) => bare(str(tool.name))).join(", ")}`]);
      return { ...head(view(`MCP tool ${bare(str(one.name))}`)), description: str(one.description), schema: one.inputSchema, help: [`${BIN} raw mcp ${bare(str(one.name))} -p <argument>=<value>`] } as Output;
    }
    return {
      ...head(view("tools of the MCP server")),
      count: count(all.length, all.length, "tool"),
      tools: all.map((tool) => ({ name: bare(str(tool.name)), arguments: Object.keys(dict(dict(tool.inputSchema).properties)).filter((name) => name !== "workspace").join(" "), what: brief(str(tool.description), 90) })),
      help: [`Run \`${BIN} raw tools <tool>\` for its schema`, `Run \`${BIN} raw mcp <tool> -p <argument>=<value>\` to call one`],
    };
  },
};

const mcp: Command = {
  spec: {
    path: "raw mcp",
    summary: "Call any tool of the MCP server and print its answer",
    positionals: [{ name: "tool", desc: "The tool, with or without `notion-` in front", required: true }],
    flags: [...BODY_FLAGS, { name: "dry-run", type: "boolean", desc: "Show the request; send nothing" }],
    examples: [`${BIN} raw mcp get-self`, `${BIN} raw mcp fetch -p id=<id or link>`],
    screen: { none: "it prints one raw answer" },
  },
  run: async (parsed) => {
    const input = { body: { name: `notion-${bare(parsed.positionals[0] as string)}`, arguments: await bodyOf(parsed) } };
    if (flagBool(parsed, "dry-run")) return { dry_run: true, would_send: await api.plan("mcp-raw", input) } as Output;
    return { answer: toolAnswer(await api.call("mcp-raw", input)) } as Output;
  },
};

const guide: Command = {
  spec: {
    path: "raw guide",
    summary: "Read a guide of the MCP server: the markdown of pages, the language of views, layouts, queries, workflows",
    positionals: [{ name: "name", desc: "The guide as the list prints it; without one, the list" }],
    examples: [`${BIN} raw guide`, `${BIN} raw guide view-dsl-spec`],
    screen: { none: "it prints a manual" },
  },
  run: async (parsed) => {
    const all = dicts(dict(dict(await api.call("mcp-resources", { body: {} })).result).resources);
    const name = (uri: unknown): string => str(uri).replace(/^notion:\/\/(docs\/)?/, "");
    const wanted = parsed.positionals[0];
    if (!wanted) return { ...head(view("guides of the MCP server")), count: count(all.length, all.length, "guide"), guides: all.map((one) => ({ name: name(one.uri), what: brief(str(one.description, str(one.name)), 110) })), help: [`Run \`${BIN} raw guide <name>\` to read one`] };
    const one = all.find((entry) => name(entry.uri) === name(wanted)) ?? fail("NOT_FOUND", `no guide is called '${wanted}'`, [`They are: ${all.map((entry) => name(entry.uri)).join(", ")}`]);
    const read = dicts(dict(dict(await api.call("mcp-resource", { body: { uri: str(one.uri) } })).result).contents);
    return { guide: name(one.uri), text: read.map((part) => str(part.text)).join("\n") };
  },
};

const page: Command = {
  spec: {
    path: "raw page",
    summary: "Call any endpoint of the page's own API (app.notion.com/api/v3) and print its answer",
    positionals: [{ name: "endpoint", desc: "Its name, such as getSpaces", required: true }],
    flags: [...BODY_FLAGS, { name: "dry-run", type: "boolean", desc: "Show the request; send nothing" }],
    examples: [`${BIN} raw page getUserAnalyticsSettings`, `${BIN} raw page getActiveExportTasks -p spaceId=<workspace id>`],
    screen: { none: "it prints one raw answer" },
  },
  run: async (parsed) => {
    const input = { path: { endpoint: (parsed.positionals[0] as string).replace(/^.*\/api\/v3\//, "") }, body: await bodyOf(parsed) };
    if (flagBool(parsed, "dry-run")) return { dry_run: true, would_send: await api.plan("page-raw", input) } as Output;
    return { answer: await api.call("page-raw", input) } as Output;
  },
};

const ntn: Command = {
  spec: {
    path: "raw ntn",
    summary: "Run Notion's own command line tool with any arguments: workers, Notion as code, connection tokens",
    positionals: [{ name: "arguments", desc: "Everything after `--` goes to ntn as it is", variadic: true, required: true }],
    examples: [`${BIN} raw ntn -- workers list`, `${BIN} raw ntn -- notion-as-code --help`],
    screen: { none: "it prints what ntn prints" },
  },
  run: async (parsed) => {
    const { code, text } = await new Promise<{ code: number; text: string }>((resolve, reject) => {
      const child = spawn("ntn", parsed.positionals, { stdio: ["ignore", "pipe", "pipe"], env: { ...process.env, NO_COLOR: "1" } });
      let said = "";
      for (const stream of [child.stdout, child.stderr]) stream.on("data", (data: Buffer) => (said += data.toString("utf8")));
      child.on("error", reject);
      child.on("close", (ended) => resolve({ code: ended ?? 1, text: said.trim() }));
    }).catch(() => fail("IO_ERROR", "the command `ntn` is not installed", ["It is Notion's own tool: `curl -fsSL https://ntn.dev | bash`"]));
    if (code !== 0) process.exitCode = 1;
    return { ...(code ? { exit: code } : {}), ntn: text || "(it printed nothing)" };
  },
};

const raw: Group = {
  name: "raw",
  summary: "Every endpoint of the official API, every tool and guide of the MCP server, every endpoint of the page and Notion's own command line tool, by their own names",
  subcommands: { rest, mcp, tools, guide, page, ntn },
};

export default raw;
