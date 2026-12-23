import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, beforeEach, test } from "node:test";
import { brotliCompressSync, deflateRawSync, gzipSync } from "node:zlib";
import { BOOKS, copyOf, dropCopy, edit, runIn, sessionOf, theProject, type Project } from "./support.ts";

/**
 * What goes over the wire, seen by a plain HTTP server and not by the fake: a request carries what was declared and what HTTP itself
 * needs, and nothing that says "a page sent this". And what comes back is understood as it always was: packed answers, redirects,
 * cookies, a site that is silent or breaks off.
 */
interface Seen {
  request: string;
  headers: Record<string, string>;
  body: Buffer;
  port: number | undefined;
}
let copy: Project;
let server: Server;
let origin: string;
let state: string;
let seen: Seen[] = [];
let answer: (request: IncomingMessage, response: ServerResponse) => void;
const ME = JSON.stringify({ id: "u-1", name: "Zeynep Çağ" });
const JSON_TYPE = { "content-type": "application/json" };
/** What HTTP needs, and the tool's own name. */
const OF_HTTP = ["accept", "accept-encoding", "connection", "host", "user-agent"];

const run = async (args: string[], env: Record<string, string> = {}) => runIn(copy, process.execPath, [join(copy.root, "dist", "bin", "bookshop-axi.js"), ...args, "--json"], { BOOKSHOP_AXI_HOME: state, BOOKSHOP_AXI_BASE_URL: origin, BOOKSHOP_AXI_TIMEOUT_MS: "8000", ...env });
const names = (): string[] => Object.keys(seen.at(-1)?.headers ?? {}).sort();

