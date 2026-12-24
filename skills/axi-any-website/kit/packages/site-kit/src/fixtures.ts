import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { conforms, normalizeShape, shapeOf, type Shape } from "./contract.ts";
import type { Discriminator, Operation } from "./http.ts";
import { at, isDict } from "./json.ts";
import { locatorOf, locatorProblem, locatorText, readSpot, sameLocator, type PageLocator, type PageSpot } from "./page-data.ts";
import type { Site } from "./site.ts";

/**
 * Recon fixtures: one captured request of the page per file, as names and shapes, with a synthesized answer.
 * The format is specified in docs/fixture-format.md (version 1). This module is the single reader
 * and the single definition of "request identity", shared by the fake server, `verify-params` and
 * `site-kit baseline`. Members it does not know are ignored.
 */
export type FixtureBodyKind = "none" | "json" | "form" | "multipart" | "text" | "binary";

export interface Fixture {
  id: string;
  /** The folder it was read from: the site's own `fixtures/`, or a feature group's. */
  dir?: string;
  feature?: string;
  request: {
    method: string;
    origin: string;
    path: string;
    query: Record<string, Shape>;
    discriminator: Discriminator | null;
    headers: string[];
    body: { kind: FixtureBodyKind; shape: Shape | null };
    /** What the capture says the request does to the site; absent when it gives no verdict. */
    effect?: "read" | "write" | "unknown";
  };
  response: {
    status: number;
    headers: Record<string, string>;
    bodyKind: "json" | "text" | "base64" | "none";
    body: unknown;
    shape: Shape | null;
    /** A 2xx answer that is the site's refusal: served, like an error status, only when a test selects it. */
    refused?: true;
    /** A page fixture: the data spots of the document in `body` (see "Page fixtures" in the format). */
    page?: { data: PageDatum[] };
  };
}

/** One data spot of a page fixture: where it is, the path inside its value the shape describes, and that shape. */
export interface PageDatum {
  from: PageLocator;
  at?: string;
  shape: Shape;
}

export class FixtureError extends Error {}

const BODY_KINDS = ["none", "json", "form", "multipart", "text", "binary"];
const RESPONSE_KINDS = ["json", "text", "base64", "none"];

