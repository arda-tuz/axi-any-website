import { appendFileSync, mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { isBlockPage, isCheckHost, WAITING_PAGE_CHARS } from "./block.ts";
import { answerKey, clearAnswers, readAnswer, writeAnswer, type StoredAnswer } from "./cache.ts";
import { expectRequires, reportDrift, shapeOf } from "./contract.ts";
import { absorbSetCookies, cookieHeader } from "./cookies.ts";
import { fail, isAxiError, NOTHING_CHANGED } from "./errors.ts";
import { noteCachedRead, noteFreshRead, wantsFresh } from "./invocation.ts";
import { at, dict, isDict, mapLimit, oneLine, type Dict } from "./json.ts";
import { locatorText, readSpot, type PageSpot } from "./page-data.ts";
import { send, type Answer, type Send } from "./sender.ts";
import { loginHelp, type Site, type TokenSpec } from "./site.ts";
import { concurrency, missingFromSession, readSession, writeSession, type Session } from "./state.ts";

/**
 * The one place a site CLI sends requests from. A command never builds a URL or a header: it
 * names a declared operation and passes values. That gives every request the same treatment:
 * the session goes to the site's own hosts and nowhere else, reads are retried and writes are
 * not, a refused request becomes one code of the error taxonomy, and an answer that lost what
 * the tool reads becomes `<SITE>_CHANGED` with a drift report.
 */
export type Method = "GET" | "HEAD" | "POST" | "PUT" | "PATCH" | "DELETE";

/** A request with one of these methods is a read by HTTP itself. */
export const isSafeMethod = (method: string): boolean => method === "GET" || method === "HEAD";
/** `bytes`: the body is one file as it is. */
export type BodyKind = "none" | "json" | "form" | "multipart" | "bytes";

export interface Discriminator {
  in: "query" | "body" | "header";
  key: string;
  value: string;
}

export interface Operation {
  kind: "rest" | "rpc" | "graphql" | "form" | "multipart" | "upload" | "page" | "page-data";
  method: Method;
  /** Host alias from `defineSite({hosts})`; absent means the site's main origin. */
  host?: string;
  /** Path template: `/api/books/{id}`. */
  path: string;
  body: BodyKind;
  /** Constant parts of the request: the RPC method name, the GraphQL document, a header that selects an action. */
  fixed?: { query?: Record<string, string>; body?: Dict; headers?: Record<string, string> };
  /** Body member that holds the caller's values (`params`, `variables`, or below another member: `params.arguments`); absent: the values are the body. */
  paramsAt?: string;
  /** `"query"`: the caller's values travel as JSON text in the query key `paramsAt` (a persisted GraphQL operation sent with GET). */
  paramsIn?: "query";
  /** What tells this operation apart from others on the same URL. */
  discriminator?: Discriminator;
  /** Dot path of the payload inside the answer (`result`, `data`). */
  unwrap?: string;
  /** A page-data operation: the spots of the document it reads, by the name each has in the answer. */
  data?: Record<string, PageSpot>;
  response: "json" | "text";
  /**
   * Changes something on the site. A write is sent once (again only after a 429, which the site turned away unread); a read is retried on a
   * network failure. Help and the usage skill mark the commands that send a write.
   */
  write: boolean;
  /** Part of signing in: sent before there is a stored session. */
  auth?: boolean;
  /** `false`: the request carries none of the session's tokens, because the page sends it without them (a site may refuse one that has them). Default: as each token's `on` and `hosts` say. */
  tokens?: false;
  /** Paths the commands read from the answer (see `checkRequires`); their absence is drift. */
  requires?: string[];
  /** The name this operation has in the site's client code, for `discover` (`hooks.discoverSurface`). A `rest` operation without one: its path, with `{}` for every value (a GET of a text is a file or a page, no endpoint: none). */
  surfaceKey?: string;
  /** One line for `api --list`. */
  summary?: string;
  /**
   * `doctor` repeats this read against the live site and compares the answer with its stored
   * contract: `true`, or the input to send. Reads only, and few: one per kind of answer.
   */
  probe?: true | CallInput;
  /**
   * Seconds an answer of this read may be reused without asking the site: the same request inside
   * that time is answered from disk (`as_of` then shows when the site sent it), `--fresh` asks
   * again, and any write the tool sends empties the store. After that time a GET whose stored
   * answer carried an `ETag` or `Last-Modified` asks conditionally, and a 304 costs no body.
   * `0` keeps the answer for conditional requests only. Declare it for answers a reader may see
   * a little late (a list, a catalogue, a profile); never for one a decision hangs on.
   */
  cache?: number;
}

interface Common {
  probe?: true | CallInput;
  cache?: number;
  host?: string;
  write?: boolean;
  auth?: boolean;
  tokens?: false;
  requires?: string[];
  surfaceKey?: string;
  summary?: string;
  unwrap?: string;
  /** Constants every request of this operation carries: an API version, `jsonrpc: "2.0"`, a client name. */
  fixed?: { query?: Record<string, string>; body?: Dict; headers?: Record<string, string> };
  /** What tells this operation apart from others on the same URL, when a builder does not set it itself (a header, a query key like `action`). */
  discriminator?: Discriminator;
}

/** A REST call: the method and the path say what it is. `body` defaults to JSON for methods that carry one; everything but GET and HEAD is a write unless it says otherwise (`write: false` for a search sent as POST). */
export function rest(method: Method, path: string, options: Common & { body?: BodyKind; response?: "json" | "text" } = {}): Operation {
  const body = options.body ?? (isSafeMethod(method) || method === "DELETE" ? "none" : "json");
  return { kind: "rest", method, path, body, response: options.response ?? "json", write: options.write ?? !isSafeMethod(method), ...(isSafeMethod(method) && options.response === "text" ? {} : { surfaceKey: path.replace(/\{[^}]*\}/g, "{}") }), ...pick(options) };
}

/**
 * RPC over one URL: every call is a POST to `path` and the method name travels in the body, in
 * the query, or in both. The caller's values go under `paramsKey`.
 *
 * `write` has no default: nothing in an RPC request says whether it changes something, and a
 * change that is declared as a read would be retried.
 */
export function rpc(path: string, name: string, options: Common & { write: boolean; methodIn?: "body" | "query" | "both"; methodKey?: string; paramsKey?: string }): Operation {
  const methodIn = options.methodIn ?? "body";
  const methodKey = options.methodKey ?? "method";
  const inBody = methodIn !== "query";
  return {
    kind: "rpc",
    method: "POST",
    path,
    body: "json",
    fixed: {
      ...(methodIn !== "body" || options.fixed?.query ? { query: { ...options.fixed?.query, ...(methodIn !== "body" ? { [methodKey]: name } : {}) } } : {}),
      ...(inBody || options.fixed?.body ? { body: { ...options.fixed?.body, ...(inBody ? { [methodKey]: name } : {}) } } : {}),
      ...(options.fixed?.headers ? { headers: options.fixed.headers } : {}),
    },
    paramsAt: options.paramsKey ?? "params",
    discriminator: { in: inBody ? "body" : "query", key: methodKey, value: name },
    response: "json",
    write: options.write,
    ...pick({ ...options, fixed: undefined, surfaceKey: options.surfaceKey ?? name }),
  };
}

