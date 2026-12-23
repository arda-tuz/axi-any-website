import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { exec } from "axi-site-kit/testing";
import { BOOKS, copyOf, dropCopy, edit, isolatedEnv, KIT, newProjectFolder, openWorld, problemsOf, runIn, sessionOf, SITE, siteKit, theProject, type Project, type TestWorld } from "./support.ts";

/**
 * What a builder of a real site ran into, each on a copy of the project that holds what such a
 * builder would have written: an object keyed by ids (a map), a list the site pages by a cursor,
 * persisted GraphQL operations, a download that ends on a file store, a planted change of an
 * answer a handler builds, an RPC that names its method in two places, a sign-in that fails in
 * a test's `before`, a live check of a read the tool keeps, and a site whose command name is an
 * abbreviation.
 */
let copy: Project;
let world: TestWorld;
const run = (...args: string[]) => world.run(args);
const drift = (): string[] => (existsSync(join(world.state, "drift")) ? readdirSync(join(world.state, "drift")).sort() : []);
const SITE_KIT = (project: Project): string => join(project.root, "node_modules", "axi-site-kit", "dist", "bin", "site-kit.js");
const HASH = "5f1c0e2a9b7d4c3e8f6a1b2c3d4e5f60718293a4b5c6d7e8f9a0b1c2d3e4f5a6";

const fixture = (id: string, request: Record<string, unknown>, body: unknown, shape: unknown): string =>
  `${JSON.stringify(
    {
      fixture_version: 1,
      id,
      feature: `builder test: ${id}`,
      captured_at: "2026-01-05T10:00:00Z",
      request: { origin: SITE.origin, query: {}, discriminator: null, headers: ["accept", "cookie"], effect: "read", body: { kind: "none", shape: null }, ...request },
      response: { status: 200, headers: { "content-type": "application/json" }, body_kind: "json", body, shape },
    },
    null,
    2,
  )}\n`;

const REVIEWS = { data: { book: { reviews: { total: 2, nodes: [{ id: "r-1", stars: 5, text: "Read it in one sitting.", by: "a reader" }] } } } };
const REVIEWS_SHAPE = { data: { book: { reviews: { total: "number", nodes: [{ id: "string", stars: "number", text: "string", by: "string" }] } } } };

const OPERATIONS = `  "stock-by-book": rest("GET", "/api/stock", { requires: ["by_book.*.copies:number"], summary: "copies in stock, by book number", probe: true }),
  "reviews-persisted": persisted("/graphql", "BookReviewsPersisted", { write: false, hash: "${HASH}", features: { reviews_v2: true }, requires: ["book.reviews.total:number"], summary: "reviews, by the hash of the page's query" }),
  "reviews-by-id": persisted("/graphql", "BookReviewsById", { write: false, id: "7421", idKey: "doc_id", method: "GET", features: { reviews_v2: true }, requires: ["book.reviews.total:number"], summary: "reviews, by the id of the page's query, sent as a GET" }),
`;

const COMMANDS = `const stock: Command = {
  spec: { path: "books stock", summary: "Copies in stock, by book", examples: [\`\${BIN} books stock\`] },
  run: async () => {
    const byBook = dict(dict(await api.call("stock-by-book")).by_book);
    return { stock: Object.entries(byBook).map(([book, entry]) => ({ book, copies: num(dict(entry).copies) })) };
  },
};

const reviews: Command = {
  spec: { path: "books reviews", summary: "How many reviews a book has", positionals: [{ name: "id", desc: "Book id", required: true }], flags: [{ name: "get", type: "boolean", desc: "Ask the way the page's reader does" }], examples: [\`\${BIN} books reviews b-101\`] },
  run: async (parsed) => {
    const data = dict(await api.call(flagBool(parsed, "get") ? "reviews-by-id" : "reviews-persisted", { body: { bookId: parsed.positionals[0] as string, first: 2 } }));
    return { reviews: num(dict(dict(data.book).reviews).total) };
  },
};

// A list the site pages by a cursor: the cursor is the site's own token, here "pos <n>".
const feed: Command = {
  spec: { path: "books feed", summary: "The catalogue as a feed, paged by a cursor", flags: cursorFlags(10), examples: [\`\${BIN} books feed\`] },
  run: async (parsed) => {
    const { limit, after } = cursorPaging(parsed, 100);
    const offset = after ? Number(after.replace("pos ", "")) : 0;
    const answer = dict(await api.call("books-list", { query: { limit, offset } }));
    const rows = dicts(answer.items).map(row);
    const end = offset + rows.length;
    return cursorView({ name: "books", noun: "book", view: view("catalogue feed", "newest first"), rows, after, next: end < num(answer.total) ? \`pos \${end}\` : undefined, emptyScope: "in the catalogue", moreCommand: \`\${BIN} books feed\${limit === 10 ? "" : \` --limit \${limit}\`}\` });
  },
};

`;