function parseFixture(file: string, data: unknown, problems: string[]): Fixture | undefined {
  const bad = (what: string): undefined => void problems.push(`${file}: ${what}`);
  if (!isDict(data)) return bad("not a JSON object");
  if (data.fixture_version !== 1) return bad("fixture_version must be 1");
  const id = data.id;
  if (typeof id !== "string" || !/^[a-z0-9][a-z0-9._-]*$/.test(id)) return bad("id must match [a-z0-9][a-z0-9._-]*");
  if (`${id}.json` !== file) return bad(`id "${id}" must equal the file name without .json`);
  const request = data.request;
  const response = data.response;
  if (!isDict(request)) return bad("request is missing");
  if (!isDict(response)) return bad("response is missing");
  if (typeof request.method !== "string" || request.method !== request.method.toUpperCase()) return bad("request.method must be an upper-case string");
  let origin: string;
  try {
    origin = new URL(String(request.origin)).origin;
  } catch {
    return bad("request.origin must be scheme://host[:port]");
  }
  if (typeof request.path !== "string" || !request.path.startsWith("/") || request.path.includes("?")) return bad("request.path must start with / and carry no query string");
  let discriminator: Discriminator | null = null;
  if (request.discriminator !== undefined && request.discriminator !== null) {
    const d = request.discriminator;
    if (!isDict(d) || !["query", "body", "header"].includes(String(d.in)) || typeof d.key !== "string" || typeof d.value !== "string") {
      return bad('request.discriminator must be null or {"in": "query"|"body"|"header", "key": "...", "value": "..."}');
    }
    discriminator = { in: d.in as Discriminator["in"], key: d.key, value: d.value };
  }
  const body = isDict(request.body) ? request.body : {};
  const kind = body.kind === undefined ? "none" : String(body.kind);
  if (!BODY_KINDS.includes(kind)) return bad(`request.body.kind must be one of ${BODY_KINDS.join(", ")}`);
  const headers = Array.isArray(request.headers) ? request.headers.filter((h): h is string => typeof h === "string").map((h) => h.toLowerCase()) : [];
  if (typeof response.status !== "number") return bad("response.status must be a number");
  const bodyKind = String(response.body_kind);
  if (!RESPONSE_KINDS.includes(bodyKind)) return bad(`response.body_kind must be one of ${RESPONSE_KINDS.join(", ")}`);
  if ((bodyKind === "text" || bodyKind === "base64") && typeof response.body !== "string") return bad(`response.body must be a string for body_kind ${bodyKind}`);
  const shape = response.shape === undefined || response.shape === null ? null : normalizeShape(response.shape as Shape);
  let page: { data: PageDatum[] } | undefined;
  if (response.page !== undefined) {
    if (bodyKind !== "text") return bad("response.page is for a document: response.body_kind must be text");
    const data = isDict(response.page) ? response.page.data : undefined;
    if (!Array.isArray(data) || data.length === 0) return bad("response.page.data must be a non-empty list of data spots");
    page = { data: [] };
    for (const [index, entry] of data.entries()) {
      const where = `response.page.data[${index}]`;
      if (!isDict(entry)) return bad(`${where} must be an object`);
      const wrong = locatorProblem(entry.from);
      if (wrong) return bad(`${where}.from ${wrong}`);
      if (entry.at !== undefined && (typeof entry.at !== "string" || !entry.at)) return bad(`${where}.at must be a dot path`);
      if (entry.shape === undefined || entry.shape === null) return bad(`${where}.shape is required`);
      const datum: PageDatum = { from: locatorOf(entry.from as PageSpot), ...(typeof entry.at === "string" ? { at: entry.at } : {}), shape: normalizeShape(entry.shape as Shape) };
      // A page fixture proves that its locators work: every spot is read from the body and fits its shape.
      const value = readSpot(String(response.body), { ...datum.from, ...(datum.at ? { at: datum.at } : {}) });
      if (value === undefined) return bad(`${where}: ${locatorText(datum.from)}${datum.at ? ` has nothing at ${datum.at}` : " cannot be read from response.body as JSON"}`);
      const violations = conforms(shapeOf(value), datum.shape);
      if (violations.length) return bad(`${where}: the value in response.body does not conform to its shape (${violations.map((v) => `${v.path || "top"}: expected ${v.expected}, ${v.observed}`).join("; ")})`);
      if (page.data.some((other) => sameLocator(other.from, datum.from) && other.at === datum.at)) return bad(`${where} names a spot the fixture already has`);
      page.data.push(datum);
    }
  }
  if (bodyKind === "json") {
    if (shape === null) return bad("response.shape is required for a json body");
    const violations = conforms(shapeOf(response.body), shape);
    if (violations.length) {
      return bad(`response.body does not conform to response.shape (${violations.map((v) => `${v.path || "top"}: expected ${v.expected}, ${v.observed}`).join("; ")})`);
    }
  }
  const responseHeaders: Record<string, string> = {};
  if (isDict(response.headers)) {
    for (const [name, value] of Object.entries(response.headers)) {
      if (name.toLowerCase() === "set-cookie") return bad("response.headers must not carry set-cookie");
      if (typeof value === "string") responseHeaders[name.toLowerCase()] = value;
    }
  }
  const fixture: Fixture = {
    id,
    request: {
      method: request.method,
      origin,
      path: request.path,
      query: isDict(request.query) ? (request.query as Record<string, Shape>) : {},
      discriminator,
      headers,
      body: { kind: kind as FixtureBodyKind, shape: body.shape === undefined || body.shape === null ? null : normalizeShape(body.shape as Shape) },
    },
    response: { status: response.status, headers: responseHeaders, bodyKind: bodyKind as Fixture["response"]["bodyKind"], body: response.body, shape, ...(page ? { page } : {}), ...(response.refused === true ? { refused: true as const } : {}) },
  };
  if (typeof data.feature === "string") fixture.feature = data.feature;
  if (request.effect !== undefined) {
    if (request.effect !== "read" && request.effect !== "write" && request.effect !== "unknown") return bad('request.effect must be "read", "write" or "unknown" (or absent)');
    fixture.request.effect = request.effect;
  }
  return fixture;
}

/**
 * Read every `*.json` of one fixtures folder, or of several (the site's own and each feature
 * group's). Ids are unique across all of them. All problems are reported together, each with its file.
 */
