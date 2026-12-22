import { createHash } from "node:crypto";
import { requestCreds, responseIssued } from "../analysis/creds.ts";
import type { DecodedBody } from "../core/core.ts";
import { core } from "../core/instance.ts";
import { fail } from "../errors.ts";
import type { DrainEnvelope, Frame, PageSource, ResponseInfo, ShimRecord } from "../shim/page.ts";
import { BIN } from "../version.ts";
import type { BodyFile, CaptureInfo, IndexRecord } from "./model.ts";
import type { Site } from "./store.ts";

export { core };

/** Stored characters per body when the source has no cap of its own (HAR). A document is kept whole up to `doc`. */
const HAR_CAPS = { req: 65536, res: 524288, doc: 1_200_000, frame: 4096, frames: 200 };

export interface IngestSummary {
  source: "drain" | "har" | "netlog";
  /** Page snapshots stored by this ingest. */
  snaps: number;
  /** Rows of a network listing whose request the ledger already holds. */
  known?: number;
  frames: number;
  added: number;
  updated: number;
  duplicates: number;
  /** Ledger sequence numbers touched by this ingest. */
  first?: number;
  last?: number;
  /** One line per capture: how its own sequence numbers map to the ledger's. */
  mapping: string[];
  remaining: number;
  lost: number;
  /** Calls the recorder did not see. `covered`: those whose operation was captured by another request, so the ledger holds it. */
  missed: { bypassed: number; beforeInstall: number; covered: number };
  replaced: string[];
  warnings: string[];
}

const hashOf = (text: string): string => createHash("sha1").update(text).digest("hex");

const FRAME = /RECON1:(\d+):([0-9a-f]{8}):([A-Za-z0-9_-]*):1NOCER/g;
const FRAME_START = /RECON1:\d+:[0-9a-f]{8}:/g;

