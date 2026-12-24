import assert from "node:assert/strict";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, test } from "node:test";
import { BOOKS, copyOf, dropCopy, edit, openWorld, runIn, sessionOf, theProject, type Project, type TestWorld } from "./support.ts";

/**
 * The session shape is the site author's to declare. The scaffold's example takes its one token
 * from a cookie; these tests rewrite `src/site.ts` of a copy the way an author would for a site
 * that works differently, rebuild, and drive the CLI: a token read from a page and renewed when
 * the site rejects it, a token returned by an operation and sent in the query, a token that only
 * an import can supply, and a site-specific sign-in that works with and without a terminal.
 */
let copy: Project;
const SITE_TS = (): string => join(copy.root, "src", "site.ts");
/** The site's test world: the session rule and the handlers of the site's own fixtures. */
const HARNESS_TS = (): string => join(copy.root, "test", "e2e", "harness.ts");
/** The example group's part of the fake. */
const FAKE_TS = (): string => join(copy.root, BOOKS, "fake.ts");
const API_TS = (): string => join(copy.root, "src", "api.ts");
const SETUP = "      // Signed in means:";
/** Give the site's own api.ts the builders a test's planted operations use. */
const withBuilders = (text: string): string => text.replace('import { defineApi, page, rest } from "axi-site-kit";', 'import { defineApi, form, graphql, page, rest, rpc } from "axi-site-kit";\nvoid [form, graphql, rpc];');
const COOKIE_TOKEN = 'csrf: { send: { header: "x-csrf-token" }, on: "writes", refresh: { from: "cookie", cookie: "csrf" } },';

async function rebuild(): Promise<void> {
  const built = await runIn(copy, "npm", ["run", "build"]);
  assert.equal(built.code, 0, built.stdout + built.stderr);
}

async function world(): Promise<{ world: TestWorld; session: { sid: string; csrf: string } }> {
  return { world: await openWorld(`${copy.root}`), session: await sessionOf(copy.root) };
}

// One copy per shape: a test imports the copy's fake site as a module, and a module is loaded once per path.
beforeEach(() => {
  copy = copyOf(theProject());
});

afterEach(() => {
  dropCopy(copy);
});

