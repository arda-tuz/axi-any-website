import { createHash } from "node:crypto";
import { appendFileSync, mkdirSync } from "node:fs";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { dirname } from "node:path";
import { conforms, shapeOf, type Shape } from "../contract.ts";
import { loadFixtures, matchFixture, type Fixture, type IncomingRequest } from "../fixtures.ts";
import { isDict } from "../json.ts";
import { locatorText, readSpot } from "../page-data.ts";

/**
 * A fake of the site, made of its recon fixtures: every request is matched to a fixture by the
 * identity rule of docs/fixture-format.md and answered with that fixture's synthesized body.
 * What fixtures cannot give, behaviour over time, a test adds as a handler (a rename that the
 * next read shows). A handler's JSON answer is checked against the fixture's contract shape, so
 * the fake cannot quietly drift away from what the real site was seen sending.
 *
 * It listens on one loopback port per origin that appears in the fixtures.
 */
export interface FakeRequest extends IncomingRequest {
  /** Id of the fixture that matched, or undefined. */
  fixture: string | undefined;
  /** `binary`: the bytes of a file; `body` is then `{ bytes: <how many> }`, and `raw` has them. */
  bodyKind: "none" | "json" | "form" | "multipart" | "text" | "binary";
  raw: Buffer;
  /** Cookies of the request, parsed. */
  cookies: Record<string, string>;
  at: number;
}

export interface FakeResponse {
  status?: number;
  headers?: Record<string, string>;
  /** A JSON value, a string, or bytes. Absent: the fixture's own body. */
  body?: unknown;
  /** Skip the shape check of this answer (it deviates from the fixture on purpose). */
  unchecked?: boolean;
}

export type Handler = (request: FakeRequest, fixture: Fixture) => FakeResponse | undefined | Promise<FakeResponse | undefined>;

export interface FakeOptions {
  /** One fixtures folder, or several (the site's own and each feature group's); ids are unique across them. */
  fixturesDir: string | string[];
  /** Origins to serve even when no fixture names them (the site's main origin, usually). */
  origins?: string[];
  /**
   * The fixtures folder of the feature group whose tests run, when `fixturesDir` has several groups.
   * Its fixtures, then the first folder's (the site's own), answer before any other group's.
   */
  ownFixturesDir?: string;
  /** Append one line per received request (names and shapes, no values): the input of `verify-params`. */
  logFile?: string;
}

export interface Fake {
  /** Loopback URL of each served origin, keyed by the real origin. */
  urls: Record<string, string>;
  fixtures: Fixture[];
  /** Every request received, in order. */
  requests: FakeRequest[];
  /** Requests no fixture matched. A test suite should end with none. */
  unmatched: FakeRequest[];
  /** Handler answers that did not conform to their fixture's shape. A test suite should end with none. */
  problems: string[];
  /** Requests that matched one fixture. */
  sent: (fixtureId: string) => FakeRequest[];
  /**
   * Give one or more fixtures behaviour. A fixture may have several handlers (the site's harness and a
   * group's `fake.ts` on a shared fixture, then a test): the one added last is asked first, and one
   * that returns undefined passes the request on to the one before it. When all pass, the fixture's
   * own answer is sent. So a handler answers for the ids it knows and returns undefined for the rest.
   */
  handle: (fixtureIds: string | string[], handler: Handler) => void;
  /** Answer the next `times` requests of a fixture (default: all, until `restore`) with this instead; not shape-checked. */
  override: (fixtureId: string, response: FakeResponse, times?: number) => void;
  /**
   * Let a fixture of an error answer (a status outside 2xx) answer the next `times` requests that
   * fit it (default 1). Without this such a fixture answers nothing: it is a case, not the endpoint.
   * With `Infinity` it is the test file's standing choice, which `restore()` keeps.
   */
  select: (fixtureId: string, times?: number) => void;
  /**
   * Change the answer of a fixture just before it is sent, whoever built it (the fixture's own
   * body or a handler): how a test plants a change of the site, such as a renamed field. `change`
   * gets a copy of the body (a JSON value, or the text of a page) and returns what is sent
   * instead; the result is not shape-checked. For the next `times` requests (default: until `restore`).
   */
  drift: (fixtureId: string, change: (body: any) => unknown, times?: number) => void;
  /** Cut the connection after `bytes` of the body, for the next `times` requests of a fixture. */
  cut: (fixtureId: string, bytes: number, times?: number) => void;
  /** Answer requests that fail `check` with `response` (default 401), except for the listed fixtures. */
  requireSession: (check: (request: FakeRequest) => boolean, options?: { except?: string[]; response?: FakeResponse }) => void;
  /** Fixtures that are answered without a session, whatever the session rule says (public files); a group's fake adds its own. */
  allowAnonymous: (fixtureIds: string[]) => void;
  /** Drop every override, cut, drift and counted `select`; keep handlers, the session rule and a `select(id, Infinity)`. */
  restore: () => void;
  /** Forget the recorded requests. */
  clear: () => void;
  close: () => Promise<void>;
}