/** A GraphQL operation: `document` is sent as `query`, the caller's values as `variables`, and `data` is unwrapped. */
export function graphql(path: string, operationName: string, document: string, options: Common = {}): Operation {
  // Only a document that plainly is a query counts as a read: it starts with `query` or `{` and
  // names no mutation. Anything else (a mutation, a document that opens with a fragment or a
  // comment) is a write unless the author says otherwise.
  const plainQuery = /^\s*(query\b|\{)/.test(document) && !/\bmutation\b/.test(document);
  const write = options.write ?? !plainQuery;
  return {
    kind: "graphql",
    method: "POST",
    path,
    body: "json",
    fixed: { ...(options.fixed?.query ? { query: options.fixed.query } : {}), ...(options.fixed?.headers ? { headers: options.fixed.headers } : {}), body: { ...options.fixed?.body, operationName, query: document } },
    paramsAt: "variables",
    discriminator: { in: "body", key: "operationName", value: operationName },
    response: "json",
    write,
    ...pick({ unwrap: "data", surfaceKey: operationName, ...options, fixed: undefined }),
  };
}

/**
 * A persisted GraphQL operation: the site's client sends no document, only what stands for it.
 * Three forms are in use, and one call covers them:
 *
 * - `hash`: Apollo's automatic persisted queries, `extensions: {persistedQuery: {version: 1, sha256Hash}}`.
 * - `id` (and `idKey`, default `id`; some sites say `doc_id` or `queryId`): a document id as a member of the request.
 * - neither: the path itself names the document (`/graphql/<id>/<Name>`); say `nameInPath: true`
 *   when the operation name is not sent as a member either.
 *
 * `features` is a constant object the client sends beside the variables (feature switches).
 * With `method: "GET"` the variables, the extensions and the features travel as JSON text in the
 * query; the default is POST with a JSON body. The caller's values are the variables and the
 * answer is unwrapped from `data`. Nothing in such a request says whether it changes something,
 * so `write` is stated. A hash or an id the site no longer knows is the site's CHANGED error:
 * they change when the site's client code is rebuilt.
 */
export function persisted(
  path: string,
  operationName: string,
  options: Common & { write: boolean; hash?: string; id?: string; idKey?: string; method?: "GET" | "POST"; features?: Dict; nameInPath?: boolean },
): Operation {
  if (options.hash !== undefined && options.id !== undefined) throw new Error(`persisted(${operationName}): give \`hash\` or \`id\`, not both`);
  const get = options.method === "GET";
  const members: Dict = {
    ...(options.nameInPath ? {} : { operationName }),
    ...(options.id !== undefined ? { [options.idKey ?? "id"]: options.id } : {}),
    ...(options.hash !== undefined ? { extensions: { persistedQuery: { version: 1, sha256Hash: options.hash } } } : {}),
    ...(options.features !== undefined ? { features: options.features } : {}),
  };
  // In a query every member is text: a string as it is, an object as JSON.
  const asQuery = Object.fromEntries(Object.entries(members).map(([key, value]) => [key, typeof value === "string" ? value : JSON.stringify(value)]));
  const discriminator: Discriminator | undefined = options.nameInPath ? undefined : { in: get ? "query" : "body", key: "operationName", value: operationName };
  return {
    kind: "graphql",
    method: get ? "GET" : "POST",
    path,
    body: get ? "none" : "json",
    fixed: {
      ...(get || options.fixed?.query ? { query: { ...options.fixed?.query, ...(get ? asQuery : {}) } } : {}),
      ...(options.fixed?.headers ? { headers: options.fixed.headers } : {}),
      ...(get ? {} : { body: { ...options.fixed?.body, ...members } }),
    },
    paramsAt: "variables",
    ...(get ? { paramsIn: "query" as const } : {}),
    ...(discriminator ? { discriminator } : {}),
    response: "json",
    write: options.write,
    ...pick({ unwrap: "data", surfaceKey: operationName, ...options, fixed: undefined, discriminator: options.discriminator ?? discriminator }),
  };
}

/** A URL-encoded form post, as a classic HTML form sends it. */
export function form(method: Method, path: string, options: Common & { response?: "json" | "text" } = {}): Operation {
  return { kind: "form", method, path, body: "form", response: options.response ?? "json", write: options.write ?? true, ...pick(options) };
}

/** A multipart upload: files go in `input.files`, other fields in `input.body`. */
export function multipart(path: string, options: Common & { method?: Method; response?: "json" | "text" } = {}): Operation {
  return { kind: "multipart", method: options.method ?? "POST", path, body: "multipart", response: options.response ?? "json", write: options.write ?? true, ...pick(options) };
}

/**
 * An upload whose body is the bytes of one file, as they are: `api.call(id, { path, headers, files: { file: { name, data, type } } })`.
 * `content-type` is the file's type; what the page says about the file in headers (its length, its name) goes in `input.headers`.
 */
export function upload(path: string, options: Common & { method?: "POST" | "PUT"; response?: "json" | "text" } = {}): Operation {
  return { kind: "upload", method: options.method ?? "POST", path, body: "bytes", response: options.response ?? "json", write: options.write ?? true, ...pick(options) };
}

/** A page or a script of the site, fetched as text; same-site redirects are followed. */
export function page(path: string, options: Common = {}): Operation {
  return { kind: "page", method: "GET", path, body: "none", response: "text", write: false, ...pick(options) };
}

/**
 * Data inside the HTML of a page, as an operation of its own: the page is fetched like `page()`
 * does, each named spot is read from the document (a script variable, a script element that
 * holds JSON, an attribute; optionally a dot path inside the value), and the answer is one object
 * with the spots' names as keys. From there on it is an ordinary JSON operation: `requires` is
 * checked on that object, its contract is built from the page fixtures that back it, and a spot
 * that is gone from the document is the site's CHANGED error with a drift report.
 *
 *   pageData("/shelves/{id}", { data: { shelf: { variable: "SHELF" }, books: { script: "__DATA__", at: "props.books" } }, requires: ["shelf.name:string", "books[].id:string"] })
 */
export function pageData(path: string, options: Common & { data: Record<string, PageSpot> }): Operation {
  if (Object.keys(options.data).length === 0) throw new Error(`pageData(${path}): \`data\` names no spot`);
  return { kind: "page-data", method: "GET", path, body: "none", response: "text", write: false, data: options.data, ...pick(options) };
}

const isPage = (op: Operation): boolean => op.kind === "page" || op.kind === "page-data";

function pick(options: Common): Partial<Operation> {
  const out: Partial<Operation> = {};
  if (options.host !== undefined) out.host = options.host;
  if (options.auth !== undefined) out.auth = options.auth;
  if (options.tokens !== undefined) out.tokens = options.tokens;
  if (options.requires !== undefined) out.requires = options.requires;
  if (options.surfaceKey !== undefined) out.surfaceKey = options.surfaceKey;
  if (options.summary !== undefined) out.summary = options.summary;
  if (options.unwrap !== undefined) out.unwrap = options.unwrap;
  if (options.fixed !== undefined) out.fixed = options.fixed;
  if (options.discriminator !== undefined) out.discriminator = options.discriminator;
  if (options.probe !== undefined) out.probe = options.probe;
  if (options.cache !== undefined) out.cache = options.cache;
  return out;
}

export interface UploadFile {
  name: string;
  data: Uint8Array;
  type?: string;
}

export interface CallInput {
  /** Values for the `{name}` segments of the path. */
  path?: Record<string, string | number>;
  query?: Record<string, string | number | boolean | string[] | undefined>;
  /** The caller's values: the JSON body, the form fields, the RPC params, the GraphQL variables. */
  body?: Dict;
  /** Multipart file parts by field name; for an `upload` operation the one file, under any name. */
  files?: Record<string, UploadFile>;
  /** For an `upload` operation only: headers whose values differ from call to call. */
  headers?: Record<string, string | number>;
  /**
   * For an operation whose host declares `spaces`: the space's name below that host, or its own domain. When the space has moved
   * (a 301 or 308 to the same path on another host), a read goes on there; a write does not.
   */
  space?: string;
}

/** An answer as the site hooks see it. */
export interface ResponseView {
  operation: string;
  status: number;
  /** Lower-case names. */
  headers: Record<string, string>;
  contentType: string;
  /** Redirect target of a 3xx answer, resolved against the request. */
  location?: URL;
  text: string;
  /** The parsed body when it is JSON, else undefined. */
  json: unknown;
}

/** A request that is ready to go, shown by `--dry-run` instead of being sent. */
export interface PlannedRequest {
  operation: string;
  request: string;
  query?: Record<string, string | string[]>;
  body_kind: BodyKind;
  body?: unknown;
  files?: Record<string, string>;
  /** Names only. */
  headers: string[];
}

interface Prepared {
  id: string;
  op: Operation;
  url: URL;
  headers: Record<string, string>;
  body: Dict | undefined;
  files: Record<string, UploadFile>;
  credentials: boolean;
}

const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

/** How often a request that met the site's rate limit is sent again; the wait budget of the command ends it sooner. */
const LIMIT_RETRIES = 4;

function backoff(attempt: number): number {
  return Math.min(8000, 400 * 3 ** attempt + Math.floor(Math.random() * 200));
}

/** How long the site asked us to wait, from `Retry-After` (seconds or a date). */
function retryAfterMs(headers: ReadonlyMap<string, string>): number | undefined {
  const raw = headers.get("retry-after");
  if (!raw) return undefined;
  if (/^\d+$/.test(raw.trim())) return Number(raw.trim()) * 1000;
  const until = Date.parse(raw);
  return Number.isFinite(until) ? Math.max(0, until - Date.now()) : undefined;
}

/** A network failure in plain words, and whether the request can have reached the site. Never the raw text of the runtime. */
function describeFailure(error: unknown): { text: string; sent: "no" | "maybe" } {
  const name = error instanceof Error ? error.name : "";
  const code = String((error as { cause?: { code?: unknown } } | undefined)?.cause?.code ?? (error as { code?: unknown } | undefined)?.code ?? "");
  if (name === "TimeoutError" || name === "AbortError") return { text: "no answer in time", sent: "maybe" };
  if (code === "ECONNREFUSED") return { text: "connection refused", sent: "no" };
  if (code === "ENOTFOUND" || code === "EAI_AGAIN") return { text: "host name not found", sent: "no" };
  if (code === "ECONNRESET" || code === "ERR_STREAM_PREMATURE_CLOSE" || code === "EPIPE") return { text: "connection closed", sent: "maybe" };
  if (/^CERT_|_CERT_|^ERR_TLS|SELF_SIGNED/.test(code)) return { text: "TLS certificate not accepted", sent: "no" };
  return { text: `request failed${code ? `, ${code}` : ""}`, sent: "maybe" };
}

/**
 * The key-exchange groups of a TLS hello. Node 24 (OpenSSL 3.5) puts a post-quantum hybrid key
 * share into every hello, which makes it 1.6 kB: two packets instead of one. Measured from the
 * machine this was written on, that costs 0.3 to 0.9 s per connection (connect time 0.9-1.25 s
 * against 0.39 s to a site that does not use the share; 0.46 s against 0.18 s to one that does).
 * So the classic groups go first and the hybrid group is still offered, without its share: the
 * hello is 0.36 kB, and a server that wants the hybrid group asks for the share and gets it.
 * Older OpenSSL offers no hybrid group and is left alone. `site.http.tlsGroups` overrides.
 */
const SMALL_HELLO_GROUPS = "X25519:P-256:P-384:P-521:X448:X25519MLKEM768";
let tlsTuned = false;

async function tuneTls(site: Site): Promise<void> {
  if (tlsTuned) return;
  tlsTuned = true;
  const [major = 0, minor = 0] = process.versions.openssl.split(".").map(Number);
  const own = site.http?.tlsGroups;
  const groups = own ?? (major > 3 || (major === 3 && minor >= 5) ? SMALL_HELLO_GROUPS : "auto");
  if (groups === "auto") return;
  const tls = (await import("node:tls")).default;
  // Someone who set the list for the whole process (or a second site in it) keeps it.
  if (tls.DEFAULT_ECDH_CURVE !== "auto") return;
  if (own !== undefined) {
    // A list the site's author wrote is tried first: one this OpenSSL does not accept would fail every request.
    try {
      tls.createSecureContext({ ecdhCurve: own });
    } catch {
      throw new Error(`http.tlsGroups in defineSite ("${own}") is not a list of key-exchange groups this Node accepts`);
    }
  }
  tls.DEFAULT_ECDH_CURVE = groups;
}

export function isLoopback(url: URL): boolean {
  return url.hostname === "127.0.0.1" || url.hostname === "localhost" || url.hostname === "[::1]";
}

/**
 * The origin of a host alias. `<PREFIX>_BASE_URL` (main) and `<PREFIX>_BASE_URL_<ALIAS>` put another
 * address in its place: the fake site of the test suite, or a staging instance.
 */
export function resolveOrigin(site: Site, alias = "main"): string {
  const real = alias === "main" ? site.origin : site.hosts?.[alias]?.origin;
  if (!real) throw new Error(`host alias "${alias}" is not declared in defineSite`);
  const variable = alias === "main" ? `${site.envPrefix}_BASE_URL` : `${site.envPrefix}_BASE_URL_${alias.toUpperCase().replace(/[^A-Z0-9]+/g, "_")}`;
  const override = process.env[variable];
  if (!override) return real;
  let url: URL;
  try {
    url = new URL(override);
  } catch {
    fail("VALIDATION_ERROR", `${variable} is not a valid URL`);
  }
  return url.origin;
}

/**
 * The address of one space of a site that gives every space a host of its own: a name (`importai`) is the host below the
 * declared origin, a whole host name (`www.interconnects.ai`) the space's own domain. An address put in the origin's place
 * (a test world, a staging instance) stands for all of them.
 */
function spaceOrigin(site: Site, alias: string, space: string): string {
  const spec = site.hosts?.[alias];
  if (!spec?.spaces) throw new Error(`host alias "${alias}" does not declare \`spaces\` in defineSite`);
  if (!/^[a-z0-9](?:[a-z0-9.-]*[a-z0-9])?$/i.test(space) || /^[\d.]+$/.test(space)) fail("VALIDATION_ERROR", `'${space}' is not the address of a space on ${site.name}`);
  const origin = resolveOrigin(site, alias);
  if (origin !== spec.origin) return origin;
  return space.includes(".") ? `https://${space.toLowerCase()}` : origin.replace("://", `://${space.toLowerCase()}.`);
}

/** Is this space below the declared origin? One with a domain of its own is another site: it gets neither the cookies nor the tokens. */
const isBelow = (site: Site, alias: string, space: string): boolean => !space.includes(".") || space.toLowerCase().endsWith(`.${new URL(site.hosts?.[alias]?.origin ?? site.origin).hostname}`);

/** The object with `value` at the end of a way of keys; what stands beside it stays. */
function putAt(object: Dict, [key, ...rest]: string[], value: Dict): Dict {
  return { ...object, [key as string]: rest.length ? putAt(dict(object[key as string]), rest, value) : value };
}

/** Fill `{name}` segments, and `{+name}` with a path of several segments as it is; a missing value is a bug in the command, not a user error. */
export function fillPath(template: string, values: Record<string, string | number> = {}): string {
  return template.replace(/\{(\+?)([^}]+)\}/g, (_, whole: string, name: string) => {
    const value = values[name];
    if (value === undefined || value === "") throw new Error(`path value "${name}" is missing for ${template}`);
    return whole ? String(value).split("/").map((part) => encodeURIComponent(decodeSegment(part))).join("/") : encodeURIComponent(String(value));
  });
}

