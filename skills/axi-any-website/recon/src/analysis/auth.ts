import { core } from "../core/instance.ts";
import type { CredRef, IndexRecord, Meta } from "../ledger/model.ts";
import type { Analysis, Endpoint } from "./endpoints.ts";
import { credName, splitScheme, valueKind } from "./creds.ts";
import type { Link } from "./link.ts";

export interface HeaderRow {
  header: string;
  class: string;
  calls: string;
  values: string;
  hosts: string;
}
export interface CredentialRow {
  where: string;
  kind: string;
  calls: number;
  values: string;
  source: string;
}
export interface TransportRow {
  endpoint: string;
  identity: string;
  transport: string;
  why: string;
}
export interface SessionRow {
  host: string;
  cookie_session: string;
  evidence: string;
}
export interface AuthReport {
  apiCalls: number;
  headers: HeaderRow[];
  credentials: CredentialRow[];
  transport: TransportRow[];
  sessions: SessionRow[];
  readableCookies: string[];
}

const CONTENT_HEADERS = new Set(["content-type", "accept", "content-language", "accept-language", "x-requested-with", "content-encoding", "if-match", "if-none-match", "range"]);
const TRACING_HEADERS = new Set(["x-request-id", "request-id", "traceparent", "tracestate", "x-amzn-trace-id", "sentry-trace", "baggage", "x-correlation-id", "x-trace-id", "x-b3-traceid", "x-b3-spanid"]);

/** `Bearer abc` -> `bearer`: the scheme word of a header value, when it has one. */
const scheme = (value: string): string | null => splitScheme(value).scheme;
/** What a credential value looks like (`jwt`, `uuid`, `digits`, `hex`, `opaque`): reports name the kind, the ledger has the value. */
const kindOfValue = (value: string): string => valueKind(splitScheme(value).value);

const isSignatureName = (name: string): boolean => core.words(name).some((w) => ["sig", "sign", "signature", "hmac", "nonce"].includes(w));
const isTimestampName = (name: string): boolean => core.words(name).some((w) => ["ts", "timestamp", "time", "date"].includes(w));
const isCsrfName = (name: string): boolean => /csrf|xsrf/i.test(name);
const looksLikeTime = (value: string): boolean => /^\d{10}(\d{3})?$/.test(value) || /^\d{4}-\d\d-\d\dT\d\d:\d\d/.test(value);

const distinct = (values: { value: string }[]): number => new Set(values.map((v) => v.value)).size;
const spread = (n: number, calls: number): string => (calls <= 1 ? "seen once" : n === 1 ? "same on every call" : n === calls ? "new on every call" : `${n} values over ${calls} calls`);

/** The place name of a credential without its location prefix: `header:authorization` -> `authorization`. */
const nameOf = (at: string): string => at.slice(at.indexOf(":") + 1);
const isSessionCredential = (c: CredRef): boolean => {
  const name = nameOf(c.at);
  return /^(header|query|body|fragment)/.test(c.at) && !isCsrfName(name) && !isSignatureName(name) && !TRACING_HEADERS.has(name) && !isTimestampName(name);
};