function readBody(req: IncomingMessage): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    req.on("data", (chunk: Buffer) => chunks.push(chunk));
    req.on("end", () => resolve(Buffer.concat(chunks)));
    req.on("error", reject);
  });
}

async function parseBody(raw: Buffer, contentType: string): Promise<{ kind: FakeRequest["bodyKind"]; body: unknown }> {
  if (raw.length === 0) return { kind: "none", body: undefined };
  if (contentType.includes("json")) {
    try {
      return { kind: "json", body: JSON.parse(raw.toString("utf8")) };
    } catch {
      return { kind: "text", body: raw.toString("utf8") };
    }
  }
  if (contentType.includes("x-www-form-urlencoded")) return { kind: "form", body: Object.fromEntries(new URLSearchParams(raw.toString("utf8"))) };
  if (contentType.includes("multipart/form-data")) {
    const form = await new Response(raw as Uint8Array<ArrayBuffer>, { headers: { "content-type": contentType } }).formData();
    const fields: Record<string, unknown> = {};
    for (const [name, value] of form) {
      fields[name] = typeof value === "string" ? value : { filename: value.name, type: value.type, bytes: value.size, sha256: createHash("sha256").update(Buffer.from(await value.arrayBuffer())).digest("hex") };
    }
    return { kind: "multipart", body: fields };
  }
  if (contentType && !/^text\/|xml|javascript|graphql/.test(contentType)) return { kind: "binary", body: { bytes: raw.length } };
  return { kind: "text", body: raw.toString("utf8") };
}

/** The shape of a request body as `verify-params` compares it: a multipart file part is "file". */
function bodyShape(kind: FakeRequest["bodyKind"], body: unknown): Shape | null {
  if (kind === "none" || kind === "text" || kind === "binary") return null;
  if (kind === "multipart" && isDict(body)) return Object.fromEntries(Object.entries(body).map(([name, value]) => [name, typeof value === "string" ? "string" : "file"]));
  return shapeOf(body);
}