const decodeSegment = (part: string): string => {
  try {
    return decodeURIComponent(part);
  } catch {
    return part;
  }
};

function siteMessage(view: ResponseView): string {
  const body = view.json;
  const candidates = [at(body, "message"), at(body, "error.message"), at(body, "error"), at(body, "detail"), at(body, "errors.0.message")];
  const found = candidates.find((c): c is string => typeof c === "string" && c.trim() !== "");
  return found ? oneLine(found) : `HTTP ${view.status}`;
}

export interface ClientOptions {
  /** Store the session again when the site rotates a required cookie or a token is refreshed. Default true. */
  persist?: boolean;
}

export class SiteClient {
  readonly site: Site;
  readonly operations: Record<string, Operation>;
  private session: Session;
  private readonly persist: boolean;
  private readonly timeoutMs: number;
  private readonly refreshing = new Set<string>();
  private readonly asked = new Map<string, Promise<string>>();
  /** The new address of a space that has moved, by host alias and old name: the next read of this run goes there at once. */
  private readonly moved = new Map<string, string>();
  /** Total time one command may spend waiting on the site's rate limit before it reports RATE_LIMITED. */
  private readonly waitBudgetMs = 20000;

  constructor(site: Site, operations: Record<string, Operation>, session: Session, options: ClientOptions = {}) {
    this.site = site;
    this.operations = operations;
    this.session = session;
    this.persist = options.persist ?? true;
    const timeout = Number(process.env[`${site.envPrefix}_TIMEOUT_MS`]);
    this.timeoutMs = Number.isFinite(timeout) && timeout > 0 ? timeout : (site.http?.timeoutMs ?? 30000);
  }