function plant(project: Project): void {
  const dir = join(project.root, BOOKS, "fixtures");
  // A writer that listed the ids one capture held as if they were fields: the kit reads it as a map.
  writeFileSync(join(dir, "stock-by-book.json"), fixture("stock-by-book", { method: "GET", path: "/api/stock" }, { by_book: { "901": { copies: 3 }, "902": { copies: 0 } } }, { by_book: { "901": { copies: "number" }, "902": { copies: "number" } } }));
  writeFileSync(
    join(dir, "reviews-persisted.json"),
    fixture(
      "reviews-persisted",
      {
        method: "POST",
        path: "/graphql",
        discriminator: { in: "body", key: "operationName", value: "BookReviewsPersisted" },
        headers: ["accept", "content-type", "cookie"],
        body: { kind: "json", shape: { operationName: "string", variables: { bookId: "string", first: "number" }, extensions: { persistedQuery: { version: "number", sha256Hash: "string" } }, features: { reviews_v2: "boolean" } } },
      },
      REVIEWS,
      REVIEWS_SHAPE,
    ),
  );
  writeFileSync(
    join(dir, "reviews-by-id.json"),
    fixture("reviews-by-id", { method: "GET", path: "/graphql", query: { operationName: "string", doc_id: "string", variables: "string", features: "string" }, discriminator: { in: "query", key: "operationName", value: "BookReviewsById" } }, REVIEWS, REVIEWS_SHAPE),
  );
  edit(join(project.root, BOOKS, "api.ts"), (text) => text.replace("import { defineApi, ", "import { defineApi, persisted, ").replace("export const operations = {\n", `export const operations = {\n${OPERATIONS}`));
  edit(join(project.root, BOOKS, "commands.ts"), (text) =>
    text
      .replace("import {\n  count,", "import {\n  cursorFlags,\n  cursorPaging,\n  cursorView,\n  count,")
      .replace("const books: Group = {", `${COMMANDS}const books: Group = {`)
      .replace("subcommands: { list, view: show, rename, sample }", "subcommands: { list, view: show, rename, sample, stock, reviews, feed }")
      // The host that served a file, as `downloadAll` reports it.
      .replace("files: rows.map((r) => ({ id: r.id, file: r.path, status: r.status, size:", 'files: rows.map((r) => ({ id: r.id, file: r.path, status: r.status, from: r.host ?? "", size:'),
  );
  // The fake's stock has other books than the capture had: other keys in the map.
  edit(join(project.root, BOOKS, "fake.ts"), (text) =>
    text.replace('  fake.allowAnonymous(["sample-file"]);', '  fake.allowAnonymous(["sample-file"]);\n  fake.handle("stock-by-book", () => ({ body: { by_book: Object.fromEntries(state.books.slice(0, 5).map((book, i) => [book.id.slice(2), { copies: i }])) } }));'),
  );
}

before(async () => {
  copy = copyOf(theProject());
  plant(copy);
  const built = await runIn(copy, "npm", ["run", "build"]);
  assert.equal(built.code, 0, built.stdout + built.stderr);
  assert.equal((await siteKit(copy, ["baseline"])).code, 0);
  world = await openWorld(copy.root);
  await world.signIn();
});

