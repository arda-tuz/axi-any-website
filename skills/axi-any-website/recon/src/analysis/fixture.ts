import type { Shape } from "../core/core.ts";
import { checkFixture, type Fixture, type KitShape } from "../fixture-format.ts";
import { core } from "../core/instance.ts";
import type { BodyFile, IndexRecord } from "../ledger/model.ts";
import type { Endpoint } from "./endpoints.ts";
import type { Link } from "./link.ts";
import { recordRw } from "./rw.ts";
import { refusal } from "./refusal.ts";
import { isEntryId, isTag } from "./tags.ts";

/** A ledger shape is a kit shape: both follow the kit's fixture format, maps included. */
export const toKitShape = (shape: Shape): KitShape => shape;

const plainObject = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === "object" && !Array.isArray(v);
const kindOf = (v: unknown): string => (v === null || v === undefined ? "null" : Array.isArray(v) ? "array" : typeof v);

/** What the caller knows better than the rules: paths that are maps, paths that are not. */
export interface MapOverrides {
  map: string[];
  struct: string[];
}

/**
 * Which objects of an answer are maps: their keys are data (ids, names of the site's own things), not field
 * names, so a fixture must not copy them and a contract cannot list them. `samples` are all the captured
 * values of one place (the answers of one endpoint); a path is written `$.a.b`, `[]` for the items of an
 * array and `{}` for the values of a map. An object is a map when one of these holds:
 *
 * 1. a key holds a space or an `@`;
 * 2. a key looks like an id (digits, a UUID, hex, a mixed token) and the values are of one kind;
 * 3. it has two or more keys and every value is a non-empty object of one and the same shape;
 * 4. the captures disagree about the keys (fewer than half are in every capture) and the values are of one kind;
 * 5. every key is also a string value somewhere in the same answers (a list of names next to a count per name).
 */
export function findMaps(samples: unknown[], overrides?: MapOverrides, root = "$"): Set<string> {
  const maps = new Set<string>();
  const forcedMap = new Set(overrides?.map ?? []);
  const forcedStruct = new Set(overrides?.struct ?? []);
  const strings = new Set<string>();
  const collect = (v: unknown, depth: number): void => {
    if (strings.size > 50000 || depth > 40) return;
    if (typeof v === "string") {
      if (v.length <= 200) strings.add(v);
    } else if (Array.isArray(v)) for (const x of v) collect(x, depth + 1);
    else if (plainObject(v)) for (const x of Object.values(v)) collect(x, depth + 1);
  };
  for (const sample of samples) collect(sample, 0);

  const oneKind = (values: unknown[]): boolean => new Set(values.filter((v) => v !== null && v !== undefined).map(kindOf)).size <= 1;
  const isMap = (path: string, objs: Record<string, unknown>[]): boolean => {
    if (forcedStruct.has(path)) return false;
    if (forcedMap.has(path)) return true;
    const filled = objs.filter((o) => Object.keys(o).length > 0);
    if (filled.length === 0) return false;
    const union = [...new Set(filled.flatMap((o) => Object.keys(o)))];
    const values = filled.flatMap((o) => Object.values(o));
    if (union.some((k) => /[\s@]/.test(k))) return true;
    const idLike = union.filter((k) => core.segKind(k) !== null);
    if (idLike.length > 0 && (idLike.length === union.length || oneKind(values))) return true;
    for (const o of filled) {
      const vs = Object.values(o);
      if (vs.length < 2 || !vs.every((x) => plainObject(x) && Object.keys(x).length > 0)) continue;
      const first = JSON.stringify(core.shape(vs[0]));
      if (vs.every((x) => JSON.stringify(core.shape(x)) === first)) return true;
    }
    if (!oneKind(values)) return false;
    if (filled.length >= 2) {
      const common = union.filter((k) => filled.every((o) => k in o));
      if (common.length * 2 < union.length) return true;
    }
    return union.length >= 2 && union.every((k) => strings.has(k));
  };
  const visit = (path: string, values: unknown[], depth: number): void => {
    if (depth > 40) return;
    const objs = values.filter(plainObject);
    if (objs.length) {
      if (isMap(path, objs)) {
        maps.add(path);
        visit(`${path}{}`, objs.flatMap((o) => Object.values(o)).slice(0, 2000), depth + 1);
      } else {
        for (const k of new Set(objs.flatMap((o) => Object.keys(o)))) visit(`${path}.${k}`, objs.filter((o) => k in o).map((o) => o[k]), depth + 1);
      }
    }
    const items = values.filter(Array.isArray).flatMap((arr) => arr.slice(0, 1000));
    if (items.length) visit(`${path}[]`, items.slice(0, 5000), depth + 1);
  };
  visit(root, samples, 0);
  return maps;
}