export function authReport(meta: Meta, analysis: Analysis, links: Link[]): AuthReport {
  const api = analysis.endpoints.filter((e) => !e.noise);
  const records = api.flatMap((e) => e.records).sort((a, b) => a.n - b.n);
  const byHost = new Map<string, IndexRecord[]>();
  for (const r of records) byHost.set(r.host, [...(byHost.get(r.host) ?? []), r]);

  // ---- headers the page set ----
  const perHeader = new Map<string, { cap: string; value: string; rec: IndexRecord }[]>();
  for (const r of records) for (const [k, v] of Object.entries(r.headers)) perHeader.set(k, [...(perHeader.get(k) ?? []), { cap: r.cap, value: v, rec: r }]);
  const signed = new Map<string, string>();
  const headers: HeaderRow[] = [];
  for (const [name, uses] of perHeader) {
    const first = (uses[0] as (typeof uses)[number]).value;
    // A value the ingest classed as a credential (by its name, its scheme word or its look).
    const secret = uses.some((u) => (u.rec.creds ?? []).some((c) => c.at === `header:${name}`));
    const n = distinct(uses);
    const perRequest = uses.length > 1 && n === uses.length;
    const hosts = [...new Set(uses.map((u) => u.rec.host))];
    let cls: string;
    if (CONTENT_HEADERS.has(name)) cls = "content negotiation";
    else if (TRACING_HEADERS.has(name)) cls = "tracing id (not needed by a client)";
    else if (isCsrfName(name)) cls = "csrf token";
    else if (isSignatureName(name)) {
      cls = perRequest ? "request signature (computed per request)" : uses.length === 1 ? "signature-named (one call seen: capture a second to tell)" : "signature-named, but constant";
      if (perRequest || uses.length === 1) signed.set(name, cls);
    } else if (isTimestampName(name) && uses.some((u) => looksLikeTime(u.value) || /^\d+$/.test(u.value))) cls = perRequest ? "timestamp (new per request)" : "timestamp";
    else if (name === "authorization" || name === "proxy-authorization") cls = `credential (${scheme(first) ?? "no scheme"})`;
    else if (secret && credName(name)) cls = "credential";
    else if (secret) {
      const share = hosts.map((h) => uses.filter((u) => u.rec.host === h).length / (byHost.get(h)?.length ?? 1));
      cls = Math.max(...share) >= 0.5 && !perRequest ? "custom auth header (suspected: token-like value on most calls)" : perRequest ? "opaque value, new per request" : "opaque value";
    } else cls = "plain";
    const shownValue = secret ? `${kindOfValue(first)}, ${spread(n, uses.length)}` : n === 1 ? `constant: ${first.length > 60 ? `${first.slice(0, 60)}...` : first}` : spread(n, uses.length);
    headers.push({ header: name, class: cls, calls: `${uses.length} of ${records.length}`, values: shownValue, hosts: hosts.join(" ") });
  }
  headers.sort((a, b) => Number(b.calls.split(" ")[0]) - Number(a.calls.split(" ")[0]));

  // ---- credentials and where the page gets them ----
  const perCred = new Map<string, { rec: IndexRecord; c: CredRef }[]>();
  for (const r of records) for (const c of r.creds ?? []) perCred.set(c.at, [...(perCred.get(c.at) ?? []), { rec: r, c }]);
  const credentials: CredentialRow[] = [];
  type Use = { rec: IndexRecord; c: CredRef };
  const valueKey = (u: Use): string => u.c.v;
  for (const [at, uses] of perCred) {
    const groups = new Map<string, Use[]>();
    for (const u of uses) groups.set(valueKey(u), [...(groups.get(valueKey(u)) ?? []), u]);
    const sourceOf = (list: Use[]): string | null => {
      const exprs = [...new Set(list.map((u) => u.c.src?.expr).filter((x): x is string => Boolean(x)))];
      const linked = links.find((l) => l.kind === "credential" && l.slot === at && list.some((u) => u.rec.n === l.n));
      const parts = [...exprs];
      if (linked) parts.push(`issued by the response of request ${linked.from} (${linked.at})`);
      return parts.length ? parts.join(" | ") : null;
    };
    const kindOf = (list: Use[]): string => {
      const first = list[0] as Use;
      const sch = at.startsWith("header:") ? scheme(first.rec.headers[nameOf(at)] ?? "") : null;
      return `${sch ? `${sch} ` : ""}${valueKind(first.c.v)}, ${first.c.v.length} chars`;
    };
    const unknown = at.startsWith("header:") && isSignatureName(nameOf(at)) ? "computed by page script" : "not found in meta tags, hidden inputs, readable cookies, storage or globals: held in script, or typed by the user";
    // A few distinct values that each have a known origin are different credentials in one place
    // (two tokens for two parts of the API), not one credential that changes per request.
    const each = [...groups.values()];
    if (each.length > 1 && each.length <= 4 && each.every((list) => sourceOf(list) !== null)) {
      each.forEach((list, i) => credentials.push({ where: at, kind: kindOf(list), calls: list.length, values: `value ${i + 1} of ${each.length}${list.length > 1 ? ", same on each of its calls" : ""}`, source: sourceOf(list) as string }));
    } else credentials.push({ where: at, kind: kindOf(uses), calls: uses.length, values: spread(each.length, uses.length), source: sourceOf(uses) ?? unknown });
  }
  credentials.sort((a, b) => b.calls - a.calls);

  // ---- which endpoints need the page ----
  const transport: TransportRow[] = [];
  const signedParam = (ep: Endpoint): string | null => {
    const uses = ep.records.flatMap((r) => (r.creds ?? []).filter((c) => !c.at.startsWith("header:") && isSignatureName(nameOf(c.at))).map((c) => ({ r, c })));
    if (uses.length === 0) return null;
    const n = new Set(uses.map((u) => u.c.v)).size;
    return n === uses.length || uses.length === 1 ? `${(uses[0] as (typeof uses)[number]).c.at} is ${uses.length === 1 ? "signature-named (one call seen)" : "new on every call"}` : null;
  };
  for (const ep of api) {
    const names = [...signed.keys()].filter((h) => ep.records.some((r) => h in r.headers));
    const param = signedParam(ep);
    if (names.length === 0 && !param) continue;
    const why = [...names.map((h) => `header ${h}: ${signed.get(h)}`), ...(param ? [param] : [])].join("; ");
    transport.push({ endpoint: ep.id, identity: ep.identity, transport: "page-context only", why: `${why}. Plain HTTP replay needs the signing code; until that is known, call it from the page` });
  }

  // ---- cookie session, inferred ----
  const sessions: SessionRow[] = [];
  for (const [host, list] of byHost) {
    const ok = list.filter((r) => r.status !== undefined && r.status >= 200 && r.status < 300 && ["fetch", "xhr", "form", "document", "har"].includes(r.kind));
    if (ok.length === 0) {
      sessions.push({ host, cookie_session: "unknown", evidence: "no successful HTTP call to this host was captured" });
      continue;
    }
    const bare = ok.filter((r) => !(r.creds ?? []).some(isSessionCredential));
    const cookiesPossible = bare.filter((r) => r.cred !== "omit" && (r.cred === "include" || !r.page || sameOrigin(r.page, r.url)));
    if (bare.length === 0) sessions.push({ host, cookie_session: "not inferred", evidence: `all ${ok.length} successful calls carried a page-set credential` });
    else if (cookiesPossible.length === 0) sessions.push({ host, cookie_session: "no", evidence: `${bare.length} of ${ok.length} successful calls carried no page-set credential and were sent without cookies: these calls need no session` });
    else {
      sessions.push({
        host,
        cookie_session: "inferred",
        evidence: `${cookiesPossible.length} of ${ok.length} successful calls carried no page-set session credential while the browser could attach cookies. Either a cookie session or a public endpoint: repeat one call without cookies to tell`,
      });
    }
  }

  const readableCookies = [...new Set(Object.values(meta.captures).flatMap((c) => c.cookies ?? []))].sort();
  return { apiCalls: records.length, headers, credentials, transport, sessions, readableCookies };
}

function sameOrigin(a: string, b: string): boolean {
  try {
    return new URL(a).origin === new URL(b).origin;
  } catch {
    return false;
  }
}