after(async () => {
  assert.deepEqual(world.fake.unmatched.map((r) => `${r.method} ${r.path}`), []);
  assert.deepEqual(world.fake.problems, []);
  await world.close();
  dropCopy(copy);
});

test("an object keyed by ids is a map: other ids are no drift, in the contract, in the fake and in doctor; a value that changed kind is", async () => {
  const baseline = JSON.parse(readFileSync(join(copy.root, "contract", "baseline.json"), "utf8")) as { operations: Record<string, { response: unknown }> };
  assert.deepEqual(baseline.operations["stock-by-book"]?.response, { by_book: { "*": { copies: "number" } } });

  // The handler answers with five other ids: the fake accepts it, and so does the command.
  const stock = await run("books", "stock", "--json");
  assert.equal(stock.code, 0, stock.stdout);
  assert.deepEqual(stock.json().stock.map((row: { book: string }) => row.book), ["101", "102", "103", "104", "105"]);
  assert.deepEqual(world.fake.problems, []);
  assert.match((await run("doctor")).stdout, /contract stock-by-book,ok,matches the stored contract/);

  try {
    world.fake.drift("stock-by-book", (body: { by_book: Record<string, { copies: unknown }> }) => ((body.by_book["103"] as { copies: unknown }).copies = "many") && body, 1);
    const changed = await run("books", "stock");
    assert.equal(changed.code, 1, changed.stdout);
    assert.match(changed.stdout, /code: BOOKSHOP_CHANGED/);
    assert.match(changed.stdout, /by_book\.\*\.copies/);
    // doctor compares the whole answer with the contract: a new member inside the values is named, whatever key holds it.
    world.fake.drift("stock-by-book", (body: { by_book: Record<string, Record<string, unknown>> }) => ((body.by_book["104"] as Record<string, unknown>).shelf = "s-1") && body, 1);
    assert.match((await run("doctor")).stdout, /contract stock-by-book,.*by_book\.\*\.shelf/);
  } finally {
    world.fake.restore();
    await run("doctor", "--clear");
  }

  // A handler whose values leave the shape is still caught, under the map's own path.
  const second = await openWorld(copy.root, { log: false });
  try {
    await second.signIn();
    second.fake.handle("stock-by-book", () => ({ body: { by_book: { "7": { copies: "three" }, "8": { copies: 1 } } } }));
    assert.notEqual((await second.run(["books", "stock"])).code, 0);
    assert.equal(second.fake.problems.length, 1);
    assert.match(second.fake.problems[0] as string, /stock-by-book.*by_book\.\*\.copies: expected number/);
  } finally {
    await second.close();
  }
});

test("fake.drift plants a change in an answer a handler builds: the command stops with CHANGED, and the next answer is the site's again", async () => {
  // books-list is built by the group's handler from its state; no fixture body is served.
  world.fake.drift("books-list", (body: { total: number; items: Array<Record<string, unknown>> }) => ({ ...body, items: body.items.map(({ title, ...rest }) => ({ ...rest, name: title })) }), 1);
  const changed = await run("books", "list");
  assert.equal(changed.code, 1, changed.stdout);
  assert.match(changed.stdout, /code: BOOKSHOP_CHANGED/);
  assert.match(changed.stdout, /items\[\]\.title/);
  assert.equal(drift().length, 1);
  assert.equal((await run("books", "list")).code, 0);
  assert.throws(() => world.fake.drift("no-such-fixture", (body: unknown) => body), /fake\.drift: no fixture "no-such-fixture"/);
  assert.equal((await run("doctor", "--clear")).code, 0);
});