export function loadFixtures(dirs: string | string[]): Fixture[] {
  const list = Array.isArray(dirs) ? dirs : [dirs];
  if (!Array.isArray(dirs) && !existsSync(dirs)) throw new FixtureError(`the fixtures folder ${dirs} does not exist`);
  const problems: string[] = [];
  const fixtures: Fixture[] = [];
  const from = new Map<string, string>();
  for (const dir of list) {
    if (!existsSync(dir)) continue;
    for (const file of readdirSync(dir).filter((f) => f.endsWith(".json")).sort()) {
      const label = list.length > 1 ? join(dir, file) : file;
      let data: unknown;
      try {
        data = JSON.parse(readFileSync(join(dir, file), "utf8"));
      } catch {
        problems.push(`${label}: not valid JSON`);
        continue;
      }
      const found: string[] = [];
      const fixture = parseFixture(file, data, found);
      problems.push(...found.map((problem) => (list.length > 1 ? join(dir, problem) : problem)));
      if (!fixture) continue;
      const other = from.get(fixture.id);
      if (other) problems.push(`${label}: the id "${fixture.id}" is also used by ${other}; fixture ids are unique across all fixture folders`);
      from.set(fixture.id, label);
      fixture.dir = dir;
      fixtures.push(fixture);
    }
  }
  if (problems.length) throw new FixtureError(`fixtures do not follow docs/fixture-format.md:\n- ${problems.join("\n- ")}`);
  return fixtures;
}

/** `/api/books/{id}` -> a pattern in which each `{name}` matches one non-empty segment, or what a segment holds beside it (`c-{id}`). */
export function templateRegex(template: string): RegExp {
  const pattern = template
    .split(/(\{[^}]+\})/)
    .map((part) => (/^\{\+/.test(part) ? ".+" : /^\{[^}]+\}$/.test(part) ? "[^/]+" : part.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")))
    .join("");
  return new RegExp(`^${pattern}/?$`);
}

/** Names of path variables are free; only their position counts. */
export const normalizeTemplate = (template: string): string => template.replace(/\{[^}]+\}/g, "{}");

export function identityText(method: string, origin: string, path: string, discriminator: Discriminator | null | undefined): string {
  return `${method} ${origin} ${normalizeTemplate(path)}${discriminator ? ` [${discriminator.in} ${discriminator.key}=${discriminator.value}]` : ""}`;
}

export interface IncomingRequest {
  method: string;
  origin: string;
  path: string;
  query: Record<string, string | string[]>;
  headers: Record<string, string>;
  /** Parsed body: a JSON value, or an object of form or multipart fields. */
  body: unknown;
}

export function discriminatorOf(request: IncomingRequest, d: Discriminator): string | undefined {
  if (d.in === "query") {
    const value = request.query[d.key];
    return Array.isArray(value) ? value[0] : value;
  }
  if (d.in === "header") return request.headers[d.key.toLowerCase()];
  const value = at(request.body, d.key);
  return typeof value === "string" ? value : undefined;
}

export const isSuccess = (fixture: Fixture): boolean => fixture.response.status >= 200 && fixture.response.status < 300 && fixture.response.refused !== true;

/**
 * The fixture a request belongs to, by the identity rule of docs/fixture-format.md; the most
 * specific wins. A fixture of an error answer (any status outside 2xx) stands for a case, not
 * for the endpoint: it is a candidate only while a test has selected it (`selected`), and a
 * selected fixture that fits wins over every other. So a captured 404 next to the captured 200
 * never answers the ordinary requests.
 *
 * Two feature groups that use the same request each have a fixture of it. `home` says whose turn it
 * is: a fixture it calls "own" (the group of the running test file) or "site" (the site's own
 * folder) wins over every fixture of another group ("other"), and "own" wins a tie with "site". So
 * a group's tests get the answers they get when that group is tested alone, and another group's
 * fixture answers only what those two leave unanswered.
 */
export function matchFixture(fixtures: Fixture[], request: IncomingRequest, selected: ReadonlySet<string> = new Set(), home?: (fixture: Fixture) => "own" | "site" | "other"): Fixture | undefined {
  let best: { fixture: Fixture; score: number[] } | undefined;
  const keys = new Set(Object.keys(request.query));
  const sent = keysOf(isDict(request.body) || Array.isArray(request.body) ? shapeOf(request.body) : null);
  for (const fixture of fixtures) {
    const chosen = selected.has(fixture.id);
    if (!chosen && !isSuccess(fixture)) continue;
    const r = fixture.request;
    if (r.method !== request.method || r.origin !== request.origin) continue;
    if (!templateRegex(r.path).test(request.path)) continue;
    if (r.discriminator && discriminatorOf(request, r.discriminator) !== r.discriminator.value) continue;
    const literal = r.path.split("/").filter((s) => s && !/^\{[^}]+\}$/.test(s)).length;
    const fixtureKeys = Object.keys(r.query)
      .map((k) => (k.endsWith("?") ? k.slice(0, -1) : k))
      .filter((k) => !(r.discriminator?.in === "query" && r.discriminator.key === k));
    const requestKeys = [...keys].filter((k) => !(r.discriminator?.in === "query" && r.discriminator.key === k));
    const shared = fixtureKeys.filter((k) => keys.has(k)).length;
    const closeness = shared * 2 - fixtureKeys.length - requestKeys.length;
    const place = home?.(fixture);
    const score = [chosen ? 1 : 0, place === "other" ? 0 : 1, literal, r.discriminator ? 1 : 0, closeness, near(sent, keysOf(r.body.shape)), place === "own" ? 1 : 0];
    if (!best || compare(score, best.score) > 0) best = { fixture, score };
  }
  return best?.fixture;
}