/** The kit shape of a captured value. A map is `{"*": S}`, S merged over its values: its keys are content. */
export function kitShapeOf(v: unknown, maps: Set<string>, path = "$"): KitShape {
  if (v === null || v === undefined) return "null";
  if (Array.isArray(v)) return v.length === 0 ? [] : [v.slice(0, 1000).map((x) => kitShapeOf(x, maps, `${path}[]`)).reduce((a, b) => core.mergeShape(a as Shape, b as Shape) as KitShape)];
  if (typeof v === "object") {
    const o = v as Record<string, unknown>;
    if (maps.has(path)) {
      const values = Object.values(o).slice(0, 1000);
      return { "*": values.length ? values.map((x) => kitShapeOf(x, maps, `${path}{}`)).reduce((a, b) => core.mergeShape(a as Shape, b as Shape) as KitShape) : "null" };
    }
    return Object.fromEntries(Object.keys(o).filter((k) => !k.endsWith("?")).map((k) => [k, kitShapeOf(o[k], maps, `${path}.${k}`)]));
  }
  return typeof v === "number" ? "number" : typeof v === "boolean" ? "boolean" : "string";
}

/** A path segment that may stand in a fixture as it is: an API word, a version, a file of the API. Anything else is content. */
export const plainSegment = (seg: string): boolean => /^[A-Za-z][A-Za-z_-]*(\d{1,2})?(\.(json|xml|js|php|html|txt|csv|do|aspx?))?$/.test(seg) || /^\d{1,3}$/.test(seg) || seg.startsWith("{");

/** Two ids of one object may well be the same thing named twice. */
const ID_KEY = /(?:^|_)(?:id|nr|uid)$|I[dD]$/;

const pad = (n: number, width: number, fill: string): string => String(n).padStart(width, fill).slice(-width);

/**
 * Invents a value of the same kind and format for every captured value, so a
 * fixture has the structure of the real answer and none of its content. The
 * same original always maps to the same invention inside one fixture, which
 * keeps references (an id that appears twice) consistent. Two things are not
 * invented freely: a type tag is kept, and two numbers of one object that are
 * equal by chance (7 likes, 7 replies) become different ones, so that a test
 * can tell the fields apart.
 */
export class Synthesizer {
  private made = new Map<string, unknown>();
  private k = 0;

  private once<T>(key: string, make: (k: number) => T): T {
    if (!this.made.has(key)) this.made.set(key, make(++this.k));
    return this.made.get(key) as T;
  }