test("a list paged by a cursor says where it is without row numbers, and names the command with the cursor for the rows below", async () => {
  const first = await run("books", "feed");
  assert.equal(first.code, 0, first.stdout);
  assert.match(first.stdout, /count: 10 books shown \(the site gives no total\)/);
  assert.match(first.stdout, /showing: "the first 10 rows; this is the top, more below"/);
  // The cursor is quoted when a shell would split it.
  assert.match(first.stdout, /Run `bookshop-axi books feed --after 'pos 10'` for the rows below/);

  const middle = (await run("books", "feed", "--after", "pos 10", "--limit", "20", "--json")).json();
  assert.equal(middle.books.length, 20);
  assert.equal(middle.showing, "20 rows below the cursor; more above and below");
  assert.deepEqual(middle.help, ["Run `bookshop-axi books feed --limit 20 --after 'pos 30'` for the rows below", "Run `bookshop-axi books feed --limit 20` to read again from the top"]);

  // Two outputs of one list are joined by its cursor: the first row of the second has the last row of the first above it.
  const joined = (await run("books", "view", middle.books[0].id, "--json")).json();
  if (joined.place) assert.match(joined.place.above, /^b-110 /);

  const last = (await run("books", "feed", "--after", "pos 40", "--json")).json();
  assert.equal(last.books.length, 5);
  assert.equal(last.showing, "5 rows below the cursor; more above, this is the end");
  assert.deepEqual(last.help, ["Run `bookshop-axi books feed` to read again from the top"]);

  const whole = (await run("books", "feed", "--limit", "100", "--json")).json();
  assert.equal(whole.showing, "all 45 rows: this is the whole list");
  const past = (await run("books", "feed", "--after", "pos 45", "--json")).json();
  assert.equal(past.books, "0 books below the cursor");
  assert.equal(past.showing, "nothing: there are no rows below the cursor");

  const empty = await run("books", "feed", "--after", "");
  assert.equal(empty.code, 2);
  assert.match(empty.stdout, /--after needs the cursor an earlier run printed/);
  assert.equal((await run("books", "feed", "--limit", "0")).code, 2);
  assert.match((await run("books", "feed", "--help")).stdout, /--after <cursor>/);
});

test("a persisted GraphQL operation sends what stands for the document: a hash in the body, or an id with the variables in the query", async () => {
  const posted = await run("books", "reviews", "b-101", "--json");
  assert.equal(posted.code, 0, posted.stdout);
  assert.equal(posted.json().reviews, 2);
  assert.deepEqual(world.fake.sent("reviews-persisted")[0]?.body, {
    operationName: "BookReviewsPersisted",
    extensions: { persistedQuery: { version: 1, sha256Hash: HASH } },
    features: { reviews_v2: true },
    variables: { bookId: "b-101", first: 2 },
  });

  const got = await run("books", "reviews", "b-101", "--get", "--json");
  assert.equal(got.code, 0, got.stdout);
  const request = world.fake.sent("reviews-by-id")[0];
  assert.equal(request?.method, "GET");
  assert.deepEqual(request?.query, { operationName: "BookReviewsById", doc_id: "7421", features: '{"reviews_v2":true}', variables: '{"bookId":"b-101","first":2}' });
  assert.equal(request?.raw.length, 0);

  // The raw operation, through `api`: the values are the variables.
  const dry = await run("api", "reviews-by-id", "-p", "bookId=b-102", "-p", "first=1", "--dry-run", "--json");
  assert.equal(dry.code, 0, dry.stdout);
  assert.match(dry.stdout, /variables=%7B%22bookId%22%3A%22b-102%22%2C%22first%22%3A1%7D|"variables":\s*"\{\\"bookId\\":\\"b-102\\",\\"first\\":1\}"/);

  // Both are backed by their fixtures: the check that compares operations with captures has nothing to say about them.
  assert.ok(!problemsOf(await siteKit(copy, ["verify-params"])).includes("operation reviews-"), "a persisted operation is not backed by its fixture");

  // The site rebuilt its client: the hash is unknown to it now. That is a change of the site, not a refusal.
  try {
    world.fake.override("reviews-persisted", { body: { errors: [{ message: "PersistedQueryNotFound", extensions: { code: "PERSISTED_QUERY_NOT_FOUND" } }] } }, 1);
    const unknown = await run("books", "reviews", "b-101");
    assert.equal(unknown.code, 1, unknown.stdout);
    assert.match(unknown.stdout, /code: BOOKSHOP_CHANGED/);
    assert.match(unknown.stdout, /the site no longer knows this persisted operation/);
  } finally {
    world.fake.restore();
    await run("doctor", "--clear");
  }
});