  /** Client for the stored session; AUTH_REQUIRED when there is none. */
  static fromSession(site: Site, operations: Record<string, Operation>): SiteClient {
    const session = readSession(site);
    if (!session) fail("AUTH_REQUIRED", `not signed in to ${site.name}`, loginHelp(site));
    if (session.origin !== resolveOrigin(site)) fail("AUTH_REQUIRED", `the stored session belongs to a different ${site.name} address`, loginHelp(site));
    return new SiteClient(site, operations, session);
  }

  /** A client around a session that is not stored yet (while signing in or importing). */
  static withSession(site: Site, operations: Record<string, Operation>, parts: { cookies?: Record<string, string>; tokens?: Record<string, string>; via: Session["via"]; source?: string }): SiteClient {
    const now = new Date().toISOString();
    const tokens = Object.fromEntries(Object.entries(parts.tokens ?? {}).map(([name, value]) => [name, { value, obtainedAt: now }]));
    return new SiteClient(site, operations, { origin: resolveOrigin(site), via: parts.via, ...(parts.source ? { source: parts.source } : {}), cookies: { ...parts.cookies }, tokens, savedAt: now }, { persist: false });
  }

  get user(): Session["user"] {
    return this.session.user;
  }

  private renewal: Promise<boolean> | undefined;

  /**
   * A browser changes the cookies of its session by itself, some sites every few minutes, and the copy taken from it ends then
   * although the user is still signed in there. So when the site says that the session is over, take the cookies once more from the
   * same profile of the same browser. They count only when the site names the same person: a change must never reach another account.
   */
  private renewed(): Promise<boolean> {
    return (this.renewal ??= (async () => {
      const from = /^(\w+), profile (.+)$/.exec(this.session.via === "import" ? (this.session.source ?? "") : "");
      const user = this.session.user;
      if (!this.persist || !from || !user) return false;
      const { readProfile } = await import("./browser-cookies.ts");
      const hosts = [...this.credentialedOrigins()].map((origin) => new URL(origin).hostname);
      for (const cookies of await readProfile(from[1] as string, from[2] as string, [new URL(this.site.origin).hostname, ...hosts])) {
        const client = SiteClient.withSession(this.site, this.operations, { cookies, via: "import", source: this.session.source });
        if (client.missing().length) continue;
        const now = await this.site.hooks.whoami(client).catch((error: unknown) => {
          if (isAuthRequired(error)) return undefined;
          throw error;
        });
        if (!now || (now.id ?? now.name) !== (user.id ?? user.name)) continue;
        Object.assign(this.session, client.exportSession(now));
        this.store();
        return true;
      }
      return false;
    })());
  }

  /** Does this answer say that nobody is signed in? */
  private saysSignedOut(view: ResponseView): boolean {
    return this.site.hooks.signedOut?.(view) === true || this.site.hooks.errorOf?.(view)?.kind === "auth" || view.status === 401;
  }

  /** Names of the required cookies and import-only tokens the session lacks (names only). */
  missing(): string[] {
    return missingFromSession(this.site, this.session);
  }

  /** Snapshot to store once the site has confirmed who is signed in. */
  exportSession(user: Session["user"]): Session {
    return { ...this.session, cookies: { ...this.session.cookies }, tokens: { ...this.session.tokens }, ...(user ? { user } : {}), savedAt: new Date().toISOString() };
  }

  private operation(id: string): Operation {
    const op = this.operations[id];
    if (!op) throw new Error(`operation "${id}" is not declared`);
    return op;
  }

  /** Does this host get the session's cookies? Only the main origin and hosts that declare it. */
  private credentialed(alias: string): boolean {
    return alias === "main" || this.site.hosts?.[alias]?.cookies === true;
  }

  /** Under a test override, an address on one of the site's real origins is fetched from the origin that stands in for it. */
  private redirected(url: URL): URL {
    for (const alias of ["main", ...Object.keys(this.site.hosts ?? {})]) {
      const real = alias === "main" ? this.site.origin : (this.site.hosts?.[alias]?.origin as string);
      const actual = resolveOrigin(this.site, alias);
      if (actual !== new URL(real).origin && url.origin === new URL(real).origin) return new URL(`${url.pathname}${url.search}`, actual);
    }
    return url;
  }

  private credentialedOrigins(): Set<string> {
    const origins = new Set([resolveOrigin(this.site)]);
    for (const [alias, host] of Object.entries(this.site.hosts ?? {})) if (host.cookies) origins.add(resolveOrigin(this.site, alias));
    return origins;
  }

  private tokensFor(op: Operation, space?: string): Array<[string, TokenSpec]> {
    const alias = op.host ?? "main";
    if (op.tokens === false || (space !== undefined && !isBelow(this.site, alias, space))) return [];
    return Object.entries(this.site.session.tokens ?? {}).filter(([name, spec]) => {
      if (this.refreshing.has(name)) return false;
      if (!(spec.hosts ?? ["main"]).includes(alias)) return false;
      return (spec.on ?? "all") === "all" || op.write;
    });
  }

  private async tokenValue(name: string, spec: TokenSpec, force = false): Promise<string> {
    if (spec.refresh.from === "cookie") {
      const value = this.session.cookies[spec.refresh.cookie];
      if (!value) fail("AUTH_REQUIRED", `the session lacks what the ${name} token is made from`, loginHelp(this.site));
      return spec.refresh.make ? spec.refresh.make(value) : value;
    }
    const stored = this.session.tokens[name];
    const fresh = stored && (!spec.ttlSeconds || Date.parse(stored.obtainedAt) + spec.ttlSeconds * 1000 > Date.now());
    if (stored && fresh && !force) return stored.value;
    if (spec.refresh.from === "import") {
      if (stored && !force) return stored.value;
      fail("AUTH_REQUIRED", `the ${name} token is missing or no longer accepted; only the user can renew it`, loginHelp(this.site));
    }
    if (spec.refresh.from === "program") {
      // Several requests go out at once and all of them need it: one asks, the others wait for the same answer.
      const asked = this.asked.get(name) ?? spec.refresh.value({ site: this.site, force });
      this.asked.set(name, asked);
      try {
        const given = await asked;
        if (typeof given !== "string" || !given) throw new Error(`the ${name} token: \`refresh.value\` gave no text`);
        if (this.session.tokens[name]?.value !== given) {
          this.session.tokens[name] = { value: given, obtainedAt: new Date().toISOString() };
          this.store();
        }
        return given;
      } finally {
        this.asked.delete(name);
      }
    }
    this.refreshing.add(name);
    let value: unknown;
    try {
      if (spec.refresh.from === "page") {
        const html = await this.fetchText(spec.refresh.path);
        value = spec.refresh.pattern.exec(html)?.[1];
        if (typeof value !== "string" || !value) {
          reportDrift(this.site, `the ${name} token is no longer on ${spec.refresh.path}`, { where: spec.refresh.path, expected: "a page that carries the token" });
        }
      } else {
        const answer = await this.call(spec.refresh.operation);
        value = at(answer, spec.refresh.at);
        if (typeof value !== "string" || !value) {
          reportDrift(this.site, `${spec.refresh.operation} no longer returns the ${name} token`, { where: spec.refresh.operation, expected: `a string at ${spec.refresh.at}`, observed: answer });
        }
      }
    } finally {
      this.refreshing.delete(name);
    }
    this.session.tokens[name] = { value, obtainedAt: new Date().toISOString() };
    this.store();
    return value;
  }

  private store(): void {
    if (this.persist && !this.site.sessionless) writeSession(this.site, { ...this.session, savedAt: new Date().toISOString() });
  }