  string(s: string): string {
    if (s === "") return "";
    return this.once(`s:${s}`, (k) => {
      const iso = /^\d{4}-\d\d-\d\d([T ])\d\d:\d\d(:\d\d)?(\.\d+)?(Z|[+-]\d\d:?\d\d)?$/.exec(s);
      if (iso) return `2001-02-03${iso[1]}04:05${iso[2] ? ":06" : ""}${iso[3] ? `.${"0".repeat(iso[3].length - 1)}` : ""}${iso[4] ? (iso[4] === "Z" ? "Z" : iso[4].includes(":") ? "+00:00" : "+0000") : ""}`;
      if (/^\d{4}-\d\d-\d\d$/.test(s)) return "2001-02-03";
      if (/^https?:\/\//i.test(s)) return `https://example.test/synthesized/${k}`;
      if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s)) return `user${k}@example.test`;
      if (/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(s)) return `00000000-0000-4000-8000-${pad(k, 12, "0")}`;
      if (/^\d+$/.test(s)) return s.length === 1 ? String(k % 10) : `1${pad(k, s.length - 1, "0")}`;
      if (s.length >= 8 && /^[0-9a-f]+$/i.test(s)) return pad(k, s.length, "a");
      if (/^\/[^\s]*$/.test(s)) return `/synthesized/${k}`;
      if (/<[a-z!/][^>]*>/i.test(s)) return `<p>synthesized text ${k}</p>`;
      return `text ${k}`;
    });
  }

  /** `field`: the second field of an object with this very number gets one of its own. */
  number(x: number, field = ""): number {
    if (x === 0) return 0;
    return this.once(`n:${x}:${field}`, (k) => {
      if (!Number.isInteger(x)) return k + 0.5;
      if (x >= 1e12 && x < 2e12) return 981173106000 + k;
      if (x >= 1e9 && x < 2e9) return 981173106 + k;
      return x < 0 ? -k : k;
    });
  }

  /** An invented key for one entry of a map, in the format of the real one. */
  key(k: string): string {
    return this.once(`k:${k}`, (n) => {
      if (/^\d+$/.test(k)) return k.length === 1 ? String(n % 10) : `1${pad(n, k.length - 1, "0")}`;
      if (/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(k)) return `00000000-0000-4000-8000-${pad(n, 12, "0")}`;
      return `key-${n}`;
    });
  }

  value(v: unknown, maps: Set<string>, path = "$"): unknown {
    if (typeof v === "string") return this.string(v);
    if (typeof v === "number") return this.number(v);
    if (Array.isArray(v)) return v.slice(0, 3).map((x) => this.value(x, maps, `${path}[]`));
    if (v && typeof v === "object") {
      const o = v as Record<string, unknown>;
      const keys = Object.keys(o);
      const out: Record<string, unknown> = {};
      if (maps.has(path)) for (const k of keys.slice(0, 3)) out[this.key(k)] = this.value(o[k], maps, `${path}{}`);
      else {
        const seen = new Set<number>();
        for (const k of keys) {
          if (k.endsWith("?")) continue;
          const own = o[k];
          if (isTag(k, own)) out[k] = own;
          else if (isEntryId(k, own)) out[k] = own.replace(/\d+$/, (digits) => this.string(digits));
          else if (typeof own === "number" && own !== 0 && seen.has(own) && !ID_KEY.test(k)) out[k] = this.number(own, k);
          else out[k] = this.value(own, maps, `${path}.${k}`);
          if (typeof own === "number") seen.add(own);
        }
      }
      return out;
    }
    return v;
  }

  /** For a body that was cut at the cap: its shape is all that is known. */
  fromShape(shape: Shape): unknown {
    if (typeof shape === "string") {
      const kind = shape.split("|").find((x) => x !== "null") ?? "null";
      if (kind === "string") return this.string(`shape ${++this.k}`);
      if (kind === "number") return ++this.k;
      if (kind === "boolean") return false;
      if (kind === "array") return [];
      if (kind === "object") return {};
      return null;
    }
    if (Array.isArray(shape)) return shape.length ? [this.fromShape(shape[0] as Shape)] : [];
    if ("*" in shape) return { [`key-${++this.k}`]: this.fromShape(shape["*"] as Shape) };
    return Object.fromEntries(Object.entries(shape).map(([k, v]) => [k.endsWith("?") ? k.slice(0, -1) : k, this.fromShape(v)]));
  }
}

const SAFE_RESPONSE_HEADERS = ["content-type", "accept-ranges", "cache-control", "retry-after"];

export interface FixtureInput {
  rec: IndexRecord;
  body: BodyFile | null;
  endpoint: Endpoint;
  /** Bodies of the endpoint's other calls, for the merged response shape. */
  siblings: { rec: IndexRecord; body: BodyFile | null }[];
  links: Link[];
  site: string;
  /** Paths the caller declares a map or not a map: `$.a.b` in the response, `req$.a.b` in the request body. */
  overrides?: MapOverrides;
  /** One fixture for every captured form of the request: names that some calls lack are optional. */
  union?: boolean;
}

/**
 * A readable name plus a hash of the request's form (method, origin, path template, discriminator, query
 * names, body shape, status). Two captures of the same form get the same id; a different form of the same
 * endpoint (another filter, an error answer) gets its own file. The name is built from the scrubbed path only.
 */
export function fixtureId(fixture: Fixture): string {
  const r = fixture.request;
  const d = r.discriminator;
  const disc = d && d.value.length <= 60 && /^[A-Za-z0-9_.:-]+$/.test(d.value) ? d.value : d ? "op" : "";
  const path = r.path.replace(/\{[^}]*\}/g, "id");
  const status = fixture.response.status;
  const slug = `${r.method}-${path}${disc ? `-${disc}` : ""}`
    .toLowerCase()
    .replace(/[^a-z0-9._]+/g, "-")
    .replace(/^[-.]+|[-.]+$/g, "");
  // `refused` is in the form only when it is set, so that every other id stays as it was.
  const refused = fixture.response.refused === true;
  const form = JSON.stringify([r.method, r.origin, r.path, d, Object.keys(r.query).sort(), r.body.kind, r.body.shape, status, ...(refused ? ["refused"] : [])]);
  return `${(slug || "request").slice(0, 70)}${refused ? "-refused" : ""}${status >= 200 && status < 300 ? "" : `-${status}`}-${core.checksum(form).slice(0, 6)}`;
}