test("a download is in the send log request by request, with the host that was asked; the row keeps the host that served the file", async () => {
  const session = await sessionOf(copy.root);
  const log = join(world.work, "sent.jsonl");
  const lines = (): Array<Record<string, unknown>> => readFileSync(log, "utf8").split("\n").filter(Boolean).map((line) => JSON.parse(line) as Record<string, unknown>);
  const own = await world.run(["books", "sample", "b-101", "--out", join(world.work, "own"), "--json"], { env: { BOOKSHOP_AXI_SEND_LOG: log } });
  assert.equal(own.code, 0, own.stdout);
  const filesHost = new URL(world.fake.urls[SITE.files] as string).host;
  assert.equal(own.json().files[0].from, filesHost);
  assert.deepEqual(lines().map((line) => [line.operation, line.download ?? false, line.host, line.path]), [
    ["book-get", false, "main", "/api/books/b-101"],
    [null, true, "files", "/samples/b-101.pdf"],
  ]);

  // The site sends the download on to a file store that is none of its declared hosts: its name is on record.
  rmSync(log);
  const store = filesHost.replace("127.0.0.1", "localhost");
  world.fake.override("sample-file", { status: 302, headers: { location: `http://${store}/samples/b-101.pdf?signature=abc` }, body: "" }, 1);
  const moved = await world.run(["books", "sample", "b-101", "--out", join(world.work, "moved"), "--json"], { env: { BOOKSHOP_AXI_SEND_LOG: log } });
  assert.equal(moved.code, 0, moved.stdout);
  assert.equal(moved.json().files[0].from, store);
  const download = lines().filter((line) => line.download === true);
  assert.deepEqual(download.map((line) => [line.host, line.path, line.query]), [
    ["files", "/samples/b-101.pdf", {}],
    [store, "/samples/b-101.pdf", { signature: "string" }],
  ]);
  // Names and shapes only: no cookie and no value of the query.
  const text = readFileSync(log, "utf8");
  for (const secret of [...Object.values(session), "abc"]) assert.ok(!text.includes(String(secret)), "the send log holds a value");
  world.fake.restore();
});

test("a sign-in that fails in a test's before() rejects at once, says why, and leaves no fake running", async () => {
  const second = await openWorld(copy.root, { log: false });
  const url = second.fake.urls[SITE.origin] as string;
  // The profile handler breaks the fixture's shape, as a builder's first handler easily does.
  second.fake.handle("me", () => ({ body: { id: 7, name: null } }));
  const started = Date.now();
  await assert.rejects(second.signIn(), (error: Error) => {
    assert.match(error.message, /the test account could not be signed in \(`bookshop-axi auth import` ended with exit code \d\)/);
    assert.match(error.message, /problems of the fake:\n- .*me/);
    assert.match(error.message, /The world was closed/);
    return true;
  });
  assert.ok(Date.now() - started < 20_000);
  await assert.rejects(fetch(`${url}/api/me`), "the fake still answers after the failed sign-in");
});

test("an RPC that names its method in the query AND the body is backed by a fixture that names either place", { timeout: 240_000 }, async () => {
  const both = copyOf(theProject());
  try {
    const file = join(both.root, BOOKS, "fixtures", "shelf-list.json");
    const captured = JSON.parse(readFileSync(file, "utf8")) as { request: { query: Record<string, string>; discriminator: { in: string } } };
    // The capture tool names the query; the operation identifies itself by the body.
    captured.request.query = { method: "string" };
    captured.request.discriminator.in = "query";
    writeFileSync(file, JSON.stringify(captured, null, 2));
    // The operation still sends the name in the body only: the fixture is not a capture of that request.
    assert.match(problemsOf(await siteKit(both, ["verify-params"])), /operation shelf-list: no fixture backs it/);
    edit(join(both.root, BOOKS, "api.ts"), (text) => text.replace('rpc("/api/rpc", "shelf.list", { write: false, ', 'rpc("/api/rpc", "shelf.list", { methodIn: "both", write: false, '));
    const tested = await runIn(both, "npm", ["test"]);
    assert.equal(tested.code, 0, tested.stdout.slice(-3000));
    const params = await siteKit(both, ["verify-params"]);
    assert.equal(params.code, 0, params.stdout);
    assert.equal((await siteKit(both, ["baseline"])).code, 0);
    assert.deepEqual((JSON.parse(readFileSync(join(both.root, "contract", "baseline.json"), "utf8")) as { operations: Record<string, { fixtures: string[] }> }).operations["shelf-list"]?.fixtures, ["shelf-list"]);
    // Another value in the other place is another request.
    captured.request.discriminator = { in: "query", key: "method", value: "shelf.all" } as never;
    writeFileSync(file, JSON.stringify(captured, null, 2));
    assert.match(problemsOf(await siteKit(both, ["verify-params"])), /operation shelf-list: no fixture backs it/);
  } finally {
    dropCopy(both);
  }
});