  private async prepare(id: string, input: CallInput, mode: "send" | "plan", forceToken?: string): Promise<Prepared> {
    const op = this.operation(id);
    const alias = op.host ?? "main";
    const url = new URL(fillPath(op.path, input.path), input.space === undefined ? resolveOrigin(this.site, alias) : spaceOrigin(this.site, alias, input.space));
    const setQuery = (key: string, value: string | number | boolean | string[] | undefined): void => {
      if (value === undefined) return;
      if (Array.isArray(value)) for (const item of value) url.searchParams.append(key, item);
      else url.searchParams.set(key, String(value));
    };
    for (const [key, value] of Object.entries(op.fixed?.query ?? {})) setQuery(key, value);
    for (const [key, value] of Object.entries(input.query ?? {})) setQuery(key, value);
    if (op.paramsIn === "query" && op.paramsAt) url.searchParams.set(op.paramsAt, JSON.stringify(input.body ?? {}));

    let body: Dict | undefined;
    if (op.body !== "none" && op.body !== "bytes") {
      const values = input.body ?? {};
      body = op.paramsAt ? putAt(op.fixed?.body ?? {}, op.paramsAt.split("."), values) : { ...op.fixed?.body, ...values };
    }
    const headers: Record<string, string> = { accept: op.response === "json" ? "application/json" : "text/html,*/*;q=0.8", ...lower(this.site.http?.headers ?? {}) };
    if (op.body === "json") headers["content-type"] = "application/json";
    if (op.body === "form") headers["content-type"] = "application/x-www-form-urlencoded";
    Object.assign(headers, lower(op.fixed?.headers ?? {}));
    const files = Object.values(input.files ?? {});
    if (op.body === "bytes") {
      if (files.length !== 1 || input.body) throw new Error(`${id}: an upload takes exactly one file and no body`);
      headers["content-type"] = files[0]?.type ?? "application/octet-stream";
      for (const [name, value] of Object.entries(input.headers ?? {})) headers[name.toLowerCase()] = String(value);
    } else if (input.headers) throw new Error(`${id}: \`headers\` of a call are for an upload operation; constant ones belong in \`fixed\``);

    for (const [name, spec] of this.tokensFor(op, input.space)) {
      const value = mode === "plan" ? `(the ${name} token)` : await this.tokenValue(name, spec, forceToken === name);
      if ("header" in spec.send) headers[spec.send.header.toLowerCase()] = `${spec.send.prefix ?? ""}${value}`;
      else if ("query" in spec.send) url.searchParams.set(spec.send.query, value);
      else if (body) body[spec.send.body] = value;
    }
    const credentials = this.credentialed(alias) && (input.space === undefined || isBelow(this.site, alias, input.space));
    if (credentials) {
      const cookie = cookieHeader(this.session.cookies);
      if (cookie) headers.cookie = cookie;
    }
    return { id, op, url, headers, body, files: input.files ?? {}, credentials };
  }

  /** The exact request a call would send, without sending it (so a token that would have to be fetched first is named, not shown). */
  async plan(id: string, input: CallInput = {}): Promise<PlannedRequest> {
    const prepared = await this.prepare(id, input, "plan");
    const query: Record<string, string | string[]> = {};
    for (const key of new Set(prepared.url.searchParams.keys())) {
      const all = prepared.url.searchParams.getAll(key);
      query[key] = all.length === 1 ? (all[0] as string) : all;
    }
    const files = Object.fromEntries(Object.entries(prepared.files).map(([field, file]) => [field, `${file.name} (${file.data.byteLength} bytes)`]));
    return {
      operation: id,
      request: `${prepared.op.method} ${input.space === undefined ? "" : `(${input.space}) `}${prepared.url.pathname}`,
      ...(Object.keys(query).length ? { query } : {}),
      body_kind: prepared.op.body,
      ...(prepared.body !== undefined ? { body: prepared.body } : {}),
      ...(Object.keys(files).length ? { files } : {}),
      headers: Object.keys(prepared.headers).sort(),
    };
  }

  private encodeBody(prepared: Prepared): { body?: string | FormData | Uint8Array<ArrayBuffer>; headers: Record<string, string> } {
    const { op, body, files } = prepared;
    if (op.body === "bytes") return { body: Object.values(files)[0]?.data as Uint8Array<ArrayBuffer>, headers: prepared.headers };
    if (op.body === "none" || body === undefined) return { headers: prepared.headers };
    if (op.body === "json") return { body: JSON.stringify(body), headers: prepared.headers };
    const text = (value: unknown): string => (typeof value === "string" ? value : JSON.stringify(value));
    if (op.body === "form") {
      const params = new URLSearchParams();
      for (const [key, value] of Object.entries(body)) if (value !== undefined) params.set(key, text(value));
      return { body: params.toString(), headers: prepared.headers };
    }
    const data = new FormData();
    for (const [key, value] of Object.entries(body)) if (value !== undefined) data.set(key, text(value));
    for (const [field, file] of Object.entries(files)) data.set(field, new Blob([file.data as Uint8Array<ArrayBuffer>], { type: file.type ?? "application/octet-stream" }), file.name);
    return { body: data, headers: prepared.headers };
  }

  /** Requests of declared operations sent so far in this run (sign-in steps and kept answers not counted). */
  readonly sent = { reads: 0, writes: 0 };

  /** Count the request, and append one line to `<PREFIX>_SEND_LOG`: what went out, as the names and shapes `verify-params` compares with the fixtures. */
  private logSend(prepared: Prepared): void {
    if (!prepared.op.auth) this.sent[prepared.op.write ? "writes" : "reads"]++;
    const file = process.env[`${this.site.envPrefix}_SEND_LOG`];
    if (!file) return;
    const query: Record<string, string> = {};
    for (const key of prepared.url.searchParams.keys()) query[key] = "string";
    const line = {
      at: new Date().toISOString(),
      operation: prepared.id,
      method: prepared.op.method,
      host: prepared.op.host ?? "main",
      path: prepared.url.pathname,
      template: prepared.op.path,
      discriminator: prepared.op.discriminator ?? null,
      query,
      body_kind: prepared.op.body,
      body: prepared.body === undefined ? null : shapeOf(prepared.body),
      files: Object.keys(prepared.files),
      ...(prepared.op.body === "bytes" ? { bytes: Object.values(prepared.files)[0]?.data.byteLength } : {}),
      headers: Object.keys(prepared.headers).sort(),
      write: prepared.op.write,
    };
    this.appendSendLog(file, line);
  }

  /** `<PREFIX>_ANSWER_LOG`: what the site answered, for `site-kit words`. It is the account's own data, so the file is this user's alone. */
  private logAnswer(operation: string, data: unknown): void {
    const file = process.env[`${this.site.envPrefix}_ANSWER_LOG`];
    if (file) this.appendSendLog(file, { operation, data });
  }

  private appendSendLog(file: string, line: unknown): void {
    try {
      mkdirSync(dirname(file), { recursive: true });
      appendFileSync(file, `${JSON.stringify(line)}\n`, { mode: 0o600 });
    } catch {
      // The log is a test aid; failing to write it must not fail the command.
    }
  }

  /**
   * A download in the send log: one line per request of the chain, with the host that was asked.
   * `host` is the alias for one of the site's own hosts and the host name for any other (a file
   * store the site redirects to), which is how that name gets on record.
   */
  private logDownload(url: URL, headers: Record<string, string>): void {
    const file = process.env[`${this.site.envPrefix}_SEND_LOG`];
    if (!file) return;
    const alias = ["main", ...Object.keys(this.site.hosts ?? {})].find((name) => resolveOrigin(this.site, name) === url.origin);
    const query: Record<string, string> = {};
    for (const key of url.searchParams.keys()) query[key] = "string";
    this.appendSendLog(file, { at: new Date().toISOString(), operation: null, download: true, method: "GET", host: alias ?? url.host, path: url.pathname, template: null, discriminator: null, query, body_kind: "none", body: null, files: [], headers: Object.keys(headers).sort(), write: false });
  }

  /** A status `send` asks again for by itself. */
  private asksAgain(status: number): boolean {
    return (this.site.http?.retryStatuses ?? [429, 502, 503, 504]).includes(status);
  }