test("renaming the session cookies in src/site.ts keeps the scaffold's tests working: the test session follows the declaration", { timeout: 240_000 }, async () => {
  edit(SITE_TS(), (text) => text.replace('requiredCookies: ["sid"],', 'requiredCookies: ["session_id", "device"],').replace('refresh: { from: "cookie", cookie: "csrf" }', 'refresh: { from: "cookie", cookie: "xsrf" }'));
  // The place to edit is said where an author looks: next to the declaration, and in the test session itself.
  assert.match(readFileSync(SITE_TS(), "utf8"), /EDIT HERE for the real site's session\. The end-to-end tests read these names from this/);
  assert.match(readFileSync(HARNESS_TS(), "utf8"), /The NAMES are not written here: they are read from/);
  const tested = await runIn(copy, "npm", ["test"]);
  assert.equal(tested.code, 0, (tested.stdout + tested.stderr).slice(-3000));
  assert.match(tested.stdout, /pass 13/);
  assert.match(tested.stdout, /fail 0/);
  const { world: w } = await world();
  try {
    await w.signIn();
    assert.equal((await w.run(["books"])).code, 0);
    const cookie = w.fake.sent("books-list")[0]?.headers.cookie ?? "";
    assert.match(cookie, /session_id=/);
    assert.match(cookie, /device=/);
    assert.doesNotMatch(cookie, /\bsid=/);
  } finally {
    await w.close();
  }
});

test("a token worked out from a cookie with `make`: made anew for each request, never stored, and never printed", { timeout: 120_000 }, async () => {
  // A site whose page signs each request with a value it derives from a cookie.
  edit(SITE_TS(), (text) => text.replace(COOKIE_TOKEN, 'csrf: { send: { header: "x-csrf-token" }, on: "writes", refresh: { from: "cookie", cookie: "csrf", make: (value) => `${process.env.SIGN_TIME}.${value.split("").reverse().join("")}` } },'));
  await rebuild();
  const { world: w, session } = await world();
  try {
    await w.signIn();
    const cookie = session.csrf;
    const turned = cookie.split("").reverse().join("");
    for (const time of ["100", "200"]) {
      session.csrf = `${time}.${turned}`;
      const done = await w.run(["books", "rename", "b-110", "--title", `At ${time}`, "--json"], { env: { SIGN_TIME: time } });
      assert.equal(done.json().outcome, "applied", done.stdout);
      assert.ok(!done.stdout.includes(turned));
    }
    assert.deepEqual(w.fake.sent("book-rename").map((one) => one.headers["x-csrf-token"]), [`100.${turned}`, `200.${turned}`]);
    assert.ok(!readFileSync(join(w.state, "session.json"), "utf8").includes(turned), "the made value was stored");
  } finally {
    await w.close();
  }
});

test("a token read from a page: fetched once, stored, renewed and the request resent when the site rejects it", { timeout: 120_000 }, async () => {
  edit(SITE_TS(), (text) =>
    text
      .replace(COOKIE_TOKEN, 'csrf: { send: { header: "x-csrf-token" }, on: "writes", refresh: { from: "page", path: "/", pattern: /data-csrf="([^"]+)"/ } },')
      .replace(
        "    discoverSurface,\n",
        '    tokenRejected: (response) => (response.status === 403 && isDict(response.json) && isDict(response.json.error) && response.json.error.code === "bad_token" ? "csrf" : undefined),\n' +
          '    login: async (io) => {\n      const user = await io.ask("User name: ");\n      const password = await io.askHidden("Password: ");\n      await io.client.call("sign-in", { body: { user, password } });\n    },\n    discoverSurface,\n',
      ),
  );
  // The sign-in form of the site: one more operation, backed by one more fixture.
  edit(API_TS(), (text) => withBuilders(text).replace('  "page-home":', '  "sign-in": form("POST", "/login", { auth: true, write: false, summary: "the sign-in form" }),\n  "page-home":'));
  writeFileSync(
    join(copy.root, "fixtures", "sign-in.json"),
    JSON.stringify({
      fixture_version: 1,
      id: "sign-in",
      request: { method: "POST", origin: "https://bookshop.example", path: "/login", query: {}, discriminator: null, headers: ["accept", "content-type"], body: { kind: "form", shape: { user: "string", password: "string" } } },
      response: { status: 200, headers: { "content-type": "application/json" }, body_kind: "json", body: { ok: true }, shape: { ok: "boolean" } },
    }),
  );
  edit(FAKE_TS(), (text) => text.replace('code: "not_allowed", message: "the request carries no valid token', 'code: "bad_token", message: "the request carries no valid token'));
  edit(HARNESS_TS(), (text) =>
    text
      .replace('{ except: ["asset-app"] }', '{ except: ["asset-app", "sign-in"] }')
      .replace(
        SETUP,
        '      fake.handle("page-home", () => ({ body: `<!doctype html><html><head><meta name="csrf" data-csrf="${SESSION.csrf}"><script src="/assets/app-3f9a1c.js"></script></head><body></body></html>` }));\n' +
          '      fake.handle("sign-in", (request) => {\n        const sent = request.body as { user?: string; password?: string };\n        return sent.user === "reader" && sent.password === "open-sesame" ? { headers: { "set-cookie": `sid=${SESSION.sid}; Path=/` }, body: { ok: true } } : { status: 401, body: { message: "wrong user name or password" } };\n      });\n' +
          SETUP,
      ),
  );
  await rebuild();
  const { world: w, session } = await world();
  try {
    // The export holds the session cookie only; the token is the tool's to fetch.
    const imported = await w.run(["auth", "import", "--format", "header"], { stdin: `sid=${session.sid}` });
    assert.equal(imported.code, 0, imported.stdout);

    const first = await w.run(["books", "rename", "b-110", "--title", "One", "--json"]);
    assert.equal(first.json().outcome, "applied", first.stdout);
    assert.equal(w.fake.sent("page-home").length, 1);
    assert.equal(w.fake.sent("book-rename")[0]?.headers["x-csrf-token"], session.csrf);
    assert.ok(!first.stdout.includes(session.csrf));
    const stored = JSON.parse(readFileSync(join(w.state, "session.json"), "utf8"));
    assert.equal(stored.tokens.csrf.value, session.csrf);

    const second = await w.run(["books", "rename", "b-110", "--title", "Two", "--json"]);
    assert.equal(second.json().outcome, "applied");
    assert.equal(w.fake.sent("page-home").length, 1, "a stored token is reused, not fetched again");

    // The site rotates its token. The next write is rejected for it, the tool fetches a fresh one and sends the write again.
    session.csrf = "rotated-token-2";
    w.fake.clear();
    const third = await w.run(["books", "rename", "b-110", "--title", "Three", "--json"]);
    assert.equal(third.json().outcome, "applied", third.stdout);
    assert.deepEqual(w.fake.requests.map((r) => r.fixture), ["book-rename", "page-home", "book-rename"]);
    assert.equal(w.fake.sent("book-rename")[1]?.headers["x-csrf-token"], "rotated-token-2");
    assert.equal(w.site.books.find((b) => b.id === "b-110")?.title, "Three");

    const dry = await w.run(["books", "rename", "b-110", "--title", "Four", "--dry-run"]);
    assert.match(dry.stdout, /headers\[4\]: accept,content-type,cookie,x-csrf-token/);
    assert.ok(!dry.stdout.includes("rotated-token-2"));

    // The page stops carrying the token: that is drift, and the tool says so instead of failing obscurely.
    session.csrf = "rotated-token-3";
    w.fake.override("page-home", { body: "<html><head></head><body>new layout</body></html>" });
    const drift = await w.run(["books", "rename", "b-110", "--title", "Five"]);
    assert.equal(drift.code, 1);
    assert.match(drift.stdout, /code: BOOKSHOP_CHANGED/);
    assert.match(drift.stdout, /the csrf token is no longer on \//);
    assert.equal(w.site.books.find((b) => b.id === "b-110")?.title, "Three");

    // The site-specific sign-in exists now. Without a terminal its prompts are answered by the lines of stdin, in order.
    w.fake.restore();
    await w.run(["auth", "logout"]);
    const login = await w.run(["auth", "login"], { stdin: "reader\nopen-sesame\n" });
    assert.equal(login.code, 0, login.stdout);
    assert.match(login.stdout, /session: signed in/);
    assert.match(login.stdout, /user: Sample Reader/);
    assert.deepEqual(w.fake.sent("sign-in").at(-1)?.body, { user: "reader", password: "open-sesame" });
    assert.equal(JSON.parse(readFileSync(join(w.state, "session.json"), "utf8")).via, "login");
    assert.equal((await w.run(["books", "--limit", "1"])).code, 0);

    // Fewer lines than prompts, or an account the site refuses: AUTH_REQUIRED with the reason, at once.
    await w.run(["auth", "logout"]);
    const short = await w.run(["auth", "login"], { stdin: "reader\n" });
    assert.equal(short.code, 1);
    assert.match(short.stdout, /stdin had fewer lines than the sign-in asked for/);
    const wrong = await w.run(["auth", "login"], { stdin: "reader\nnot-it\n" });
    assert.equal(wrong.code, 1);
    assert.match(wrong.stdout, /code: AUTH_REQUIRED/);
    assert.equal(existsSync(join(w.state, "session.json")), false);
    assert.equal(w.fake.problems.length, 0, w.fake.problems.join("; "));
  } finally {
    await w.close();
  }
});

test("a token returned by an operation and sent in the query, and a token only an import can supply", { timeout: 120_000 }, async () => {
  edit(SITE_TS(), (text) =>
    text.replace(
      COOKIE_TOKEN,
      'csrf: { send: { query: "csrf" }, on: "writes", refresh: { from: "operation", operation: "me", at: "csrf" } },\n      key: { send: { header: "authorization", prefix: "Bearer " }, refresh: { from: "import" } },',
    ),
  );
  edit(FAKE_TS(), (text) => text.replace('if (request.headers["x-csrf-token"] !== SESSION.csrf)', "if (request.query.csrf !== SESSION.csrf)"));
  edit(HARNESS_TS(), (text) => text.replace(SETUP, `      fake.handle("me", () => ({ body: { id: "u-1", name: "Sample Reader", plan: "free", csrf: SESSION.csrf } }));\n${SETUP}`));
  await rebuild();
  const { world: w, session } = await world();
  try {
    const withoutKey = await w.run(["auth", "import", "--format", "json"], { stdin: JSON.stringify({ cookies: { sid: session.sid } }) });
    assert.equal(withoutKey.code, 1);
    assert.match(withoutKey.stdout, /the session is incomplete: it lacks token key/);

    const imported = await w.run(["auth", "import"], { stdin: JSON.stringify({ cookies: { sid: session.sid }, tokens: { key: "k-4f1e-private" } }) });
    assert.equal(imported.code, 0, imported.stdout);
    assert.match(imported.stdout, /imported: "1 cookie, 1 token \(read as json\)"/);
    assert.ok(!imported.stdout.includes("k-4f1e-private"));

    await w.run(["books", "--limit", "1"]);
    assert.equal(w.fake.sent("books-list")[0]?.headers.authorization, "Bearer k-4f1e-private");
    // The token is for the site's main origin; the file host never sees it.
    await w.run(["books", "sample", "b-101", "--out", join(w.work, "s")]);
    assert.equal(w.fake.sent("sample-file")[0]?.headers.authorization, undefined);

    const renamed = await w.run(["books", "rename", "b-111", "--title", "Query Token", "--json"]);
    assert.equal(renamed.json().outcome, "applied", renamed.stdout);
    const write = w.fake.sent("book-rename")[0];
    assert.equal(write?.query.csrf, session.csrf);
    assert.equal(write?.headers["x-csrf-token"], undefined);
    assert.ok(!renamed.stdout.includes(session.csrf));
  } finally {
    await w.close();
  }
});

test("request styles the example does not use: RPC with the method in the query, a header that selects the action, constants, a GraphQL mutation, a second host with cookies", { timeout: 120_000 }, async () => {
  const fixture = (id: string, request: Record<string, unknown>, body: unknown, shape: unknown): void =>
    writeFileSync(
      join(copy.root, "fixtures", `${id}.json`),
      JSON.stringify({
        fixture_version: 1,
        id,
        request: { method: "POST", origin: "https://bookshop.example", query: {}, discriminator: null, headers: ["accept", "content-type", "cookie"], body: { kind: "json", shape: {} }, ...request },
        response: { status: 200, headers: { "content-type": "application/json" }, body_kind: "json", body, shape },
        // A member this version of the format does not define: readers ignore it.
        x_capture: { tool: "some later version" },
      }),
    );
  fixture("shelf-count", { path: "/api/call", query: { method: "string", v: "string" }, discriminator: { in: "query", key: "method", value: "shelf.count" }, body: { kind: "json", shape: { client: "string", params: { shelf: "string" } } } }, { result: { count: 128 } }, { result: { count: "number" } });
  fixture("shelf-names", { path: "/api/call", query: { method: "string", v: "string" }, discriminator: { in: "query", key: "method", value: "shelf.names" }, body: { kind: "json", shape: { client: "string", params: {} } } }, { result: { names: ["Fiction"] } }, { result: { names: ["string"] } });
  fixture("export-start", { path: "/api/actions", headers: ["accept", "content-type", "cookie", "x-action"], discriminator: { in: "header", key: "x-action", value: "export" }, body: { kind: "json", shape: { format: "string" } } }, { job: "j-1" }, { job: "string" });
  fixture("import-start", { path: "/api/actions", headers: ["accept", "content-type", "cookie", "x-action"], discriminator: { in: "header", key: "x-action", value: "import" }, body: { kind: "json", shape: { format: "string" } } }, { job: "j-2" }, { job: "string" });
  fixture("review-add", { path: "/graphql", discriminator: { in: "body", key: "operationName", value: "AddReview" }, body: { kind: "json", shape: { operationName: "string", query: "string", variables: { bookId: "string", stars: "number" } } } }, { data: { addReview: { id: "r-9" } } }, { data: { addReview: { id: "string" } } });
  edit(API_TS(), (text) =>
    withBuilders(text).replace(
      '  "page-home":',
      '  "review-add": graphql("/graphql", "AddReview", "mutation AddReview($bookId: ID!, $stars: Int!) { addReview(bookId: $bookId, stars: $stars) { id } }"),\n' +
      '  "shelf-count": rpc("/api/call", "shelf.count", { write: false, methodIn: "query", unwrap: "result", fixed: { query: { v: "2" }, body: { client: "web" } } }),\n' +
        '  "shelf-names": rpc("/api/call", "shelf.names", { write: false, methodIn: "query", unwrap: "result", fixed: { query: { v: "2" }, body: { client: "web" } } }),\n' +
        '  "export-start": rest("POST", "/api/actions", { write: false, fixed: { headers: { "x-action": "export" } }, discriminator: { in: "header", key: "x-action", value: "export" } }),\n' +
        '  "import-start": rest("POST", "/api/actions", { write: false, fixed: { headers: { "x-action": "import" } }, discriminator: { in: "header", key: "x-action", value: "import" } }),\n' +
        '  "page-home":',
    ),
  );
  edit(SITE_TS(), (text) => text.replace('hosts: { files: { origin: "https://static.bookshop.example" } },', 'hosts: { files: { origin: "https://static.bookshop.example", cookies: true } },'));
  await rebuild();
  const { world: w, session } = await world();
  try {
    await w.signIn();
    const count = (await w.run(["api", "shelf-count", "-p", "shelf=s-1", "--json"])).json();
    assert.deepEqual(count.answer, { count: 128 });
    const names = (await w.run(["api", "shelf-names", "--json"])).json();
    assert.deepEqual(names.answer, { names: ["Fiction"] });
    const sent = w.fake.sent("shelf-count")[0];
    assert.deepEqual(sent?.query, { v: "2", method: "shelf.count" });
    assert.deepEqual(sent?.body, { client: "web", params: { shelf: "s-1" } });
    assert.equal(w.fake.sent("shelf-names").length, 1);

    assert.deepEqual((await w.run(["api", "export-start", "-p", "format=csv", "--json"])).json().answer, { job: "j-1" });
    assert.deepEqual((await w.run(["api", "import-start", "-p", "format=csv", "--json"])).json().answer, { job: "j-2" });
    assert.equal(w.fake.sent("export-start")[0]?.headers["x-action"], "export");

    // A GraphQL mutation is a write without being told: `api --list` says so, and it is sent once.
    assert.ok((await w.run(["api", "--list", "--json"])).json().operations.some((op: { operation: string; kind: string }) => op.operation === "review-add" && op.kind === "write"));
    assert.deepEqual((await w.run(["api", "review-add", "-p", "bookId=b-101", "-p", "stars=5", "--json"])).json().answer, { addReview: { id: "r-9" } });
    assert.deepEqual(w.fake.sent("review-add")[0]?.body, { operationName: "AddReview", query: "mutation AddReview($bookId: ID!, $stars: Int!) { addReview(bookId: $bookId, stars: $stars) { id } }", variables: { bookId: "b-101", stars: 5 } });

    // A host that is declared with `cookies: true` gets the session; that is the author's decision, per host.
    await w.run(["books", "sample", "b-101", "--out", join(w.work, "s")]);
    assert.match(w.fake.sent("sample-file")[0]?.headers.cookie ?? "", new RegExp(`sid=${session.sid}`));
    assert.deepEqual(w.fake.unmatched, []);
    assert.deepEqual(w.fake.problems, []);
  } finally {
    await w.close();
  }
});

test("a site whose spaces have hosts of their own: a call names the space, and the session goes to the site's own hosts only", { timeout: 120_000 }, async () => {
  edit(SITE_TS(), (text) => text.replace('files: { origin: "https://static.bookshop.example" }', 'files: { origin: "https://static.bookshop.example" }, branch: { origin: "https://bookshop.example", spaces: true, cookies: true }'));
  edit(API_TS(), (text) => text.replace('  "page-home":', '  "branch-hours": rest("GET", "/api/hours", { host: "branch", summary: "when one branch is open" }),\n  "page-home":'));
  await rebuild();
  const { world: w } = await world();
  try {
    await w.signIn();
    const plan = async (space: string): Promise<{ request: string; headers: string[] }> => (await w.run(["api", "branch-hours", "--space", space, "--dry-run", "--json"])).json().would_send;
    const below = await plan("Harbour");
    assert.equal(below.request, "GET (Harbour) /api/hours");
    assert.ok(below.headers.includes("cookie"));
    // A branch with a domain of its own is another site: it never sees the session.
    assert.ok(!(await plan("www.harbour-books.example")).headers.includes("cookie"));
    // The test world has no address for this host, so the refusal names the one that would have been asked.
    assert.match((await w.run(["api", "branch-hours", "--space", "Harbour"])).stdout, /harbour\.bookshop\.example was not asked/);
    assert.match((await w.run(["api", "branch-hours", "--space", "www.harbour-books.example"])).stdout, /www\.harbour-books\.example was not asked/);
    for (const wrong of ["a/b", "user@evil.example", "127.0.0.1", "x:80", "-a"]) assert.match((await w.run(["api", "branch-hours", `--space=${wrong}`])).stdout, /is not the address of a space/, wrong);
    const other = await w.run(["api", "me", "--space", "Harbour"]);
    assert.equal(other.code, 2, other.stdout);
    assert.match(other.stdout, /--space is for operations of one space/);
  } finally {
    await w.close();
  }
});

test("a space that moved to another host: a read goes on there, with the session only where the site definition covers the host; a write does not", { timeout: 120_000 }, async () => {
  edit(SITE_TS(), (text) =>
    text
      .replace('files: { origin: "https://static.bookshop.example" }', 'files: { origin: "https://static.bookshop.example" }, branch: { origin: "https://bookshop.example", spaces: true, cookies: true }')
      .replace('csrf: { send: { header: "x-csrf-token" }, on: "writes",', 'csrf: { send: { header: "x-csrf-token" }, hosts: ["main", "branch"],'),
  );
  edit(API_TS(), (text) => text.replace('  "page-home":', '  "branch-books": rest("GET", "/api/books", { host: "branch", cache: 60 }),\n  "branch-rename": rest("PATCH", "/api/books/{id}", { host: "branch" }),\n  "page-home":'));
  edit(join(copy.root, BOOKS, "commands.ts"), (text) =>
    text
      .replace("const books: Group = {", 'const branch: Command = { spec: { path: "books branch", summary: "Two reads of one branch", examples: ["bookshop-axi books branch"] }, run: async () => ({ totals: [num(dict(await api.call("branch-books" as "books-list", { space: "harbour", query: { limit: 3 } })).total), num(dict(await api.call("branch-books" as "books-list", { space: "harbour", query: { limit: 4 } })).total)] }) };\n\nconst books: Group = {')
      .replace("rename, sample },", "rename, sample, branch },"),
  );
  await rebuild();
  const { world: w } = await world();
  w.env.BOOKSHOP_AXI_BASE_URL_BRANCH = w.env.BOOKSHOP_AXI_BASE_URL as string;
  // The test world stands in for every host, so the answer is what tells them apart: first the old address, then the new one.
  const movesTo = (...places: string[]): void => w.fake.handle("books-list", () => (places.length ? { status: 301, headers: { location: places.shift() as string }, body: {}, unchecked: true } : undefined));
  const ask = async (space: string, ...more: string[]) => (await w.run(["api", "branch-books", "--space", space, "--query", "limit=2", "--json", ...more])).json();
  const got = () => w.fake.sent("books-list").map(({ headers, query }) => [Boolean(headers.cookie), Boolean(headers["x-csrf-token"]), query.limit]);
  try {
    await w.signIn();
    w.fake.requireSession(() => true);
    movesTo("https://harbour-books.example/api/books?limit=2");
    assert.equal((await ask("harbour")).status, 200);
    assert.deepEqual(got(), [[true, true, "2"], [false, false, "2"]], "neither cookie nor token leaves the site");

    w.fake.clear();
    movesTo("https://quay.bookshop.example/api/books");
    assert.equal((await ask("harbour")).status, 200);
    assert.deepEqual(got(), [[true, true, "2"], [true, true, "2"]], "a host below the site's own origin gets the session");

    // The second read of a run goes to the new address at once, and what was kept is found again without asking the old one.
    w.fake.clear();
    movesTo("https://harbour-books.example/api/books");
    assert.deepEqual((await w.run(["books", "branch", "--json"])).json().totals, [45, 45]);
    assert.deepEqual(got(), [[true, true, "3"], [false, false, "3"], [false, false, "4"]]);
    assert.deepEqual((await w.run(["books", "branch", "--json"])).json().totals, [45, 45]);
    assert.equal(got().length, 3, "both answers are kept under the name that was asked for");

    // A redirect to another path, to an address of numbers or to another port is no new home; neither is a temporary one.
    for (const place of ["https://harbour-books.example/welcome", "https://10.0.0.1/api/books", "https://harbour-books.example:8443/api/books", "http://harbour-books.example/api/books"]) {
      w.fake.clear();
      movesTo(place);
      assert.match((await ask("harbour")).error, /answered with a redirect \(HTTP 301\)/, place);
      assert.equal(got().length, 1);
    }
    // Hosts that send to each other end after three moves.
    w.fake.clear();
    movesTo(...Array.from({ length: 9 }, (_, i) => `https://shop${i}.example/api/books`));
    assert.match((await ask("harbour")).error, /answered with a redirect/);
    assert.equal(got().length, 4);

    w.fake.clear();
    w.fake.override("book-rename", { status: 301, headers: { location: "https://harbour-books.example/api/books/b-101" }, body: {}, unchecked: true }, 1);
    const write = (await w.run(["api", "branch-rename", "--space", "harbour", "--path", "id=b-101", "-p", "title=x", "--json"])).json();
    assert.match(write.error, /answered with a redirect/);
    assert.equal(w.fake.sent("book-rename").length, 1);
  } finally {
    await w.close();
  }
});

test("NOT_FOUND carries the help lines of the site definition, for the site's own words and for a bare 404; a hook that knows nothing adds none", { timeout: 120_000 }, async () => {
  edit(SITE_TS(), (text) => text.replace("  hooks: {", '  hooks: {\n    notFoundHelp: ({ operation }) => (operation.startsWith("book-") ? ["Find it: `bookshop-axi books --q <words>`"] : undefined),'));
  await rebuild();
  const { world: w } = await world();
  try {
    await w.signIn();
    const gone = (await w.run(["api", "book-get", "--path", "id=b-999", "--json"])).json();
    assert.deepEqual([gone.code, gone.error, gone.help], ["NOT_FOUND", "there is no book with this id", ["Find it: `bookshop-axi books --q <words>`"]]);
    w.fake.override("book-get", { status: 404, body: "gone" }, 1);
    const bare = (await w.run(["api", "book-get", "--path", "id=b-101", "--json"])).json();
    assert.deepEqual([bare.code, bare.help], ["NOT_FOUND", ["Find it: `bookshop-axi books --q <words>`"]]);
    w.fake.override("shelf-list", { status: 404, body: "gone" }, 1);
    const other = (await w.run(["api", "shelf-list", "--json"])).json();
    assert.deepEqual([other.code, other.help], ["NOT_FOUND", undefined]);
  } finally {
    await w.close();
  }
});

test("a site nobody signs in to: no auth command, no session to store, the commands work at once", { timeout: 120_000 }, async () => {
  edit(SITE_TS(), (text) =>
    text
      .replace('  origin: "https://bookshop.example",', '  sessionless: true,\n  origin: "https://bookshop.example",')
      .replace(/requiredCookies: \["sid"\],[\s\S]*?\n  \},\n  hooks:/, "requiredCookies: [],\n  },\n  hooks:")
      .replace(/    whoami: async[\s\S]*?\n    \},\n/, ""),
  );
  await rebuild();
  const w = await openWorld(copy.root);
  try {
    const list = await w.run(["books"]);
    assert.equal(list.code, 0, list.stdout);
    assert.equal(w.fake.sent("books-list")[0]?.headers.cookie, undefined);
    assert.equal((await w.run([])).code, 0, "the home view asks for no session");
    assert.equal((await w.run(["auth", "status"])).code, 2);
    assert.doesNotMatch((await w.run(["--help"])).stdout, /auth/);
    assert.match((await w.run(["config"])).stdout, /none needed/);
    assert.match((await w.run(["doctor", "--json"])).stdout, /"check": "contract/);
    assert.equal((await runIn(copy, "npm", ["run", "build:skills"])).code, 0);
    const skill = readFileSync(join(copy.root, "skills", "bookshop-axi", "SKILL.md"), "utf8");
    assert.doesNotMatch(skill, /AUTH_REQUIRED|auth --help|who is signed in/);
    assert.match(skill, /is the home view: where to begin and what is there now/);
  } finally {
    await w.close();
  }
});

test("a second way into the account: a token the site's own code gets, asked for once by requests that go out together, and an answer sent as events", { timeout: 120_000 }, async () => {
  edit(SITE_TS(), (text) =>
    text
      .replace(COOKIE_TOKEN, `${COOKIE_TOKEN}\n      tools: { send: { header: "authorization", prefix: "Bearer " }, hosts: ["tools"], refresh: { from: "program", value: async ({ site, force }) => withLock(site, "grant", async () => { appendFileSync(process.env.GRANTS as string, force ? "forced\\n" : "asked\\n"); return force ? "grant-2" : "grant-1"; }) } },`)
      .replace("    discoverSurface,\n", '    tokenRejected: (response) => (response.operation.startsWith("tool-") && response.status === 401 ? "tools" : undefined),\n    discoverSurface,\n')
      .replace(/import \{([^}]*)\} from "axi-site-kit";/, 'import { appendFileSync } from "node:fs";\nimport { withLock,$1} from "axi-site-kit";')
      .replace("  hosts: { ", '  hosts: { tools: { origin: "https://tools.bookshop.example" }, '),
  );
  edit(API_TS(), (text) =>
    withBuilders(text).replace(
      '  "page-home":',
      '  "tool-find": rpc("/mcp", "tools/call", { host: "tools", write: false, paramsKey: "params.arguments", unwrap: "result", fixed: { body: { jsonrpc: "2.0", id: 1, params: { name: "find" } } }, discriminator: { in: "body", key: "params.name", value: "find" }, summary: "find" }),\n' +
        '  "tool-file": rest("GET", "/files/{+path}", { host: "tools", summary: "a file" }),\n  "page-home":',
    ),
  );
  const fixture = (id: string, request: object, response: object): void => writeFileSync(join(copy.root, "fixtures", `${id}.json`), JSON.stringify({ fixture_version: 1, id, request: { origin: "https://tools.bookshop.example", query: {}, headers: [], ...request }, response: { status: 200, headers: { "content-type": "application/json" }, body_kind: "json", ...response } }));
  const answer = { jsonrpc: "2.0", id: 1, result: { found: 3 } };
  fixture("tool-find", { method: "POST", path: "/mcp", discriminator: { in: "body", key: "params.name", value: "find" }, body: { kind: "json", shape: { jsonrpc: "string", id: "number", method: "string", params: { name: "string", arguments: { "q?": "string" } } } } }, { body: answer, shape: { jsonrpc: "string", id: "number", result: { found: "number" } } });
  fixture("tool-file", { method: "GET", path: "/files/{path}/{name}", discriminator: null, body: { kind: "none", shape: null } }, { body: { ok: true }, shape: { ok: "boolean" } });
  await rebuild();
  const { world: w } = await world();
  try {
    await w.signIn();
    const grants = join(w.state, "grants.txt");
    const env = { GRANTS: grants, BOOKSHOP_AXI_BASE_URL_TOOLS: w.fake.urls["https://tools.bookshop.example"] as string };
    w.fake.allowAnonymous(["tool-find", "tool-file"]);
    w.fake.handle("tool-find", (request) =>
      request.headers.authorization === "Bearer grant-2"
        ? { headers: { "content-type": "text/event-stream" }, body: `event: message\ndata: {"jsonrpc":"2.0","method":"notifications/progress"}\n\nevent: message\ndata: ${JSON.stringify(answer)}\n\n: ping\n\n` }
        : { status: 401, body: { error: "invalid_token" }, unchecked: true },
    );
    const found = await w.run(["api", "tool-find", "-p", "q=river", "--json"], { env });
    assert.equal(found.code, 0, found.stdout);
    assert.match(found.stdout, /"found": ?3/);
    assert.deepEqual(w.fake.sent("tool-find").at(-1)?.body, { jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "find", arguments: { q: "river" } } });
    assert.equal(w.fake.sent("tool-find").at(-1)?.headers.cookie, undefined, "the other host got the cookies of the site");
    assert.equal(readFileSync(grants, "utf8"), "asked\nforced\n");

    // The accepted grant is kept: the next command asks for none. A path of several segments goes out as it is.
    const file = await w.run(["api", "tool-file", "--path", "path=a b/c.txt"], { env });
    assert.equal(file.code, 0, file.stdout);
    assert.equal(w.fake.sent("tool-file")[0]?.path, "/files/a%20b/c.txt");
    assert.equal(readFileSync(grants, "utf8"), "asked\nforced\n");
  } finally {
    await w.close();
  }
});