test("an upload whose body is the bytes of the file: headers of its own per call, a dry run and logs with counts and names only, and verify-params holds the header names both ways", { timeout: 240_000 }, async () => {
  const site = copyOf(theProject());
  let w: TestWorld | undefined;
  try {
    const said = { offset: "0", "x-entity-length": "68", "x-entity-name": "front.png", "x-upload-params": '{"media_type":1}' };
    writeFileSync(
      join(site.root, BOOKS, "fixtures", "image-upload.json"),
      fixture("image-upload", { method: "POST", path: "/upload/{name}", headers: ["accept", "content-type", "cookie", "x-csrf-token", "origin", ...Object.keys(said)], effect: "write", body: { kind: "binary", shape: null } }, { upload_id: "7" }, { upload_id: "string" }),
    );
    edit(join(site.root, BOOKS, "api.ts"), (text) => text.replace("rest, rpc } from", "rest, rpc, upload } from").replace('  "cover-upload":', '  "image-upload": upload("/upload/{name}", { summary: "upload an image as it is" }),\n  "cover-upload":'));
    const command = (more = "") => `const image: Command = {
  spec: { path: "books image", summary: "Upload an image", examples: ["bookshop-axi books image"], kind: "write" },
  run: async () => ({ upload: str(dict(await api.call("image-upload", { path: { name: "front" }, headers: { Offset: 0, "x-entity-length": 68, "x-entity-name": "front.png", "x-upload-params": JSON.stringify({ media_type: 1 })${more} }, files: { file: { name: "front.png", data: new Uint8Array(68).fill(200), type: "image/png" } } })).upload_id) }),
};

const books: Group = {`;
    edit(join(site.root, BOOKS, "commands.ts"), (text) => text.replace("const books: Group = {", command()).replace("rename, sample },", "rename, sample, image },"));
    edit(join(site.root, BOOKS, "books.test.ts"), (text) => `${text}\ntest("an image goes up", async () => { assert.equal((await world.run(["books", "image"])).code, 0); });\n`);
    const built = await runIn(site, "npm", ["run", "build"]);
    assert.equal(built.code, 0, built.stdout + built.stderr);
    w = await openWorld(site.root);
    await w.signIn();

    // From a command.
    const log = join(w.work, "sent.jsonl");
    const out = await w.run(["books", "image", "--json"], { env: { BOOKSHOP_AXI_SEND_LOG: log } });
    assert.equal(out.code, 0, out.stdout);
    assert.equal(out.json().upload, "7");
    const [sent] = w.fake.sent("image-upload");
    assert.deepEqual([sent?.bodyKind, sent?.body, sent?.raw.equals(Buffer.alloc(68, 200))], ["binary", { bytes: 68 }, true]);
    assert.deepEqual([sent?.headers["content-type"], sent?.headers["content-length"]], ["image/png", "68"]);
    for (const [name, value] of Object.entries(said)) assert.equal(sent?.headers[name], value);
    const line = JSON.parse(readFileSync(log, "utf8").trim().split("\n").at(-1) as string);
    assert.deepEqual([line.body_kind, line.bytes, line.body, line.write], ["bytes", 68, null, true]);
    assert.ok(line.headers.includes("x-entity-name") && !JSON.stringify(line).includes("front.png"));

    // By hand, with `api`.
    const file = join(w.work, "front.png");
    writeFileSync(file, Buffer.alloc(68, 201));
    const byHand = ["api", "image-upload", "--path", "name=front", "--file", `file=${file};image/png`, ...Object.entries(said).flatMap(([name, value]) => ["--header", `${name}=${value}`]), "--json"];
    const plan = (await w.run([...byHand, "--dry-run"])).json().would_send;
    assert.deepEqual([plan.request, plan.body_kind, plan.files, plan.body], ["POST /upload/front", "bytes", { file: "front.png (68 bytes)" }, undefined]);
    assert.deepEqual(plan.headers, ["accept", "content-type", "cookie", ...Object.keys(said), "x-csrf-token"].sort());
    assert.equal(w.fake.sent("image-upload").length, 1, "a dry run sends nothing");
    assert.equal((await w.run(byHand)).json().answer.upload_id, "7");
    assert.equal(w.fake.sent("image-upload")[1]?.headers["content-type"], "image/png");
    assert.match((await w.run(["api", "image-upload", "--path", "name=front"])).stdout, /an upload takes exactly one --file/);
    assert.match((await w.run(["api", "book-get", "--path", "id=b-101", "--header", "a=b"])).stdout, /--header is for upload operations only/);

    // The names are held to the capture: one too few, one too many.
    const params = async () => (await siteKit(site, ["group", "books"])).stdout;
    assert.doesNotMatch(await params(), /fixture image-upload/);
    edit(join(site.root, BOOKS, "commands.ts"), (text) => text.replace("Offset: 0, ", '"x-guess": 1, '));
    const wrong = await params();
    assert.match(wrong, /fixture image-upload: header\.offset \(missing\)/);
    assert.match(wrong, /fixture image-upload: header\.x-guess \(extra\)/);
  } finally {
    await w?.close();
    dropCopy(site);
  }
});