  /**
   * One fetch with the retry policy: a network failure or a status worth asking again for is
   * retried `retries` times with a growing pause, and a `Retry-After` is honoured as long as
   * the total wait stays inside the budget. A 429 was turned away before the site did anything,
   * so a write waits it out as well: that is the one case in which a write is sent again.
   */
  private async send(url: URL, init: Pick<Send, "method" | "headers" | "body">, retries: number, readBody = false): Promise<Answer> {
    // A test world stands in for the site's hosts it knows of; a request to any other would leave the machine.
    if (process.env[`${this.site.envPrefix}_BASE_URL`] && isLoopback(new URL(resolveOrigin(this.site))) && !isLoopback(url)) {
      fail("NETWORK_ERROR", `${url.host} was not asked: this run works on a test address, and that host is a real one`, [`Give it an alias in \`hosts\` of src/site.ts and an origin in the test harness, or point ${this.site.envPrefix}_BASE_URL_<ALIAS> at a test address`], { retry: "no: the test world lacks this host", meta: { sent: "no" } });
    }
    if (url.protocol === "https:") await tuneTls(this.site);
    // A tool names itself: some sites answer the runtime's own name ("node") with an empty page.
    const headers = { "user-agent": lower(this.site.http?.headers ?? {})["user-agent"] ?? `${this.site.bin}/${this.site.version}`, ...init.headers };
    let waited = 0;
    for (let attempt = 0; ; attempt++) {
      let res: Answer;
      try {
        res = await send(url, { ...init, headers, timeoutMs: this.timeoutMs });
        // An answer whose body breaks off is a failed request, not an empty answer: read it here, inside the retry.
        if (readBody) await res.text();
      } catch (error) {
        const failure = describeFailure(error);
        if (attempt < retries) {
          await sleep(backoff(attempt));
          continue;
        }
        fail("NETWORK_ERROR", `could not reach ${url.host} (${failure.text})`, ["Check the network connection and run the command again"], { meta: { sent: failure.sent } });
      }
      if (attempt < (res.status === 429 ? LIMIT_RETRIES : retries) && this.asksAgain(res.status) && !(await this.isBlocked(res))) {
        const wait = retryAfterMs(res.headers) ?? backoff(attempt);
        if (waited + wait <= this.waitBudgetMs) {
          res.drop();
          await sleep(wait);
          waited += wait;
          continue;
        }
      }
      return res;
    }
  }

  /** A page of a check against automation comes with statuses that are else worth asking again for; asking again only draws more of them. */
  private async isBlocked(res: Answer): Promise<boolean> {
    return isBlockPage(viewOf("", { status: res.status, headers: Object.fromEntries(res.headers), text: await res.text().catch(() => "") }));
  }

  /** Report such a page before its status is read as a refusal, a lost session, a limit or a change of the site. */
  private stopAtBlock(view: ResponseView, url: URL): void {
    if (!isBlockPage(view)) return;
    fail("BLOCKED", `a check against automation (or a firewall) at ${url.host} stopped this request (${view.operation}, HTTP ${view.status})`, [
      `Do it in the user's own browser: ${resolveOrigin(this.site)}`,
      `Do not repeat the command: more requests can make the block last longer${this.site.sessionless ? "" : ". It is no sign of an expired session: sign in again only if the page in the browser asks for it"}`,
      NOTHING_CHANGED,
    ]);
  }

  private absorb(res: Answer): void {
    const changed = absorbSetCookies(this.session.cookies, res.cookies);
    if (changed.some((name) => this.site.session.requiredCookies.includes(name)) && missingRequired(this.site, this.session) === 0) this.store();
  }

  private async view(id: string, res: Answer, url: URL): Promise<ResponseView> {
    const view = viewOf(id, { status: res.status, headers: Object.fromEntries(res.headers), text: await res.text().catch(() => "") });
    const location = res.status >= 300 && res.status < 400 ? res.headers.get("location") : null;
    if (location) {
      try {
        view.location = new URL(location, url);
      } catch {
        // A redirect without a usable target is classified by its status.
      }
    }
    return view;
  }

  /** Turn an answer that is not a success into one code of the taxonomy. Returns normally only for an answer worth reading. */
  private classify(view: ResponseView, op: Operation, retryAfter: number | undefined): void {
    const site = this.site;
    const who = `${site.name} (${view.operation})`;
    if (site.hooks.signedOut?.(view)) fail("AUTH_REQUIRED", `the ${site.name} session is missing or has expired`, loginHelp(site));
    const own = site.hooks.errorOf?.(view);
    if (own) {
      const message = oneLine(own.message);
      if (own.kind === "auth" && own.help) fail("AUTH_REQUIRED", message, own.help);
      if (own.kind === "auth") fail("AUTH_REQUIRED", `the ${site.name} session is missing or has expired (${message})`, loginHelp(site));
      if (own.kind === "forbidden") fail("FORBIDDEN", `${site.name} does not allow this: ${message}`, own.help ?? ["The signed-in account may not do this; there is nothing to retry"]);
      if (own.kind === "not_found") fail("NOT_FOUND", message, this.whereToLook(view));
      if (own.kind === "rate_limited") this.rateLimited(retryAfter);
      fail(site.errorCode, `${site.name} refused ${view.operation}: ${message}`, own.help);
    }
    const status = view.status;
    if (status === 401) fail("AUTH_REQUIRED", `the ${site.name} session is missing or has expired (HTTP 401)`, loginHelp(site));
    if (status === 403) fail("FORBIDDEN", `${site.name} does not allow this (${siteMessage(view)})`, ["The signed-in account may not do this; there is nothing to retry"]);
    if (status === 404) fail("NOT_FOUND", `${who} has no such item (${siteMessage(view)})`, this.whereToLook(view));
    if (status === 429) this.rateLimited(retryAfter);
    if (status >= 500) fail(site.errorCode, `${who} answered HTTP ${status}`, [`${site.name} may be having trouble; run the command again later`], { retry: "yes: later, as it is" });
    if (status >= 400) fail(site.errorCode, `${site.name} refused ${view.operation}: ${siteMessage(view)}`);
    if (status >= 300) fail(site.errorCode, `${who} answered with a redirect (HTTP ${status}) where an answer was expected`, [`If this is the sign-in page, the session has expired: run \`${site.bin} auth status\``]);

    // `error: null`, `false` or "" is how some sites say that there was none.
    if (op.kind === "rpc" && isDict(view.json) && view.json.error !== undefined && view.json.error !== null && view.json.error !== false && view.json.error !== "") {
      const error = view.json.error;
      // JSON-RPC 2.0: -32601 is "method not found". A declared method that no longer exists is drift.
      if (isDict(error) && error.code === -32601) {
        reportDrift(site, `${view.operation} is no longer a method of the site`, { where: view.operation, expected: "a known RPC method", observed: view.json, httpStatus: status });
      }
      fail(site.errorCode, `${site.name} refused ${view.operation}: ${oneLine(typeof error === "string" ? error : typeof at(error, "message") === "string" ? (at(error, "message") as string) : "the call failed")}`);
    }
    if (op.kind === "graphql" && isDict(view.json) && Array.isArray(view.json.errors) && view.json.errors.length > 0) {
      const first = view.json.errors[0];
      const message = oneLine(typeof at(first, "message") === "string" ? (at(first, "message") as string) : "the operation failed");
      const code = at(first, "extensions.code");
      // The document a persisted operation stands for is gone from the site: its hash or id changed with the site's client code.
      if (code === "PERSISTED_QUERY_NOT_FOUND" || /^PersistedQueryNot(Found|Supported)$/.test(message)) {
        reportDrift(site, `${view.operation}: the site no longer knows this persisted operation`, { where: view.operation, expected: "a hash or id the site's client code still uses", observed: view.json, httpStatus: status });
      }
      if (code === "UNAUTHENTICATED") fail("AUTH_REQUIRED", `the ${site.name} session is missing or has expired (${message})`, loginHelp(site));
      if (code === "FORBIDDEN") fail("FORBIDDEN", `${site.name} does not allow this: ${message}`);
      if (code === "NOT_FOUND") fail("NOT_FOUND", message, this.whereToLook(view));
      fail(site.errorCode, `${site.name} refused ${view.operation}: ${message}`);
    }
  }