/** Every key of a body with the way to it, lists as `[]`; a key that may be absent counts like any other. */
function keysOf(shape: Shape | null, at = "", into = new Set<string>()): Set<string> {
  if (Array.isArray(shape)) for (const one of shape) keysOf(one as Shape, `${at}[]`, into);
  else if (isDict(shape))
    for (const [key, below] of Object.entries(shape)) {
      const path = `${at}.${key.endsWith("?") ? key.slice(0, -1) : key}`;
      into.add(path);
      keysOf(below as Shape, path, into);
    }
  return into;
}
/** How much two sets of keys have in common, less what only one of them has. */
const near = (a: ReadonlySet<string>, b: ReadonlySet<string>): number => [...a].filter((key) => b.has(key)).length * 2 - a.size - b.size;

function compare(a: number[], b: number[]): number {
  for (let i = 0; i < a.length; i++) {
    const diff = (a[i] ?? 0) - (b[i] ?? 0);
    if (diff !== 0) return diff;
  }
  return 0;
}

/** The real origin an operation is sent to (never the test override). */
export function operationOrigin(site: Site, op: Operation): string {
  return op.host ? (site.hosts?.[op.host]?.origin ?? site.origin) : site.origin;
}

/** Does the operation carry this key with this value in that place of every request it sends (its discriminator, or a constant of its query, body or headers)? */
function carries(op: Operation, d: Discriminator): boolean {
  const own = op.discriminator;
  if (own && own.in === d.in && own.key === d.key && own.value === d.value) return true;
  const fixed = d.in === "query" ? op.fixed?.query?.[d.key] : d.in === "body" ? at(op.fixed?.body, d.key) : Object.entries(op.fixed?.headers ?? {}).find(([name]) => name.toLowerCase() === d.key.toLowerCase())?.[1];
  return fixed === d.value;
}

/**
 * Is this fixture a capture of the request this operation sends? Same method and origin, paths
 * that fit each other, and the same discriminator. A request may carry what tells it apart in two
 * places (an RPC method name in the query AND in the body) while each side names one: they are
 * the same identity when key and value are equal and the operation carries that value in the
 * place the fixture names.
 */
export function fixtureBacks(site: Site, op: Operation, fixture: Fixture): boolean {
  const r = fixture.request;
  if (r.method !== op.method || r.origin !== operationOrigin(site, op)) return false;
  const a = op.discriminator;
  const b = r.discriminator;
  if (Boolean(a) !== Boolean(b)) return false;
  if (a && b && (a.key !== b.key || a.value !== b.value || !carries(op, b))) return false;
  if (normalizeTemplate(op.path) === normalizeTemplate(r.path)) return true;
  // Recon may have seen one concrete path only, or the two sides may have cut the template differently.
  const concrete = (template: string): boolean => !template.includes("{");
  return (concrete(r.path) && templateRegex(op.path).test(r.path)) || (concrete(op.path) && templateRegex(r.path).test(op.path));
}

/** The part of a shape at a dot path (`props.books`): through object keys, optional or not; undefined when the shape does not go there. */
function shapeAt(shape: Shape, path: string): Shape | undefined {
  let current: Shape = shape;
  for (const key of path.split(".").filter(Boolean)) {
    if (typeof current !== "object" || Array.isArray(current)) return undefined;
    const next: Shape | undefined = current[key] ?? current[`${key}?`] ?? current["*"];
    if (next === undefined) return undefined;
    current = next;
  }
  return current;
}

/**
 * The shape a page fixture records for a spot an operation reads: the fixture has the same
 * locator, and its `at` is the operation's or a prefix of it. Undefined when the fixture does not
 * record the spot.
 */
export function spotShape(fixture: Fixture, spot: PageSpot): Shape | undefined {
  const wanted = spot.at ?? "";
  for (const datum of fixture.response.page?.data ?? []) {
    if (!sameLocator(datum.from, spot)) continue;
    const have = datum.at ?? "";
    if (have === wanted) return datum.shape;
    if (have === "" || wanted.startsWith(`${have}.`)) {
      const found = shapeAt(datum.shape, have === "" ? wanted : wanted.slice(have.length + 1));
      if (found !== undefined) return found;
    }
  }
  return undefined;
}