test("a live check reaches the site even for a read the tool keeps, and its record names the hosts and counts the downloads", { timeout: 240_000 }, async () => {
  const live = copyOf(theProject());
  const state = mkdtempSync(join(tmpdir(), "site-kit-e2e-live-"));
  const hits: string[] = [];
  const servers: Server[] = [];
  const listen = (handler: Parameters<typeof createServer>[1]): Promise<number> =>
    new Promise((resolve) => {
      const server = createServer(handler);
      servers.push(server);
      server.listen(0, "127.0.0.1", () => resolve((server.address() as AddressInfo).port));
    });
  try {
    const body = (name: string, dir = join(live.root, "fixtures")): unknown => (JSON.parse(readFileSync(join(dir, `${name}.json`), "utf8")) as { response: { body: unknown } }).response.body;
    const storePort = await listen((_req, res) => {
      hits.push("store");
      res.writeHead(200, { "content-type": "application/pdf" });
      res.end("%PDF-1.4 a sample");
    });
    let sitePort = 0;
    sitePort = await listen((req, res) => {
      const path = new URL(req.url ?? "/", "http://site").pathname;
      hits.push(path);
      const json = (value: unknown): void => void res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify(value));
      if (path === "/api/me") return json(body("me"));
      if (path === "/api/books/b-101") return json({ ...(body("book-get", join(live.root, BOOKS, "fixtures")) as object), sample_url: `http://localhost:${sitePort}/samples/b-101.pdf` });
      if (path === "/samples/b-101.pdf") return void res.writeHead(302, { location: `http://127.0.0.1:${storePort}/store/b-101.pdf` }).end();
      res.writeHead(404).end();
    });
    // The copy's site is the local one, with a file host of its own name; the book is a read the tool keeps.
    edit(join(live.root, "src", "site.ts"), (text) => text.replace(`origin: "${SITE.origin}"`, `origin: "http://127.0.0.1:${sitePort}"`).replace(`origin: "${SITE.files}"`, `origin: "http://localhost:${sitePort}"`));
    edit(join(live.root, BOOKS, "api.ts"), (text) => text.replace('"book-get": rest("GET", "/api/books/{id}", { ', '"book-get": rest("GET", "/api/books/{id}", { cache: 600, '));
    assert.equal((await runIn(live, "npm", ["run", "build"])).code, 0);
    const env = { ...isolatedEnv(live.home), BOOKSHOP_AXI_HOME: state };
    const cli = join(live.root, "dist", "bin", "bookshop-axi.js");
    const session = await sessionOf(live.root);
    const signedIn = await exec(process.execPath, [cli, "auth", "import", "--format", "header"], { cwd: live.root, env, stdin: Object.entries(session).map(([name, value]) => `${name}=${value}`).join("; ") });
    assert.equal(signedIn.code, 0, signedIn.stdout);

    const sample = (dir: string) => exec(process.execPath, [cli, "books", "sample", "b-101", "--out", join(state, dir)], { cwd: live.root, env });
    assert.equal((await sample("one")).code, 0);
    hits.length = 0;
    // An ordinary run inside the cache time does not ask for the book again.
    assert.equal((await sample("two")).code, 0);
    assert.deepEqual(hits, ["/samples/b-101.pdf", "store"]);

    hits.length = 0;
    const checked = await exec(process.execPath, [SITE_KIT(live), "live-check", "book-sample", "--", "bookshop-axi", "books", "sample", "b-101", "--out", join(state, "three")], { cwd: live.root, env });
    assert.equal(checked.code, 0, checked.stdout);
    assert.deepEqual(hits, ["/api/books/b-101", "/samples/b-101.pdf", "store"]);
    assert.match(checked.stdout, /Compare the output above with the page, field by field/);
    const record = JSON.parse(readFileSync(join(live.root, "docs", "live-checks", "book-sample.json"), "utf8")) as Record<string, unknown>;
    assert.equal(record.requests, 3);
    assert.equal(record.writes, 0);
    assert.equal(record.downloads, 2);
    assert.deepEqual(record.hosts, [`127.0.0.1:${storePort}`, "files", "main"]);
    assert.deepEqual(record.command, ["bookshop-axi", "books", "sample", "<id>", "--out", "<folder>"]);
    assert.ok(!JSON.stringify(record).includes(String(Object.values(session)[0])), "the record holds a cookie value");
  } finally {
    for (const server of servers) server.close();
    rmSync(state, { recursive: true, force: true });
    dropCopy(live);
  }
});