  private whereToLook = (view: ResponseView): string[] => this.site.hooks.notFoundHelp?.(view) ?? [];

  private rateLimited(retryAfter: number | undefined): never {
    const seconds = retryAfter === undefined ? undefined : Math.max(1, Math.ceil(retryAfter / 1000));
    fail("RATE_LIMITED", `${this.site.name} asked this tool to slow down`, [seconds ? `Wait ${seconds} s, then run the same command again` : "Wait a little, then run the same command again", NOTHING_CHANGED], {
      retry: seconds ? `yes: after ${seconds} s` : "yes: after a pause",
    });
  }

  /** Call a declared operation and return its payload (after `unwrap`). */
  async call(id: string, input: CallInput = {}): Promise<unknown> {
    return (await this.exchange(id, input)).data;
  }

  /**
   * Where a space has moved to: a 301 or 308 of a read to the same path on another host. Any other redirect (to a sign-in page, to
   * a start page) is no move, and neither is one to the site's own origin, a port or an address of numbers.
   */
  private newSpace(op: Operation, input: CallInput, view: ResponseView): string | undefined {
    const to = view.location;
    const spec = this.site.hosts?.[op.host ?? "main"];
    if (op.write || input.space === undefined || !spec || !to || (view.status !== 301 && view.status !== 308)) return undefined;
    if (to.protocol !== "https:" || to.port || to.pathname !== fillPath(op.path, input.path) || to.origin === spec.origin || to.hostname === input.space) return undefined;
    return /^[a-z0-9-]+(\.[a-z0-9-]+)*\.[a-z][a-z0-9-]*$/i.test(to.hostname) && !this.site.hooks.signedOut?.(view) ? to.hostname : undefined;
  }

  /** Like `call`, and also returns the answer as received (status, headers, text). */
  async exchange(id: string, input: CallInput = {}): Promise<{ data: unknown; response: ResponseView }> {
    const op = this.operation(id);
    let forceToken: string | undefined;
    // A limit told in an answer that looks fine (HTTP 200 and a sentence): a read waits and asks again, as `send` does for a 429.
    let limited = 0;
    let waited = 0;
    let moves = 0;
    const known = op.write || input.space === undefined ? undefined : this.moved.get(`${op.host} ${input.space}`);
    const from = input.space;
    if (known) input = { ...input, space: known };
    for (let round = 0; ; round++) {
      let prepared = await this.prepare(id, input, "send", forceToken);
      // An operation that declares `cache`: the stored answer, when it is young enough, is the answer.
      // The answer of a space is kept under the name that was asked for: a later run finds it wherever the space has moved to.
      const { href, pathname, search } = prepared.url;
      const key = op.cache !== undefined && !op.write ? await answerKey([id, op.method, from === undefined ? href : `${from}${pathname}${search}`, prepared.body ?? null]) : undefined;
      const stored = key ? readAnswer(this.site, key) : undefined;
      if (stored && !wantsFresh() && Date.parse(stored.savedAt) + (op.cache ?? 0) * 1000 > Date.now()) {
        noteCachedRead(new Date(stored.savedAt), id);
        return this.read(id, op, viewOf(id, stored));
      }
      // An older one may still be current: a GET says which version it holds, and the site may answer 304 with no body.
      if (stored && op.method === "GET") {
        if (stored.headers.etag) prepared.headers["if-none-match"] = stored.headers.etag;
        else if (stored.headers["last-modified"]) prepared.headers["if-modified-since"] = stored.headers["last-modified"];
      }
      let res: Answer;
      for (let hop = 0; ; hop++) {
        const encoded = this.encodeBody(prepared);
        if (hop === 0) this.logSend(prepared);
        res = await this.send(prepared.url, { method: hop === 0 ? op.method : "GET", headers: encoded.headers, ...(hop === 0 && encoded.body !== undefined ? { body: encoded.body } : {}) }, op.write ? 0 : 2, true);
        if (prepared.credentials) this.absorb(res);
        // A page may move inside the site; the session follows it there and nowhere else.
        const location = res.status >= 300 && res.status < 400 ? res.headers.get("location") : null;
        if (!isPage(op) || !location || hop >= 5) break;
        const next = new URL(location, prepared.url);
        if (next.origin !== prepared.url.origin) break;
        if (this.site.hooks.signedOut?.(await this.view(id, res, prepared.url))) fail("AUTH_REQUIRED", `the ${this.site.name} session is missing or has expired`, loginHelp(this.site));
        res.drop();
        prepared = { ...prepared, url: next, body: undefined, files: {} };
      }
      // What was read before a write says nothing about the site after it, whatever became of the write.
      if (op.write) clearAnswers(this.site);
      if (res.status === 304 && stored && key) {
        res.drop();
        writeAnswer(this.site, key, { ...stored, savedAt: new Date().toISOString() });
        noteFreshRead();
        return this.read(id, op, viewOf(id, stored));
      }
      const retryAfter = retryAfterMs(res.headers);
      const view = await this.view(id, res, prepared.url);
      this.stopAtBlock(view, prepared.url);
      const space = moves < 3 ? this.newSpace(op, input, view) : undefined;
      if (space) {
        // The request is made anew for the new address, so what belongs to the session goes along only where the site definition says so.
        input = { ...input, space };
        this.moved.set(`${op.host} ${from}`, space);
        moves++;
        round--;
        continue;
      }
      const rejected = round === 0 ? this.site.hooks.tokenRejected?.(view) : undefined;
      const spec = rejected ? this.site.session.tokens?.[rejected] : undefined;
      if (rejected && spec && spec.refresh.from !== "import" && spec.refresh.from !== "cookie") {
        // The site said it refused the request because of the token, so nothing was applied: one resend is safe, also for a write.
        forceToken = rejected;
        continue;
      }
      // Nothing was applied for somebody who is not signed in: with the browser's newer cookies the same request goes out once more.
      if (prepared.credentials && round === 0 && this.saysSignedOut(view) && (await this.renewed())) continue;
      if (!op.write && limited < 2 && !this.asksAgain(view.status) && !this.site.hooks.signedOut?.(view) && this.site.hooks.errorOf?.(view)?.kind === "rate_limited") {
        const wait = retryAfter ?? backoff(limited);
        if (waited + wait <= this.waitBudgetMs) {
          await sleep(wait);
          waited += wait;
          limited++;
          round--;
          continue;
        }
      }
      this.classify(view, op, retryAfter);
      const result = this.read(id, op, view);
      this.logAnswer(id, result.data);
      // Stored only once it was accepted and read: an error or a drifted answer is never kept.
      if (!op.write) noteFreshRead();
      if (key) writeAnswer(this.site, key, { savedAt: new Date().toISOString(), status: view.status, headers: view.headers, text: view.text });
      return result;
    }
  }

  /** The payload of an accepted answer: parsed, unwrapped, and checked for what the commands read from it. */
  private read(id: string, op: Operation, view: ResponseView): { data: unknown; response: ResponseView } {
    if (op.kind === "page-data") {
      const data: Dict = {};
      for (const [name, spot] of Object.entries(op.data ?? {})) {
        const value = readSpot(view.text, spot);
        if (value === undefined) {
          const what = `${locatorText(spot)}${spot.at ? ` (at ${spot.at})` : ""}`;
          reportDrift(this.site, `the page of ${id} no longer carries ${what}`, { where: id, expected: `${what} holding JSON`, observed: { contentType: view.contentType, length: view.text.length }, httpStatus: view.status });
        }
        data[name] = value;
      }
      if (op.requires?.length) expectRequires(this.site, id, data, op.requires);
      return { data, response: view };
    }
    if (op.response === "text") return { data: view.text, response: view };
    if (view.json === undefined) {
      reportDrift(this.site, `${id} did not answer with JSON`, { where: id, expected: "a JSON body", observed: { contentType: view.contentType }, httpStatus: view.status });
    }
    const data = op.unwrap ? at(view.json, op.unwrap) : view.json;
    if (op.unwrap && data === undefined) {
      reportDrift(this.site, `${id} no longer wraps its answer in "${op.unwrap}"`, { where: id, expected: `a member "${op.unwrap}"`, observed: view.json, httpStatus: view.status });
    }
    if (op.requires?.length) expectRequires(this.site, id, data, op.requires);
    return { data, response: view };
  }