before(async () => {
  copy = copyOf(theProject());
  edit(join(copy.root, BOOKS, "api.ts"), (text) =>
    text.replace("rest, rpc } from", "rest, rpc, upload } from").replace('  "cover-upload":', '  "image-upload": upload("/upload/{name}"),\n  "me-again": rest("GET", "/api/me", { cache: 0 }),\n  "cover-upload":'),
  );
  edit(join(copy.root, BOOKS, "commands.ts"), (text) =>
    text
      .replace("const books: Group = {", 'const thrice: Command = { spec: { path: "books thrice", summary: "Three reads, one after the other", examples: ["bookshop-axi books thrice"] }, run: async () => { const names: string[] = []; for (let i = 0; i < 3; i++) names.push(str(dict(await api.call("me-again")).name)); return { names }; } };\n\nconst books: Group = {')
      .replace("rename, sample },", "rename, sample, thrice },"),
  );
  const built = await runIn(copy, "npm", ["run", "build"]);
  assert.equal(built.code, 0, built.stdout + built.stderr);
  server = createServer((request, response) => {
    const pieces: Buffer[] = [];
    request.on("data", (piece: Buffer) => pieces.push(piece));
    request.on("end", () => {
      seen.push({ request: `${request.method} ${request.url}`, headers: request.headers as Record<string, string>, body: Buffer.concat(pieces), port: request.socket.remotePort });
      answer(request, response);
    });
  });
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

beforeEach(async () => {
  if (state) rmSync(state, { recursive: true, force: true });
  state = mkdtempSync(join(tmpdir(), "site-kit-e2e-sender-"));
  const { sid, csrf } = await sessionOf(copy.root);
  writeFileSync(join(state, "session.json"), JSON.stringify({ origin, via: "import", cookies: { sid, csrf }, tokens: {}, savedAt: new Date().toISOString() }));
  seen = [];
  answer = (_, response) => response.writeHead(200, JSON_TYPE).end(ME);
});

after(async () => {
  server.closeAllConnections();
  await new Promise((done) => server.close(done));
  rmSync(state, { recursive: true, force: true });
  dropCopy(copy);
});

test("a read, a JSON body, a form, a multipart and an upload carry what was declared and what HTTP needs, and nothing else", async () => {
  const file = join(state, "a.png");
  writeFileSync(file, Buffer.alloc(300, 200));
  const wrote = [...OF_HTTP, "content-length", "content-type", "cookie", "x-csrf-token"].sort();
  const cases: Array<[string[], string, string[]]> = [
    [["api", "me"], "GET /api/me", [...OF_HTTP, "cookie"].sort()],
    [["api", "book-rename", "--path", "id=b-1", "-p", "title=Çağ"], "PATCH /api/books/b-1", wrote],
    [["api", "newsletter-set", "-p", "subscribed=true"], "POST /account/newsletter", wrote],
    [["api", "cover-upload", "--path", "id=b-1", "-p", "caption=Çağ", "--file", `cover=${file}`], "POST /api/books/b-1/cover", wrote],
    [["api", "image-upload", "--path", "name=a", "--file", `file=${file};image/png`, "--header", "offset=0"], "POST /upload/a", [...wrote, "offset"].sort()],
  ];
  for (const [args, request, headers] of cases) {
    const result = await run(args);
    assert.equal(result.code, 0, result.stdout);
    assert.equal(seen.at(-1)?.request, request);
    assert.deepEqual(names(), headers, request);
  }
  assert.equal(seen.length, cases.length);
  assert.doesNotMatch(JSON.stringify(seen.map(({ headers }) => headers)), /sec-|accept-language/);

  // The bodies are whole, and their length and kind are said rightly.
  const [, json, form, multipart, bytes] = seen as [Seen, Seen, Seen, Seen, Seen];
  for (const one of [json, form, multipart, bytes]) assert.equal(Number(one.headers["content-length"]), one.body.length);
  assert.deepEqual(JSON.parse(json.body.toString()), { title: "Çağ" });
  assert.equal(form.body.toString(), "subscribed=true");
  const parts = await new Response(new Uint8Array(multipart.body), { headers: { "content-type": multipart.headers["content-type"] as string } }).formData();
  assert.equal(parts.get("caption"), "Çağ");
  assert.equal((parts.get("cover") as File).size, 300);
  assert.ok(bytes.body.equals(Buffer.alloc(300, 200)));
  assert.equal(bytes.headers["content-type"], "image/png");
});

test("an answer packed with gzip, br, deflate or two of them is read as the site wrote it", async () => {
  const packed: Record<string, Buffer> = { gzip: gzipSync(ME), br: brotliCompressSync(ME), deflate: deflateRawSync(ME), "gzip, br": brotliCompressSync(gzipSync(ME)) };
  for (const [encoding, body] of Object.entries(packed)) {
    answer = (_, response) => response.writeHead(200, { ...JSON_TYPE, "content-encoding": encoding }).end(body);
    assert.equal((await run(["api", "me"])).json().answer.name, "Zeynep Çağ", encoding);
  }
  assert.equal(seen[0]?.headers["accept-encoding"], "gzip, deflate");
});

test("a page that moved inside the site is followed, a data request is not; a cookie the site sets is kept for the next run", async () => {
  answer = (request, response) =>
    request.url === "/" ? response.writeHead(302, { location: "/welcome" }).end("moved") : request.url === "/welcome" ? response.end("<html>welcome</html>") : response.writeHead(302, { location: "/elsewhere" }).end();
  assert.match((await run(["api", "page-home"])).json().answer, /welcome/);
  assert.deepEqual(seen.map(({ request }) => request), ["GET /", "GET /welcome"]);
  assert.match((await run(["api", "me"])).json().error, /answered with a redirect \(HTTP 302\)/);
  assert.equal(seen.length, 3);

  answer = (_, response) => response.writeHead(200, [["content-type", "application/json"], ["set-cookie", "sid=renewed; Expires=Wed, 01 Jan 2031 00:00:00 GMT; Path=/"], ["set-cookie", "extra=1; Path=/"]]).end(ME);
  await run(["api", "me"]);
  await run(["api", "me"]);
  assert.match(seen.at(-1)?.headers.cookie ?? "", /sid=renewed/);
  assert.match(seen.at(-1)?.headers.cookie ?? "", /extra=1/);
});

test("reads of one run share a connection; an answer the tool holds is asked for conditionally, without words about caches that nobody declared", async () => {
  answer = (request, response) => (request.headers["if-none-match"] === '"v1"' ? response.writeHead(304, { etag: '"v1"' }).end() : response.writeHead(200, { ...JSON_TYPE, etag: '"v1"' }).end(ME));
  const started = Date.now();
  assert.deepEqual((await run(["books", "thrice"])).json().names, ["Zeynep Çağ", "Zeynep Çağ", "Zeynep Çağ"]);
  assert.ok(Date.now() - started < 4500, "a kept connection must not hold the command");
  assert.deepEqual(seen.map(({ headers }) => headers["if-none-match"]), [undefined, '"v1"', '"v1"']);
  assert.deepEqual(names(), [...OF_HTTP, "cookie", "if-none-match"].sort());
  assert.equal(new Set(seen.map(({ port }) => port)).size, 1);
});

test("a site that is silent, stops inside its answer or hangs up: a read is tried three times, a write once, and the error says which it was", async () => {
  const short = { BOOKSHOP_AXI_TIMEOUT_MS: "400" };
  const silent: Array<[string, typeof answer, RegExp]> = [
    ["no answer", () => undefined, /no answer in time/],
    ["half an answer", (_, response) => void response.writeHead(200, JSON_TYPE).write("{"), /no answer in time/],
    ["half a packed answer", (_, response) => void response.writeHead(200, { ...JSON_TYPE, "content-encoding": "gzip" }).write(gzipSync(ME).subarray(0, 15)), /no answer in time/],
    ["hung up", (request) => void request.socket.destroy(), /connection closed/],
    ["broken off", (request, response) => void response.writeHead(200, { ...JSON_TYPE, "content-length": "500" }).write("{", () => request.socket.destroy()), /connection closed/],
  ];
  for (const [what, does, says] of silent) {
    answer = does;
    seen = [];
    const read = (await run(["api", "me"], short)).json();
    assert.deepEqual([read.code, seen.length], ["NETWORK_ERROR", 3], what);
    assert.match(read.error, says, what);
    seen = [];
    const write = (await run(["books", "rename", "b-1", "--title", "x"], short)).json();
    assert.equal(seen.filter(({ request }) => request.startsWith("PATCH")).length, 1, what);
    assert.equal(write.retry, "no: look first", `${what}: ${JSON.stringify(write)}`);
  }
  // One that comes back is read as if nothing had been.
  let times = 0;
  answer = (request, response) => (times++ ? response.writeHead(200, JSON_TYPE).end(ME) : request.socket.destroy());
  assert.equal((await run(["api", "me"])).json().answer.name, "Zeynep Çağ");
});