test("the scaffolder reads the site's name from its address, not from the command name; --name states it", { timeout: 120_000 }, async () => {
  const CREATE = join(KIT, "bin", "create-site-axi");
  const made = newProjectFolder();
  const env = isolatedEnv(made.home);
  const nameIn = (root: string): string | undefined => /\n {2}name: "([^"]+)"/.exec(readFileSync(join(root, "src", "site.ts"), "utf8"))?.[1];
  try {
    for (const [args, name, said] of [
      // The command name is an abbreviation; the address spells the name.
      [["bb", "--url", "https://www.blue-books.example"], "Blue Books", /site: "Blue Books \(read from the address; scaffold again with --name/],
      [["bb", "--url", "https://app.blue-books.co.uk/start"], "Blue Books", /site: "Blue Books \(read from the address/],
      [["bb", "--url", "https://blue-books.example", "--name", "The Blue Bookshop"], "The Blue Bookshop", /site: The Blue Bookshop\n/],
      // An address without a name: the command name is all there is.
      [["blue-books", "--url", "http://127.0.0.1:8080"], "Blue Books", /site: "Blue Books \(read from the command name/],
    ] as const) {
      const result = await exec(CREATE, [...args, "--out", made.root, "--no-install"], { env });
      assert.equal(result.code, 0, result.stdout);
      assert.match(result.stdout, said);
      assert.equal(nameIn(made.root), name);
      assert.match(readFileSync(join(made.root, "README.md"), "utf8"), new RegExp(name));
      rmSync(made.root, { recursive: true });
    }
  } finally {
    rmSync(join(made.root, ".."), { recursive: true, force: true });
  }
});