export async function startFake(options: FakeOptions): Promise<Fake> {
  const fixtures = loadFixtures(options.fixturesDir);
  const handlers = new Map<string, Handler[]>();
  const siteDir = Array.isArray(options.fixturesDir) ? options.fixturesDir[0] : options.fixturesDir;
  const home = options.ownFixturesDir === undefined ? undefined : (fixture: Fixture): "own" | "site" | "other" => (fixture.dir === options.ownFixturesDir ? "own" : fixture.dir === siteDir ? "site" : "other");
  const overrides = new Map<string, { response: FakeResponse; left: number }>();
  const selections = new Map<string, number>();
  const cuts = new Map<string, { bytes: number; left: number }>();
  const drifts = new Map<string, { change: (body: any) => unknown; left: number }>();
  let session: { check: (request: FakeRequest) => boolean; except: Set<string>; response: FakeResponse } | undefined;
  const anonymous = new Set<string>();
  const requests: FakeRequest[] = [];
  const unmatched: FakeRequest[] = [];
  const problems: string[] = [];
  const servers: Server[] = [];
  const urls: Record<string, string> = {};

  const log = (request: FakeRequest, fixture: Fixture | undefined): void => {
    if (!options.logFile) return;
    const query: Record<string, Shape> = {};
    for (const [key, value] of Object.entries(request.query)) query[key] = Array.isArray(value) ? ["string"] : "string";
    const line = {
      fixture: fixture?.id ?? null,
      method: request.method,
      origin: request.origin,
      path: request.path,
      query,
      headers: Object.keys(request.headers).sort(),
      body_kind: request.bodyKind,
      body: bodyShape(request.bodyKind, request.body),
    };
    mkdirSync(dirname(options.logFile), { recursive: true });
    appendFileSync(options.logFile, `${JSON.stringify(line)}\n`);
  };

  const write = (req: IncomingMessage, res: ServerResponse, fixture: Fixture | undefined, answer: FakeResponse, cutAt: number | undefined): void => {
    const headers: Record<string, string> = { ...(fixture?.response.headers ?? {}), ...Object.fromEntries(Object.entries(answer.headers ?? {}).map(([k, v]) => [k.toLowerCase(), v])) };
    let payload: Buffer;
    const body = answer.body;
    if (body === undefined) payload = Buffer.alloc(0);
    else if (Buffer.isBuffer(body)) payload = body;
    else if (typeof body === "string") payload = Buffer.from(body, "utf8");
    else {
      payload = Buffer.from(JSON.stringify(body), "utf8");
      headers["content-type"] ??= "application/json";
    }
    let status = answer.status ?? 200;
    // Range requests, so that resuming a download can be tested against a fixture.
    const etag = headers.etag;
    const range = /^bytes=(\d+)-$/.exec(String(req.headers.range ?? ""));
    const ifRange = req.headers["if-range"];
    let offset = 0;
    if (status === 200 && range && headers["accept-ranges"] === "bytes" && (!ifRange || ifRange === etag)) {
      offset = Number(range[1]);
      if (offset >= payload.length) {
        res.writeHead(416, { "content-range": `bytes */${payload.length}` });
        res.end();
        return;
      }
      status = 206;
      headers["content-range"] = `bytes ${offset}-${payload.length - 1}/${payload.length}`;
    }
    const slice = payload.subarray(offset);
    headers["content-length"] = String(slice.length);
    res.writeHead(status, headers);
    if (cutAt !== undefined && cutAt < slice.length) {
      res.write(slice.subarray(0, cutAt), () => res.destroy());
      return;
    }
    res.end(slice);
  };

  const fixtureAnswer = (fixture: Fixture): FakeResponse => {
    const r = fixture.response;
    const body = r.bodyKind === "base64" ? Buffer.from(String(r.body), "base64") : r.bodyKind === "none" ? undefined : r.body;
    return { status: r.status, body };
  };

  const serve = (origin: string) => async (req: IncomingMessage, res: ServerResponse): Promise<void> => {
    const url = new URL(req.url ?? "/", "http://fake.local");
    const raw = await readBody(req);
    const headers: Record<string, string> = {};
    for (const [name, value] of Object.entries(req.headers)) if (typeof value === "string") headers[name] = value;
    const query: Record<string, string | string[]> = {};
    for (const key of new Set(url.searchParams.keys())) {
      const all = url.searchParams.getAll(key);
      query[key] = all.length === 1 ? (all[0] as string) : all;
    }
    const parsed = await parseBody(raw, headers["content-type"] ?? "");
    const cookies = Object.fromEntries(
      (headers.cookie ?? "")
        .split(";")
        .map((part) => part.trim().split("="))
        .filter((pair) => pair[0])
        .map(([name, ...rest]) => [name as string, rest.join("=")]),
    );
    const request: FakeRequest = { method: req.method ?? "GET", origin, path: url.pathname, query, headers, body: parsed.body, bodyKind: parsed.kind, raw, cookies, fixture: undefined, at: Date.now() };
    const fixture = matchFixture(fixtures, request, new Set([...selections].filter(([, left]) => left > 0).map(([id]) => id)), home);
    if (fixture && selections.has(fixture.id)) selections.set(fixture.id, (selections.get(fixture.id) as number) - 1);
    request.fixture = fixture?.id;
    requests.push(request);
    log(request, fixture);
    if (!fixture) {
      unmatched.push(request);
      return write(req, res, undefined, { status: 501, body: { fake: "no fixture matches this request", method: request.method, path: request.path } }, undefined);
    }
    if (session && !session.except.has(fixture.id) && !anonymous.has(fixture.id) && !session.check(request)) return write(req, res, undefined, session.response, undefined);
    const cut = cuts.get(fixture.id);
    let cutAt: number | undefined;
    if (cut && cut.left > 0) {
      cut.left--;
      cutAt = cut.bytes;
    }
    const override = overrides.get(fixture.id);
    if (override && override.left > 0) {
      override.left--;
      return write(req, res, fixture, override.response, cutAt);
    }
    let own: FakeResponse | undefined;
    for (const handler of [...(handlers.get(fixture.id) ?? [])].reverse()) {
      own = await handler(request, fixture);
      if (own) break;
    }
    if (own && !own.unchecked && own.body !== undefined && !Buffer.isBuffer(own.body) && typeof own.body !== "string" && (own.status ?? 200) < 300 && fixture.response.shape !== null) {
      const violations = conforms(shapeOf(own.body), fixture.response.shape);
      if (violations.length) {
        const problem = `the handler of fixture ${fixture.id} answered outside the fixture's shape: ${violations.map((v) => `${v.path || "top"}: expected ${v.expected}, ${v.observed}`).join("; ")}`;
        problems.push(problem);
        return write(req, res, undefined, { status: 500, body: { fake: problem } }, undefined);
      }
    }
    // A handler that builds the document of a page fixture itself: every spot the fixture records is there and fits its shape.
    if (own && !own.unchecked && typeof own.body === "string" && (own.status ?? 200) < 300 && fixture.response.page) {
      for (const datum of fixture.response.page.data) {
        const value = readSpot(own.body, { ...datum.from, ...(datum.at ? { at: datum.at } : {}) });
        const violations = value === undefined ? undefined : conforms(shapeOf(value), datum.shape);
        if (value !== undefined && violations?.length === 0) continue;
        const problem = `the handler of fixture ${fixture.id} built a page ${value === undefined ? `without ${locatorText(datum.from)}${datum.at ? ` (at ${datum.at})` : ""}` : `whose ${locatorText(datum.from)} is outside the fixture's shape: ${(violations ?? []).map((v) => `${v.path || "top"}: expected ${v.expected}, ${v.observed}`).join("; ")}`}`;
        problems.push(problem);
        return write(req, res, undefined, { status: 500, body: { fake: problem } }, undefined);
      }
    }
    let answer = own ?? fixtureAnswer(fixture);
    const drift = drifts.get(fixture.id);
    if (drift && drift.left > 0 && (answer.status ?? 200) < 300 && answer.body !== undefined && !Buffer.isBuffer(answer.body)) {
      drift.left--;
      answer = { ...answer, body: drift.change(typeof answer.body === "string" ? answer.body : structuredClone(answer.body)) };
    }
    write(req, res, fixture, answer, cutAt);
  };

  const origins = [...new Set([...(options.origins ?? []).map((o) => new URL(o).origin), ...fixtures.map((f) => f.request.origin)])];
  for (const origin of origins) {
    const server = createServer((req, res) => {
      serve(origin)(req, res).catch((error: unknown) => {
        problems.push(`the fake server failed on ${req.method} ${req.url}: ${error instanceof Error ? error.message : String(error)}`);
        if (!res.headersSent) res.writeHead(500);
        res.end();
      });
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    urls[origin] = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    servers.push(server);
  }

  return {
    urls,
    fixtures,
    requests,
    unmatched,
    problems,
    sent: (id) => requests.filter((r) => r.fixture === id),
    handle: (ids, handler) => {
      for (const id of Array.isArray(ids) ? ids : [ids]) {
        if (!fixtures.some((f) => f.id === id)) throw new Error(`fake.handle: no fixture "${id}"`);
        handlers.set(id, [...(handlers.get(id) ?? []), handler]);
      }
    },
    override: (id, response, times = Number.POSITIVE_INFINITY) => {
      if (!fixtures.some((f) => f.id === id)) throw new Error(`fake.override: no fixture "${id}"`);
      overrides.set(id, { response, left: times });
    },
    select: (id, times = 1) => {
      if (!fixtures.some((f) => f.id === id)) throw new Error(`fake.select: no fixture "${id}"`);
      selections.set(id, times);
    },
    drift: (id, change, times = Number.POSITIVE_INFINITY) => {
      if (!fixtures.some((f) => f.id === id)) throw new Error(`fake.drift: no fixture "${id}"`);
      drifts.set(id, { change, left: times });
    },
    cut: (id, bytes, times = 1) => {
      if (!fixtures.some((f) => f.id === id)) throw new Error(`fake.cut: no fixture "${id}"`);
      cuts.set(id, { bytes, left: times });
    },
    requireSession: (check, rule = {}) => {
      session = { check, except: new Set(rule.except ?? []), response: rule.response ?? { status: 401, body: { message: "sign in" } } };
    },
    allowAnonymous: (ids) => {
      for (const id of ids) anonymous.add(id);
    },
    restore: () => {
      for (const [id, left] of selections) if (left !== Number.POSITIVE_INFINITY) selections.delete(id);
      overrides.clear();
      cuts.clear();
      drifts.clear();
    },
    clear: () => {
      requests.length = 0;
      unmatched.length = 0;
    },
    close: async () => {
      await Promise.all(
        servers.map(
          (server) =>
            new Promise<void>((resolve) => {
              server.closeAllConnections();
              server.close(() => resolve());
            }),
        ),
      );
    },
  };
}