/** Where a lost frame began, from the line above it. */
const since = (text: string): string => {
  const first = /recon-drain 2 \|[^|]*\| \d+ records \(seq (\d+)-/.exec(text)?.[1];
  return first ? `since:${first},` : "";
};

/**
 * Find drain frames anywhere in a text. The alphabet of a frame survives
 * every wrapper a harness puts around a tool result (JSON string escaping,
 * content-block arrays, trailers), so no wrapper has to be understood.
 */
export function extractEnvelopes(text: string): DrainEnvelope[] {
  const envelopes: DrainEnvelope[] = [];
  let complete = 0;
  for (const match of text.matchAll(FRAME)) {
    complete++;
    const [, length, sum, b64] = match as unknown as [string, string, string, string];
    if (b64.length !== Number(length) || core.checksum(b64) !== sum) {
      fail("BAD_INPUT", `a drain frame is damaged: ${b64.length} of ${length} characters arrived, or its checksum does not match`, [
        `Drain again and ingest the new file: __recon.drain({mode:"full",all:true${since(text).replace(/^(.+),$/, ",$1")}})`,
      ]);
    }
    let parsed: DrainEnvelope;
    try {
      parsed = JSON.parse(Buffer.from(b64, "base64url").toString("utf8")) as DrainEnvelope;
    } catch {
      fail("BAD_INPUT", "a drain frame does not decode to JSON", ['Drain again and ingest the new file: __recon.drain({mode:"full",all:true})']);
    }
    if (parsed.format !== "recon-drain" || parsed.v !== 2 || !Array.isArray(parsed.records)) {
      fail("BAD_INPUT", `a drain frame has an unknown format (${String(parsed.format)} v${String(parsed.v)})`, [`This ${BIN} reads recon-drain v2: install the shim of this build in the page (\`${BIN} shim\`) and drain again`]);
    }
    envelopes.push(parsed);
  }
  const starts = [...text.matchAll(FRAME_START)].length;
  if (starts > complete) {
    fail("BAD_INPUT", `a drain frame is cut off: the file ends (at ${text.length} characters) before the frame does, so the result was truncated before it was saved`, [
      `Nothing was ingested, but the page counts those records as drained. Fetch them again in smaller pieces: __recon.drain({mode:"full",all:true,${since(text)}maxChars:200000}), ingest, and repeat with \`since\` one past the last seq it names while it reports records remaining`,
    ]);
  }
  return envelopes;
}

/** A stored body with the JSON of its text parsed, for analysis. The parsed value is never written. */
export function withValue<T extends DecodedBody | Frame>(body: T): T {
  if (body.kind !== "json" || body.text === undefined || body.truncated || body.value !== undefined) return body;
  const value = core.parseJson(body.text);
  return value === undefined ? body : { ...body, value };
}

/** A body as the ledger stores it: without anything derived. */
function stored<T extends DecodedBody | Frame>(body: T): T {
  if (body.value === undefined) return body;
  const { value: _value, ...rest } = body;
  return rest as T;
}

/** The stored pair for one request, built from a (shim-shaped) record. Values are kept as they are. */
function toLedger(rec: ShimRecord, src: IndexRecord["src"], cap: string, sources: PageSource[], browser?: Record<string, string>): { index: Omit<IndexRecord, "n">; body: Omit<BodyFile, "n"> } {
  const url = rec.url;
  const headers: Record<string, string> = {};
  for (const [k, v] of Object.entries(rec.req.headers ?? {})) headers[k.toLowerCase()] = v;
  const reqBody = withValue(rec.req.body ?? { kind: "none" });
  const response: ResponseInfo | null = rec.res ? withValue({ ...rec.res, headers: Object.fromEntries(Object.entries(rec.res.headers ?? {}).map(([k, v]) => [k.toLowerCase(), v])) }) : null;
  const frames = rec.frames?.map((f) => withValue(f));

  let host = "";
  let path = rec.url;
  let query: [string, string][] = [];
  try {
    const u = new URL(url);
    host = u.host;
    path = u.pathname;
    query = [...u.searchParams.entries()];
  } catch {
    // A URL that does not parse is kept as text; it forms its own endpoint.
  }
  const formFields = reqBody.fields ?? reqBody.parts?.filter((p) => p.value !== undefined).map((p) => [p.name, p.value as string] as [string, string]);
  const disc = core.discriminator(path, query, reqBody.value, formFields);

  const index: Omit<IndexRecord, "n"> = {
    cap,
    seq: rec.seq,
    rev: rec.rev,
    src,
    t: new Date(rec.t).toISOString(),
    kind: rec.kind,
    action: rec.action ?? null,
    method: rec.method,
    url,
    host,
    path,
    headers,
    req: { kind: reqBody.kind },
    res: { kind: response?.kind ?? "none" },
  };
  if (rec.via) index.via = rec.via;
  if (rec.feature !== undefined) index.feature = rec.feature;
  if (rec.write !== undefined) index.write = rec.write;
  if (rec.age !== undefined) index.age = rec.age;
  if (rec.page) index.page = rec.page;
  if (rec.status !== undefined) index.status = rec.status;
  if (rec.error) index.error = rec.error;
  if (rec.note) index.note = rec.note;
  if (rec.dur !== undefined) index.dur = rec.dur;
  if (rec.cred) index.cred = rec.cred;
  if (disc) {
    index.disc = disc.disc;
    index.protocol = disc.protocol;
    if (disc.in && disc.key !== undefined && disc.value !== undefined) index.discAt = { in: disc.in, key: disc.key, value: disc.value };
  }
  if (headers["content-type"]) index.req.ctype = headers["content-type"];
  if (reqBody.size !== undefined) index.req.size = reqBody.size;
  const reqSig = core.bodySig(reqBody);
  if (reqSig) index.req.sig = reqSig;
  if (response) {
    if (response.ctype) index.res.ctype = response.ctype;
    if (response.size !== undefined) index.res.size = response.size;
    if (response.bytes !== undefined) index.res.bytes = response.bytes;
    if (response.truncated) index.res.truncated = true;
    if (response.streaming) index.res.streaming = true;
    if (response.type) index.res.type = response.type;
    const resSig = core.bodySig(response);
    if (resSig) index.res.sig = resSig;
    if (response.text !== undefined) index.res.hash = hashOf(response.text).slice(0, 12);
  }
  const creds = requestCreds(url, headers, reqBody, sources);
  const issued = responseIssued(response, frames);
  if (creds.length) index.creds = creds;
  if (issued.length) index.issued = issued;
  if (rec.frames || rec.fin || rec.fout) index.frames = { out: rec.fout ?? 0, in: rec.fin ?? 0, dropped: rec.fdrop ?? 0 };

  const body: Omit<BodyFile, "n"> = { request: { headers, body: stored(reqBody), ...(browser && Object.keys(browser).length ? { browser } : {}) }, response: response ? stored(response) : null };
  if (frames) body.frames = frames.map(stored);
  return { index, body };
}

// ---- HAR --------------------------------------------------------------------

interface HarNameValue {
  name: string;
  value: string;
}
interface HarEntry {
  startedDateTime?: string;
  time?: number;
  _resourceType?: string;
  _webSocketMessages?: { type: string; time: number; opcode: number; data: string }[];
  request: { method: string; url: string; headers?: HarNameValue[]; cookies?: HarNameValue[]; postData?: { mimeType?: string; text?: string; params?: { name: string; value?: string; fileName?: string; contentType?: string }[] } };
  response: { status: number; headers?: HarNameValue[]; cookies?: HarNameValue[]; content?: { size?: number; mimeType?: string; text?: string; encoding?: string } };
}

/**
 * Request headers a browser sets by itself, or that belong to one connection:
 * not part of what a page chose to send (classes from agent-browser, see NOTICE).
 */
const BROWSER_SET = new Set([
  "host", "content-length", "connection", "accept-encoding", "user-agent", "referer", "origin", "accept-language", "priority", "dnt",
  "upgrade-insecure-requests", "cache-control", "pragma", "te", "if-none-match", "if-modified-since",
]);
const browserSet = (name: string): boolean => BROWSER_SET.has(name) || name.startsWith("sec-") || name.startsWith(":");
const TEXTUAL = /json|text|xml|javascript|urlencoded|graphql|event-stream|html/i;

function harRecord(entry: HarEntry, seq: number): { rec: ShimRecord; browser: Record<string, string> } | null {
  const req = entry.request;
  if (!/^(https?|wss?):/i.test(req.url)) return null;
  const type = (entry._resourceType ?? "har").toLowerCase();
  const rec: ShimRecord = {
    seq,
    nav: 0,
    kind: (type === "ping" ? "beacon" : type === "websocket" ? "ws" : type === "eventsource" ? "sse" : type) as ShimRecord["kind"],
    t: entry.startedDateTime ? Date.parse(entry.startedDateTime) || Date.now() : Date.now(),
    action: null,
    method: req.method.toUpperCase(),
    url: req.url,
    page: "",
    req: { headers: {}, body: { kind: "none" } },
    done: true,
    rev: 1,
    sent: 1,
  };
  // What the browser added by itself is kept apart, so that `headers` means "what the page set" in every capture.
  const browser: Record<string, string> = {};
  for (const h of req.headers ?? []) {
    const name = h.name.toLowerCase();
    if (name === "cookie" || browserSet(name)) browser[name] = h.value;
    else rec.req.headers[name] = h.value;
  }
  // A HAR does not say what the page asked for; a Cookie header says what the browser did.
  rec.cred = "cookie" in browser || (req.cookies?.length ?? 0) > 0 ? "include" : "omit";
  const post = req.postData;
  if (post) {
    const mime = post.mimeType ?? rec.req.headers["content-type"] ?? "";
    if (/multipart/i.test(mime) && post.params?.length) {
      rec.req.body = { kind: "multipart", parts: post.params.map((p) => (p.fileName !== undefined ? { name: p.name, file: { name: p.fileName, type: p.contentType ?? "", size: (p.value ?? "").length } } : { name: p.name, value: (p.value ?? "").slice(0, HAR_CAPS.req) })) };
    } else if (post.text !== undefined) rec.req.body = core.decodeText(post.text, mime, HAR_CAPS.req);
    else if (post.params?.length) rec.req.body = { kind: "form", fields: post.params.map((p) => [p.name, p.value ?? ""]) };
  }
  const res = entry.response;
  rec.status = res.status;
  if (res.status === 0) rec.error = "no response recorded";
  if (typeof entry.time === "number" && entry.time >= 0) rec.dur = Math.round(entry.time);
  const content = res.content ?? {};
  const ctype = content.mimeType ?? res.headers?.find((h) => h.name.toLowerCase() === "content-type")?.value ?? "";
  const info: ResponseInfo = { kind: "none", ctype, headers: {} };
  for (const h of res.headers ?? []) (info.headers as Record<string, string>)[h.name.toLowerCase()] = h.value;
  if (typeof content.size === "number" && content.size >= 0) info.bytes = content.size;
  // A script or a style sheet is code, not an answer: its type and size are kept, its text is not (size, not secrecy).
  // A document is kept: it may carry the page's data (`recon page`).
  const code = ["script", "stylesheet"].includes(type);
  const text = content.text === undefined || content.text === "" ? undefined : content.encoding === "base64" ? (TEXTUAL.test(ctype) ? Buffer.from(content.text, "base64").toString("utf8") : null) : content.text;
  if (code) {
    info.kind = "text";
    if (typeof text === "string") info.size = text.length;
    rec.note = `body not stored: a ${type} is code, not an answer`;
  } else if (typeof text === "string") {
    Object.assign(info, core.decodeText(text, ctype, type === "document" ? HAR_CAPS.doc : HAR_CAPS.res));
    if (info.kind === "form") {
      info.kind = "text";
      info.text = text.slice(0, HAR_CAPS.res);
      delete info.fields;
    }
  } else if (text === null || /^(image|audio|video|font)\//i.test(ctype)) info.kind = "binary";
  rec.res = info;
  const messages = entry._webSocketMessages;
  if (messages?.length) {
    rec.frames = [];
    for (const m of messages) {
      const d = m.type === "send" ? "out" : "in";
      if (d === "out") rec.fout = (rec.fout ?? 0) + 1;
      else rec.fin = (rec.fin ?? 0) + 1;
      if (rec.frames.length >= HAR_CAPS.frames) {
        rec.fdrop = (rec.fdrop ?? 0) + 1;
        continue;
      }
      const frame: Frame = { d, t: Math.round((m.time ?? 0) * 1000 - rec.t), kind: "binary", size: m.data.length };
      if (m.opcode === 1) {
        frame.kind = core.decodeText(m.data, "", HAR_CAPS.frame).kind;
        frame.text = m.data.slice(0, HAR_CAPS.frame);
        if (m.data.length > HAR_CAPS.frame) frame.truncated = true;
      }
      rec.frames.push(frame);
    }
  }
  return { rec, browser };
}

function parseHar(text: string): HarEntry[] | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return null;
  }
  const entries = (parsed as { log?: { entries?: unknown } } | null)?.log?.entries;
  return Array.isArray(entries) ? (entries as HarEntry[]) : null;
}