export function buildFixture(input: FixtureInput): Fixture {
  const { rec, body, endpoint, links } = input;
  const notes: string[] = [];
  const url = new URL(rec.url);

  // The path: the endpoint's template, plus every segment an earlier response supplied.
  const template = endpoint.template.split("/");
  let scrubbed = 0;
  const segments = rec.path.split("/").map((seg, i) => {
    const t = template[i];
    if (t !== undefined && t.startsWith("{")) return t;
    const link = links.find((l) => l.n === rec.n && l.slot === `path[${i}]`);
    if (link) return `{${(link.at.split(/[.\]]/).pop() ?? "id").replace(/[^A-Za-z0-9_]/g, "") || "id"}}`;
    let plain = seg;
    try {
      plain = decodeURIComponent(seg);
    } catch {
      // Keep the raw segment.
    }
    // A tRPC procedure name, or a persisted operation's name in the path, is the operation itself.
    if (seg !== "" && !plainSegment(plain) && endpoint.disc !== `trpc:${plain}` && endpoint.disc !== `gql:persisted ${plain}`) {
      scrubbed++;
      return "{text}";
    }
    return seg;
  });

  const query: Fixture["request"]["query"] = {};
  for (const [k] of url.searchParams) query[k] = k in query ? ["string"] : "string";
  // The calls whose form counts: with `union` every captured call of the endpoint, else this one alone.
  const calls = input.union ? input.siblings : [{ rec, body }];
  if (calls.length > 1) {
    const lists = calls.map((o) => [...new URL(o.rec.url).searchParams.keys()]);
    for (const k of new Set(lists.flat())) {
      const kind = lists.some((list) => list.filter((x) => x === k).length > 1) ? (["string"] as ["string"]) : "string";
      delete query[k];
      query[lists.every((list) => list.includes(k)) ? k : `${k}?`] = kind;
    }
  }

  const reqBody = body?.request.body;
  const kind = reqBody?.kind === "stream" ? "binary" : reqBody?.kind === "html" ? "text" : (reqBody?.kind ?? "none");
  let reqShape: KitShape | null = null;
  const reqSamples = [body, ...input.siblings.filter((o) => o.rec.n !== rec.n).map((o) => o.body)].map((b) => b?.request.body).filter((b) => b?.kind === "json" && b.value !== undefined).map((b) => b?.value);
  const reqMaps = findMaps(reqSamples, input.overrides, "req$");
  const shapeOfRequest = (b: typeof reqBody): KitShape | null => {
    if (b?.kind === "json") return b.value !== undefined ? kitShapeOf(b.value, reqMaps, "req$") : toKitShape(b.shape ?? {});
    if (b?.kind === "form") return Object.fromEntries((b.fields ?? []).map(([k]) => [k, "string"]));
    if (b?.kind === "multipart") return Object.fromEntries((b.parts ?? []).map((p) => [p.name, p.file ? "file" : "string"]));
    return null;
  };
  reqShape = calls
    .filter((o) => o.body?.request.body.kind === reqBody?.kind)
    .map((o) => shapeOfRequest(o.body?.request.body))
    .reduce((a, b) => (a === null || b === null ? (a ?? b) : (core.mergeShape(a as Shape, b as Shape) as KitShape)), null);
  if (calls.length > 1) notes.push(`the request is the union of ${calls.length} captured calls: a name with "?" is not in every one`);

  const effect = recordRw(rec);
  const fixture: Fixture = {
    fixture_version: 1,
    id: "",
    ...(rec.feature || rec.action ? { feature: rec.feature ?? (rec.action as string) } : {}),
    captured_at: rec.t,
    request: {
      method: rec.method,
      origin: url.origin,
      path: segments.join("/") || "/",
      query,
      discriminator: rec.discAt ?? null,
      headers: Object.keys(rec.headers).sort(),
      body: { kind, shape: reqShape },
      effect: effect.rw === "mixed" ? "unknown" : effect.rw,
    },
    response: { status: rec.status ?? 0, headers: {}, body_kind: "none", shape: null },
    x_recon: { values: "synthesized", source: `${input.site} request ${rec.n}`, endpoint: `${rec.method} ${url.host}${segments.join("/") || "/"}${endpoint.disc ? ` ${endpoint.disc}` : ""}`, effect_basis: effect.basis },
  };
  if (rec.disc && !rec.discAt) notes.push(`the operation (${rec.disc}) cannot be written as one discriminator; requests of this URL are told apart by path only`);

  const res = body?.response ?? null;
  const synth = new Synthesizer();
  if (res) {
    for (const name of SAFE_RESPONSE_HEADERS) {
      const v = name === "content-type" ? (res.ctype ?? res.headers?.[name]) : res.headers?.[name];
      if (v) fixture.response.headers[name] = v;
    }
    const disposition = res.headers?.["content-disposition"];
    if (disposition) fixture.response.headers["content-disposition"] = disposition.replace(/filename\*?=("[^"]*"|[^;]*)/gi, (_m, name: string) => `filename="file${/\.[A-Za-z0-9]{1,6}(?="?$)/.exec(name)?.[0] ?? ""}"`);
    if (res.kind === "json") {
      const sameClass = (r: IndexRecord): boolean => Math.floor((r.status ?? 0) / 100) === Math.floor((rec.status ?? 0) / 100);
      const reason = refusal(rec.status, res);
      if (reason !== undefined) {
        fixture.response.refused = true;
        notes.push(`the site refused this request with status ${rec.status}: the fixture shows its error, not its answer`);
      }
      const others = input.siblings.map((o) => ({ rec: o.rec, res: o.body?.response })).filter((o) => o.rec.n !== rec.n && sameClass(o.rec) && o.res?.kind === "json" && (refusal(o.rec.status, o.res) === undefined) === (reason === undefined));
      // Every captured answer of the endpoint is a sample: keys that differ between them are data.
      const maps = findMaps([res.value, ...others.map((o) => o.res?.value)].filter((v) => v !== undefined), input.overrides);
      const shapeOfAnswer = (r: { value?: unknown; shape?: Shape }): Shape => (r.value !== undefined ? (kitShapeOf(r.value, maps) as Shape) : (toKitShape(r.shape ?? {}) as Shape));
      let shape: Shape = shapeOfAnswer(res);
      for (const other of others) shape = core.mergeShape(shape, shapeOfAnswer(other.res as { value?: unknown; shape?: Shape }));
      if (others.length) notes.push(`response.shape is merged from ${others.length + 1} captured answers of this endpoint`);
      fixture.response.body_kind = "json";
      fixture.response.shape = toKitShape(shape);
      if (res.value !== undefined) fixture.response.body = synth.value(res.value, maps);
      else {
        fixture.response.body = synth.fromShape(res.shape ?? {});
        notes.push("the captured body was cut at the capture cap: response.body is invented from the shape alone");
      }
      if (maps.size) notes.push(`maps (keys are data: invented in the body, {"*": S} in the shape): ${[...maps].slice(0, 12).join(", ")}${maps.size > 12 ? `, and ${maps.size - 12} more` : ""}`);
    } else if (res.kind === "text" || res.kind === "html") {
      fixture.response.body_kind = "text";
      fixture.response.body = `synthesized ${res.kind} (the captured body had ${res.size ?? 0} characters)`;
    } else if (res.kind === "binary") {
      fixture.response.body_kind = "base64";
      fixture.response.body = Buffer.from("recon: the bytes of a binary response are not captured").toString("base64");
      notes.push("binary response: the capture holds its size and type only, the body here is a placeholder");
    }
  }
  if (reqMaps.size) notes.push(`request maps (keys are data, {"*": S} in the shape): ${[...reqMaps].slice(0, 12).join(", ")}`);
  if (scrubbed) notes.push(`${scrubbed} path segment${scrubbed === 1 ? "" : "s"} that could be content (not a plain word) written as {text}`);
  if (notes.length) fixture.x_recon.notes = notes;
  fixture.id = fixtureId(fixture);

  const problem = checkFixture(fixture);
  if (problem) throw new Error(`the fixture for request ${rec.n} is not valid: ${problem}`);
  return fixture;
}
