import { chmodSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { flagBool, flagString } from "../args.ts";
import type { Command } from "../command.ts";
import { fail } from "../errors.ts";
import { describeValue } from "../analysis/creds.ts";
import { core } from "../core/instance.ts";
import type { DecodedBody } from "../ledger/model.ts";
import { findRecord, readBody } from "../ledger/store.ts";
import { BIN } from "../version.ts";
import { carry, cut, open, SITE_ARG } from "./common.ts";

const PREVIEW = 1500;
/** The most of one body that any flag prints into the conversation: a whole body goes to a file (--out). */
const FULL_CAP = 8000;

/** The stored content of a body as text: the characters that were sent or received. */
function bodyText(b: DecodedBody | null | undefined): string | null {
  if (!b || b.kind === "none") return null;
  if (b.fields) return b.fields.map(([k, v]) => `${k}=${v}`).join("&");
  if (b.parts) return b.parts.map((p) => (p.file ? `${p.name}: file ${JSON.stringify(p.file.name)} (${p.file.type || "no type"}, ${p.file.size} bytes)` : `${p.name}=${p.value ?? ""}`)).join("\n");
  if (b.text !== undefined) return b.text;
  return null;
}

const command: Command = {
  spec: {
    path: "show",
    summary: "One captured request: what was sent, what came back, and its shapes",
    positionals: [SITE_ARG, { name: "seq", desc: "Sequence number from `list`", required: true }],
    flags: [
      { name: "body", type: "boolean", desc: "Print the request and response bodies as they were (first 1500 characters each)" },
      { name: "full", type: "boolean", desc: `With --body: print up to ${FULL_CAP} characters of each body instead of ${PREVIEW}` },
      { name: "out", type: "string", value: "<file>", desc: "Write the complete bodies to this file (mode 0600) instead of printing them" },
    ],
    examples: [`${BIN} show shop 12`, `${BIN} show shop 12 --body`, `${BIN} show shop 12 --body --full`],
    notes: [
      "Bodies are stored as they were sent and received, nothing masked. A response over 524288 characters is cut (a document over 1.2 million); the shape is taken before the cut",
      `No flag prints a whole large body into the conversation: --full stops at ${FULL_CAP} characters. Use the shape, or --out <file> and a tool that reads the file`,
    ],
  },
  run: async (parsed) => {
    const { site, analysis } = open(parsed);
    const rec = findRecord(site, parsed.positionals[1] as string);
    const body = readBody(site, rec.n);
    const ep = analysis.byN.get(rec.n);
    const withBody = flagBool(parsed, "body") || flagBool(parsed, "full") || flagString(parsed, "out") !== undefined;
    const full = flagBool(parsed, "full");
    const c = carry(parsed);
    const request: Record<string, unknown> = {
      seq: rec.n,
      action: rec.action ?? "none (background)",
      ...(rec.feature !== undefined ? { feature: rec.feature } : {}),
      ...(rec.write !== undefined ? { write: rec.write } : {}),
      time: rec.t,
      kind: rec.kind,
      method: rec.method,
      url: rec.url,
      status: rec.status ?? "none",
      ...(rec.error ? { error: rec.error } : {}),
      ...(rec.note ? { note: rec.note } : {}),
      ...(rec.dur !== undefined ? { ms: rec.dur } : {}),
      endpoint: ep ? `${ep.id} ${ep.identity}` : "",
      ...(ep?.noise ? { noise: `${ep.noise.class}: ${ep.noise.why}` } : {}),
      ...(rec.cred ? { cookies: rec.cred === "omit" ? "not sent (credentials: omit)" : `browser-attached if any (credentials: ${rec.cred}); never visible to the capture` } : {}),
      capture: `${rec.cap} seq ${rec.seq} (${rec.src}${rec.via ? `; sent while ${rec.via}() repeated the page's start-up in a frame` : ""})`,
      ...(rec.page ? { page: rec.page } : {}),
    };
    const out: Record<string, unknown> = { request };
    if (Object.keys(rec.headers).length) out.headers_set_by_page = rec.headers;
    if (rec.creds?.length) out.credentials = rec.creds.map((x) => ({ where: x.at, value: describeValue(x.v), source: x.src ? x.src.expr : "unknown" }));
    const reqBody = body?.request.body;
    out.sent = reqBody && reqBody.kind !== "none" ? { kind: reqBody.kind, ...(rec.req.ctype ? { content_type: rec.req.ctype } : {}), ...(reqBody.size !== undefined ? { size: reqBody.size } : {}), shape: core.bodySig({ ...reqBody, shape: reqBody.shape }).replace(/^json/, "") || reqBody.kind } : "no body";
    const res = body?.response;
    out.received = res
      ? {
          kind: res.kind,
          ...(res.ctype ? { content_type: res.ctype } : {}),
          ...(res.size !== undefined ? { size: res.size } : res.bytes !== undefined ? { size: res.bytes } : {}),
          ...(res.truncated ? { stored: `cut: the first ${res.text?.length ?? 0} of ${res.size ?? "?"} characters` } : {}),
          ...(res.streaming ? { streaming: true } : {}),
          ...(res.redirected ? { redirected_to: res.redirected } : {}),
          ...(res.kind === "json" ? { shape: core.sig(res.shape, 6, 40) } : {}),
          ...(res.headers && Object.keys(res.headers).length ? { headers: res.headers } : {}),
        }
      : "no response recorded";
    if (rec.issued?.length) out.credentials_in_response = rec.issued.map((x) => ({ where: x.at, value: describeValue(x.v) }));
    if (rec.frames) out.frames = `${rec.frames.out} sent, ${rec.frames.in} received${rec.frames.dropped ? `, ${rec.frames.dropped} not stored (over the per-socket cap)` : ""}`;
    const help: string[] = [];
    if (withBody) {
      let truncated = false;
      let over = false;
      const whole: string[] = [];
      const add = (key: string, text: string | null): void => {
        if (text === null) return;
        const shown = cut(text, full ? FULL_CAP : PREVIEW);
        truncated ||= shown.cut;
        over ||= shown.cut && full;
        out[key] = shown.text;
        whole.push(`## ${key}\n${text}\n`);
      };
      add("request_body", bodyText(reqBody));
      add("response_body", bodyText(res));
      if (body?.frames?.length) {
        const lines = body.frames.map((f) => `${f.d === "out" ? ">" : "<"} +${f.t}ms ${f.event ? `[${f.event}] ` : ""}${f.text ?? `binary(${f.size})`}`);
        add("frame_log", lines.join("\n"));
      }
      const outFile = flagString(parsed, "out");
      if (outFile) {
        const file = resolve(outFile);
        try {
          writeFileSync(file, whole.join("\n"), { mode: 0o600 });
          chmodSync(file, 0o600);
        } catch (error) {
          fail("IO_ERROR", `cannot write ${file}: ${(error as Error).message}`);
        }
        for (const key of ["request_body", "response_body", "frame_log"]) delete out[key];
        out.bodies_written = `${whole.reduce((n, t) => n + t.length, 0)} characters to ${file} (raw, mode 0600); nothing of them is printed here`;
      } else if (over) help.push(`Bodies are never printed whole. Run \`${BIN} show ${site.name} ${rec.n} --body --out <file>${c}\` to write the complete bodies to a file`);
      else if (truncated) help.push(`Run \`${BIN} show ${site.name} ${rec.n} --body --full${c}\` for up to ${FULL_CAP} characters, or --out <file> for the complete bodies`);
    } else if ((reqBody && reqBody.kind !== "none") || (res && res.kind !== "none") || body?.frames?.length) {
      help.push(`Run \`${BIN} show ${site.name} ${rec.n} --body${c}\` for the bodies`);
    }
    if (ep && ep.records.length > 1) {
      const other = ep.records.find((r) => r.n !== rec.n);
      if (other) help.push(`Run \`${BIN} diff ${site.name} ${rec.n} ${other.n}${c}\` to tell parameters from constants`);
    }
    if (help.length) out.help = help;
    return out;
  },
};

export default command;