// ---- a browser tool's network listing -----------------------------------------

interface ListedRow {
  method: string;
  url: string;
  status?: number;
  /** What stands in the status place when it is not a number (`pending`, `failed`). */
  state: string;
  early: boolean;
}

/**
 * Rows of a network listing as the desktop app's browser tool prints them:
 * `[<id>] <METHOD> <url> → <status> [<status text>] [(from an earlier page load)]`,
 * found anywhere in the text (the harness may wrap the result in JSON).
 */
export function parseNetworkLog(text: string): ListedRow[] {
  const rows: ListedRow[] = [];
  const row = /\[[^\]\s]{1,80}\]\s+(GET|POST|PUT|PATCH|DELETE|HEAD|OPTIONS)\s+((?:https?|wss?):\/\/[^\s"\\]+)\s+(?:\u2192|->|\\u2192)\s+(\d{3}|[A-Za-z_()-]+)([^\n\\[]{0,80})/g;
  for (const m of text.matchAll(row)) {
    const state = m[3] as string;
    rows.push({ method: m[1] as string, url: m[2] as string, ...(/^\d{3}$/.test(state) ? { status: Number(state) } : {}), state, early: /earlier page load/.test(m[4] ?? "") });
  }
  return rows;
}

/** The same request address; a query value the listing masked matches any value. */
function sameUrl(have: string, listed: string): boolean {
  if (have.split("#")[0] === listed.split("#")[0]) return true;
  if (!listed.includes("REDACTED")) return false;
  try {
    const a = new URL(have);
    const b = new URL(listed);
    if (a.origin !== b.origin || a.pathname !== b.pathname) return false;
    const mine = [...a.searchParams.entries()];
    const theirs = [...b.searchParams.entries()];
    return mine.length === theirs.length && theirs.every(([k, v], i) => (mine[i] as [string, string])[0] === k && (v === "REDACTED" || (mine[i] as [string, string])[1] === v));
  } catch {
    return false;
  }
}

// ---- ingest -----------------------------------------------------------------

export function ingestText(site: Site, text: string, fileLabel: string, opts: { netlog?: boolean } = {}): { summary: IngestSummary; bodies: Map<number, BodyFile> } {
  const summary: IngestSummary = { source: "drain", snaps: 0, frames: 0, added: 0, updated: 0, duplicates: 0, mapping: [], remaining: 0, lost: 0, missed: { bypassed: 0, beforeInstall: 0, covered: 0 }, replaced: [], warnings: [] };
  const bodies = new Map<number, BodyFile>();
  const byKey = new Map(site.records.map((rec) => [`${rec.cap}:${rec.seq}`, rec]));
  const perCapture = new Map<string, { own: number[]; ledger: number[] }>();

  const store = (rec: ShimRecord, src: IndexRecord["src"], cap: string, sources: PageSource[], browser?: Record<string, string>): void => {
    const key = `${cap}:${rec.seq}`;
    const existing = byKey.get(key);
    if (existing && existing.rev >= rec.rev) {
      summary.duplicates++;
      return;
    }
    const { index, body } = toLedger(rec, src, cap, sources, browser);
    const n = existing ? existing.n : site.meta.next++;
    const full: IndexRecord = { n, ...index };
    if (existing) {
      site.records[site.records.indexOf(existing)] = full;
      summary.updated++;
    } else {
      site.records.push(full);
      summary.added++;
    }
    byKey.set(key, full);
    bodies.set(n, { n, ...body });
    summary.first = Math.min(summary.first ?? n, n);
    summary.last = Math.max(summary.last ?? n, n);
    const seen = perCapture.get(cap) ?? { own: [], ledger: [] };
    seen.own.push(rec.seq);
    seen.ledger.push(n);
    perCapture.set(cap, seen);
  };

  const touch = (cap: string, info: Partial<CaptureInfo> & { src: CaptureInfo["src"] }, t: string): CaptureInfo => {
    const prev = site.meta.captures[cap];
    const next: CaptureInfo = { ...(prev ?? { first: t, last: t, records: 0 }), ...info, last: t };
    site.meta.captures[cap] = next;
    return next;
  };

  const envelopes = opts.netlog ? [] : extractEnvelopes(text);
  const listed = envelopes.length > 0 ? [] : parseNetworkLog(text);
  if (opts.netlog && listed.length === 0) {
    fail("BAD_INPUT", `${fileLabel} holds no row of a network listing`, ["A row reads `[<id>] <METHOD> <url> → <status>`: save the result of the browser tool's network listing (read_network_requests) and pass that file"]);
  }
  if (envelopes.length > 0) {
    summary.frames = envelopes.length;
    for (const env of [...envelopes].sort((x, y) => x.t - y.t)) {
      const cap = String(env.cap);
      // Where the page keeps a value is true for the whole capture: an earlier drain's findings still count.
      const known = site.meta.captures[cap];
      const sources = [...(env.sources ?? [])];
      for (const s of known?.sources ?? []) if (!sources.some((x) => x.expr === s.expr && x.value === s.value)) sources.push(s);
      for (const rec of env.records) store(rec, "shim", cap, sources);
      for (const snap of env.snaps ?? []) {
        const at = site.snaps.findIndex((x) => x.cap === cap && x.k === snap.k);
        if (at === -1) site.snaps.push({ cap, ...snap });
        else site.snaps[at] = { cap, ...snap };
        summary.snaps++;
      }
      // What a capture missed, marked and still holds is a snapshot: an older drain ingested later must not replace a newer one.
      if (known && Date.parse(known.last) > env.t) continue;
      const info = touch(cap, { src: "shim", origin: env.origin, shim: env.shim, lost: env.lost ?? 0, remaining: env.remaining ?? 0, skipped: (known?.skipped ?? 0) + (env.skipped ?? 0), perfFull: Boolean(env.perfFull), wrappers: env.wrappers, missed: env.missed ?? [], cookies: env.cookies ?? [], sources, marks: env.marks ?? [] }, new Date(env.t).toISOString());
      info.file = fileLabel;
    }
    // The newest frame of each capture says what is still in the page and what was missed.
    const latest = new Map<string, DrainEnvelope>();
    for (const env of envelopes) if (!latest.has(env.cap) || (latest.get(env.cap) as DrainEnvelope).t <= env.t) latest.set(env.cap, env);
    for (const env of latest.values()) {
      summary.remaining += env.remaining ?? 0;
      summary.lost += env.lost ?? 0;
      for (const m of env.missed ?? []) {
        // A missed call with a captured request of the same operation (a later call, or pageload()) is in the ledger after all.
        if (m.seq !== undefined) summary.missed.covered++;
        else if (m.why === "bypassed") summary.missed.bypassed++;
        else summary.missed.beforeInstall++;
      }
      // A frame the page handed out and nobody ingested: the page will not send it again by itself.
      const have = new Set(site.records.filter((r) => r.cap === env.cap).map((r) => r.seq));
      const gaps: [number, number][] = [];
      for (const [from, to] of env.drained ?? []) {
        for (let seq = from; seq <= to; seq++) {
          if (have.has(seq)) continue;
          const last = gaps[gaps.length - 1];
          if (last && last[1] === seq - 1) last[1] = seq;
          else gaps.push([seq, seq]);
        }
      }
      if (gaps.length) {
        const first = (gaps[0] as [number, number])[0];
        summary.warnings.push(`capture ${env.cap}: seq ${gaps.slice(0, 5).map(([a, b]) => (a === b ? a : `${a}-${b}`)).join(", ")} left the page in an earlier drain that was never ingested. Ingest that file, or fetch them again: __recon.drain({mode:"full",all:true,since:${first}})`);
      }
      const off = Object.entries(env.wrappers ?? {})
        .filter(([, ok]) => !ok)
        .map(([name]) => name);
      for (const name of off) summary.replaced.push(name);
      if (env.perfFull) summary.warnings.push("the page's resource timing buffer was full at install: calls made before install may be missing from the missed list");
    }
  } else if (listed.length > 0 && (opts.netlog || !parseHar(text))) {
    // A browser tool's network listing: methods, URLs and statuses of everything the tab loaded, page load included.
    // It has no bodies and no headers, so a row adds something only for a request the ledger does not hold yet.
    summary.source = "netlog";
    const cap = `net-${hashOf(listed.map((r) => `${r.method} ${r.url} ${r.status}`).join("\n")).slice(0, 6)}`;
    const have = site.records.filter((r) => r.src !== "netlog");
    let known = 0;
    let masked = 0;
    let seq = 0;
    const t = Date.now();
    for (const row of listed) {
      seq++;
      if (/=REDACTED(&|$)/.test(row.url)) masked++;
      if (have.some((r) => r.method === row.method && sameUrl(r.url, row.url))) {
        known++;
        continue;
      }
      const rec: ShimRecord = { seq, nav: 0, kind: "listed", t: t + seq, action: null, method: row.method, url: row.url, page: "", req: { headers: {}, body: { kind: "none" } }, done: true, rev: 1, sent: 1 };
      if (row.status !== undefined) rec.status = row.status;
      else rec.error = row.state;
      rec.note = `from a browser network listing${row.early ? " (sent during an earlier page load)" : ""}: the method, URL and status only, no headers and no bodies`;
      store(rec, "netlog", cap, []);
    }
    summary.known = known;
    if (masked) summary.warnings.push(`${masked} URL${masked === 1 ? " of the listing carries" : "s of the listing carry"} query values the browser tool masked (REDACTED): the names are real, those values are not`);
    if (summary.added + summary.updated > 0) touch(cap, { src: "netlog", file: fileLabel }, new Date().toISOString());
  } else {
    const entries = parseHar(text);
    if (!entries) {
      fail("BAD_INPUT", `${fileLabel} holds no recon drain frame and is not a HAR file`, [
        'A drain file is whatever the harness saved for `__recon.drain({mode:"full"})`; pass that path unchanged',
        "A HAR file is JSON with `log.entries` (DevTools, agent-browser or any CDP driver can write one)",
        "A network listing has rows `[<id>] <METHOD> <url> → <status>` (the browser tool's read_network_requests)",
        `Run \`${BIN} shim\` for the capture steps`,
      ]);
    }
    summary.source = "har";
    const cap = `har-${hashOf(text).slice(0, 6)}`;
    let seq = 0;
    let skipped = 0;
    for (const entry of entries) {
      seq++;
      if (!entry || !entry.request || !entry.response) {
        skipped++;
        continue;
      }
      const made = harRecord(entry, seq);
      if (made) store(made.rec, "har", cap, [], made.browser);
      else skipped++;
    }
    if (skipped) summary.warnings.push(`${skipped} HAR entries were skipped (no request, no response, or not an http(s)/ws(s) URL)`);
    touch(cap, { src: "har", file: fileLabel }, new Date().toISOString());
  }

  for (const [cap, seen] of perCapture) {
    const info = site.meta.captures[cap] as CaptureInfo;
    info.records = site.records.filter((rec) => rec.cap === cap).length;
    const own = `${Math.min(...seen.own)}-${Math.max(...seen.own)}`;
    const ledger = `${Math.min(...seen.ledger)}-${Math.max(...seen.ledger)}`;
    const offset = (seen.ledger[0] as number) - (seen.own[0] as number);
    const sameOffset = seen.own.every((s, i) => (seen.ledger[i] as number) - s === offset);
    summary.mapping.push(own === ledger ? `capture ${cap}: seq ${own} (same numbers in the ledger)` : `capture ${cap}: its seq ${own} is stored as ${ledger}${sameOffset ? ` (add ${offset})` : " (not one offset: use `list`)"}`);
  }
  return { summary, bodies };
}