  /** GET a path of the main origin as text, with the session; for token refresh and site hooks. */
  async fetchText(path: string): Promise<string> {
    const id = `page ${path}`;
    const client = new SiteClient(this.site, { ...this.operations, [id]: page(path) }, this.session, { persist: this.persist });
    for (const name of this.refreshing) client.refreshing.add(name);
    return (await client.call(id)) as string;
  }

  /**
   * GET any URL as a stream, redirects followed by hand: the session's cookies go to the site's
   * own credentialed hosts (a cookie belongs to its site) and not to a host the chain moved on to.
   * For downloads.
   */
  async openStream(source: string, headers: Record<string, string> = {}): Promise<{ response: Answer; url: URL; credentialed: boolean }> {
    const own = this.credentialedOrigins();
    let url = new URL(source, resolveOrigin(this.site));
    let left = false;
    for (let hop = 0; hop < 8; hop++) {
      url = this.redirected(url);
      if (!own.has(url.origin)) left = true;
      const withCredentials = !left;
      const sent: Record<string, string> = { accept: "*/*", ...lower(headers) };
      if (withCredentials) {
        const cookie = cookieHeader(this.session.cookies);
        if (cookie) sent.cookie = cookie;
      }
      this.logDownload(url, sent);
      const response = await this.send(url, { method: "GET", headers: sent }, 2);
      if (withCredentials) this.absorb(response);
      if (response.status >= 300 && response.status < 400) {
        const location = response.headers.get("location");
        if (!location) {
          response.drop();
          fail(this.site.errorCode, `HTTP ${response.status} without a redirect target while downloading`);
        }
        const next = new URL(location, url);
        if (isCheckHost(next.hostname)) this.stopAtBlock(await this.view("download", response, url), url);
        if (withCredentials && this.site.hooks.signedOut?.(await this.view("download", response, url))) {
          fail("AUTH_REQUIRED", `${this.site.name} sent the download to its sign-in page`, loginHelp(this.site));
        }
        response.drop();
        url = next;
        continue;
      }
      // A check can answer with a status of success, and must not be saved as the file. Only a page is looked into: files stay a stream.
      const type = (response.headers.get("content-type") ?? "").toLowerCase();
      const text = response.status >= 400 ? await response.text().catch(() => "") : !type || type.includes("html") ? await response.head(WAITING_PAGE_CHARS) : "";
      this.stopAtBlock(viewOf("download", { status: response.status, headers: Object.fromEntries(response.headers), text }), url);
      return { response, url, credentialed: withCredentials };
    }
    fail(this.site.errorCode, "too many redirects while downloading");
  }

  /** Classify a failed download answer; shares the taxonomy with `call`. */
  async failDownload(response: Answer, url: URL): Promise<never> {
    const retryAfter = retryAfterMs(response.headers);
    const view = await this.view("download", response, url);
    this.classify(view, page(url.pathname), retryAfter);
    fail(this.site.errorCode, `the download from ${url.host} failed (HTTP ${view.status})`);
  }

  /** True when the hooks read this answer as the sign-in page. */
  looksSignedOut(view: ResponseView): boolean {
    return this.site.hooks.signedOut?.(view) === true;
  }
}

/** An answer as the hooks and the commands see it, from what arrived or from what was stored. */
function viewOf(id: string, answer: Pick<StoredAnswer, "status" | "headers" | "text">): ResponseView {
  const contentType = (answer.headers["content-type"] ?? "").toLowerCase();
  let json: unknown;
  if (contentType.includes("event-stream")) json = lastEvent(answer.text);
  else if (answer.text && (contentType.includes("json") || /^\s*[[{]/.test(answer.text))) {
    try {
      json = JSON.parse(answer.text);
    } catch {
      json = undefined;
    }
  }
  return { operation: id, status: answer.status, headers: answer.headers, contentType, text: answer.text, json };
}

/** An answer sent as a stream of events (JSON-RPC over HTTP): its last event that carries JSON is the answer, the ones before it tell of progress. */
function lastEvent(text: string): unknown {
  for (const event of text.split(/\r?\n\r?\n/).reverse()) {
    const data = event.split(/\r?\n/).filter((line) => line.startsWith("data:")).map((line) => line.slice(5).replace(/^ /, "")).join("\n");
    if (!data) continue;
    try {
      return JSON.parse(data);
    } catch {
      // an event that is no JSON (a ping)
    }
  }
  return undefined;
}

function lower(headers: Record<string, string>): Record<string, string> {
  return Object.fromEntries(Object.entries(headers).map(([name, value]) => [name.toLowerCase(), value]));
}

function missingRequired(site: Site, session: Session): number {
  return site.session.requiredCookies.filter((name) => !session.cookies[name]).length;
}

/**
 * The API of one site: its declared operations bound to the stored session. Commands use
 * `api.call("books.list", {...})`; the kit's own commands (`auth`, `doctor`, `api`) get the same object.
 */
export interface Api<Id extends string = string> {
  site: Site;
  /** Every operation of the site declared so far, by this module or another (one table per site). */
  operations: Record<Id, Operation>;
  /** A client for the stored session (AUTH_REQUIRED when there is none). One per process. */
  client: () => SiteClient;
  call: (id: Id, input?: CallInput) => Promise<unknown>;
  plan: (id: Id, input?: CallInput) => Promise<PlannedRequest>;
  /**
   * Run `fn` over `items` in parallel and return the results in the order of the items. At most
   * `concurrency` requests are in flight (the user's setting, default 6): the one bound a bulk
   * command needs, with no pause between requests.
   */
  map: <T, R>(items: readonly T[], fn: (item: T, index: number) => Promise<R>) => Promise<R[]>;
}

/** One operation table and one client per site, shared by every `defineApi` of that site (the site's own and each feature group's). */
const tables = new WeakMap<Site, { operations: Record<string, Operation>; client?: SiteClient }>();

/**
 * Declare operations of a site. It may be called once per module that declares some (`src/api.ts`
 * and each feature group's `api.ts`): the ids are typed per call, the table behind them is one,
 * and so is the client (one session read, one connection pool per run). `operations` of the
 * returned object is that shared table: everything declared by the modules loaded so far.
 */
export function defineApi<Id extends string>(site: Site, operations: Record<Id, Operation>): Api<Id> {
  let table = tables.get(site);
  if (!table) tables.set(site, (table = { operations: {} }));
  const shared = table;
  for (const [id, op] of Object.entries<Operation>(operations)) {
    if (op.host && !site.hosts?.[op.host]) throw new Error(`operation ${id}: host alias "${op.host}" is not declared in defineSite`);
    if (op.cache !== undefined && (op.write || op.auth || !Number.isFinite(op.cache) || op.cache < 0)) throw new Error(`operation ${id}: \`cache\` is a number of seconds, for a read (not a write, not a sign-in step)`);
    if (shared.operations[id] && shared.operations[id] !== op) throw new Error(`operation ${id} is declared twice (operation ids are unique across src/api.ts and every feature group)`);
    shared.operations[id] = op;
  }
  const client = (): SiteClient => (shared.client ??= SiteClient.fromSession(site, shared.operations));
  return {
    site,
    operations: shared.operations as Record<Id, Operation>,
    client,
    call: (id, input) => client().call(id, input),
    plan: (id, input) => client().plan(id, input),
    map: (items, fn) => mapLimit(items, concurrency(site), fn),
  };
}

/** True for an error that means "the session is the problem", which callers often turn into a status line instead of a failure. */
export const isAuthRequired = (error: unknown): boolean => isAxiError(error) && error.code === "AUTH_REQUIRED";

/** True when it is the session of the site itself, and not the sign-in that one of its other hosts has beside it: the help of the error says which. */
export const isSessionLost = (site: Site, error: unknown): boolean => isAxiError(error) && isAuthRequired(error) && error.suggestions.join("\n") === loginHelp(site).join("\n");
