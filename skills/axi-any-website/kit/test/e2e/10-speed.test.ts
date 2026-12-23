import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { BOOKS, copyOf, dropCopy, edit, openWorld, runIn, sessionOf, siteKit, theProject, type Project, type TestWorld } from "./support.ts";

/**
 * What makes a generated CLI fast, checked on a copy of the project whose reads declare `cache`
 * the way an author would: a read inside its time costs no request and says how old it is,
 * `--fresh` and every command that must know the present ask the site, a write empties the
 * store, an older answer is asked for conditionally, the TLS hello fits in one packet, and the
 * modules are compiled once.
 */
let copy: Project;
let world: TestWorld;
const run = (...args: string[]) => world.run(args);
const sent = (id: string): number => world.fake.sent(id).length;
const responses = (): string => join(world.state, "cache", "responses");

before(async () => {
  copy = copyOf(theProject());
  edit(join(copy.root, BOOKS, "api.ts"), (text) =>
    text
      .replace('"books-list": rest("GET", "/api/books", { ', '"books-list": rest("GET", "/api/books", { cache: 60, ')
      // Kept for conditional requests only: the site is asked every time, and may answer "unchanged".
      .replace('"book-get": rest("GET", "/api/books/{id}", { ', '"book-get": rest("GET", "/api/books/{id}", { cache: 0, '),
  );
  edit(join(copy.root, "src", "api.ts"), (text) => text.replace('me: rest("GET", "/api/me", { ', 'me: rest("GET", "/api/me", { cache: 60, '));
  // The fake site names the version of a book it sends, and answers 304 to a request that already holds that version.
  edit(join(copy.root, BOOKS, "fake.ts"), (text) =>
    text.replace(
      "    return book ? { body: { ...book } } : missing;",
      '    if (!book) return missing;\n    const etag = `"v-${book.title.length}-${book.title.replace(/[^a-z]/gi, "")}"`;\n    if (request.headers["if-none-match"] === etag) return { status: 304, headers: { etag }, body: "", unchecked: true };\n    return { headers: { etag }, body: { ...book } };',
    ),
  );
  // A command that stamps its view after its first answer, and reads one kept answer and one of the site.
  edit(join(copy.root, BOOKS, "commands.ts"), (text) =>
    text
      .replace(
        "const books: Group = {",
        `const beside: Command = {
  spec: { path: "books beside", summary: "One book next to the list", examples: [\`\${BIN} books beside\`] },
  run: async () => {
    const answer = dict(await api.call("books-list", { query: { limit: 30, offset: 0 } }));
    const early = asOf(undefined, "with a note");
    const book = dict(await api.call("book-get", { path: { id: "b-104" } }));
    return { as_of: early, title: str(book.title), listed: dicts(answer.items).length };
  },
};

const books: Group = {`,
      )
      .replace("import {\n  count,", "import {\n  asOf,\n  count,")
      .replace("subcommands: { list,", "subcommands: { beside, list,"),
  );
  const built = await runIn(copy, "npm", ["run", "build"]);
  assert.equal(built.code, 0, built.stdout + built.stderr);
  world = await openWorld(copy.root);
  await world.signIn();
});

after(async () => {
  assert.deepEqual(world.fake.unmatched.map((r) => `${r.method} ${r.path}`), []);
  assert.deepEqual(world.fake.problems, []);
  await world.close();
  dropCopy(copy);
});

test("a read that declares cache is answered from disk inside its time, says how old it is, and --fresh asks the site again", async () => {
  const first = await run("books", "list", "--json");
  assert.equal(first.code, 0, first.stdout);
  assert.equal(sent("books-list"), 1);
  assert.match(first.json().as_of, /^\d{4}-\d\d-\d\d \d\d:\d\d UTC$/);
  assert.ok(readdirSync(responses()).length >= 1);
  assert.equal(readdirSync(responses()).every((name) => (statSync(join(responses(), name)).mode & 0o077) === 0), true, "a kept answer is readable by others");

  // The site changes behind the tool's back: the kept answer is still what the next run shows, and it says so.
  const before = world.site.books[0]!.title;
  world.site.books[0]!.title = "Renamed Elsewhere";
  const second = await run("books", "list", "--json");
  assert.equal(sent("books-list"), 1, "the second read inside the cache time sent a request");
  assert.match(second.json().as_of, /^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d UTC, kept by this tool for \d+ s \(add --fresh to ask the site again\)$/);
  assert.deepEqual(second.json().books, first.json().books);
  assert.match((await run("books", "list")).stdout, /kept by this tool for \d+ s/);

  // Another request of the same operation is another answer.
  assert.equal((await run("books", "list", "--limit", "5")).code, 0);
  assert.equal(sent("books-list"), 2);

  const fresh = await run("books", "list", "--fresh", "--json");
  assert.equal(sent("books-list"), 3);
  // The same through the environment, for a caller that cannot change the arguments (a live check).
  assert.equal((await world.run(["books", "list"], { env: { BOOKSHOP_AXI_FRESH: "1" } })).code, 0);
  assert.equal(sent("books-list"), 4);
  assert.equal((await run("books", "list")).code, 0);
  assert.equal(sent("books-list"), 4);
  assert.match(fresh.json().as_of, /^\d{4}-\d\d-\d\d \d\d:\d\d UTC$/);
  assert.equal(fresh.json().books[0].title, "Renamed Elsewhere");
  // What --fresh read is what the next plain run shows.
  assert.equal((await run("books", "list", "--json")).json().books[0].title, "Renamed Elsewhere");
  assert.equal(sent("books-list"), 4);
  world.site.books[0]!.title = before;
});

test("a view of which only a part was kept is as old as what the site answered now, and names the kept part", async () => {
  await run("books", "list", "--fresh");
  const mixed = await run("books", "beside", "--json");
  assert.equal(mixed.code, 0, mixed.stdout);
  assert.match(mixed.json().as_of, /^\d{4}-\d\d-\d\d \d\d:\d\d UTC, except books-list, kept by this tool for \d+ s \(--fresh asks for it again\), with a note$/);
  assert.match((await run("books", "beside", "--fresh", "--json")).json().as_of, /^\d{4}-\d\d-\d\d \d\d:\d\d UTC, with a note$/);
});

test("the home view is assembled from kept answers too, says so, and `--fresh` alone asks again", async () => {
  await run("books", "list", "--limit", "3", "--fresh");
  const asked = sent("books-list");
  const home = await run();
  assert.equal(home.code, 0, home.stdout);
  assert.equal(sent("books-list"), asked, "the home view asked for a list it had");
  // The other parts were asked for just now: the kept one is named, the rest is not called old.
  assert.match(home.stdout, /as_of: "\d{4}-\d\d-\d\d \d\d:\d\d UTC, except books-list, kept by this tool for \d+ s \(--fresh asks for it again\)"/);
  const fresh = await run("--fresh");
  assert.equal(fresh.code, 0, fresh.stdout);
  assert.equal(sent("books-list"), asked + 1);
  assert.doesNotMatch(fresh.stdout, /kept by this tool/);
  const json = await run("--fresh", "--json");
  assert.equal(json.code, 0);
  assert.equal(sent("books-list"), asked + 2);
  assert.equal(typeof json.json().user, "string");
});

test("an older answer is asked for conditionally: the site says 'unchanged' and sends no body, or sends the new one", async () => {
  const first = await run("books", "view", "b-102", "--json");
  assert.equal(first.code, 0, first.stdout);
  assert.equal(world.fake.sent("book-get").at(-1)?.headers["if-none-match"], undefined);
  const again = await run("books", "view", "b-102", "--json");
  const request = world.fake.sent("book-get").at(-1);
  assert.match(String(request?.headers["if-none-match"]), /^"v-\d+-/);
  assert.deepEqual(again.json().book, first.json().book);
  // The site confirmed it just now: this is not a kept answer.
  assert.doesNotMatch(JSON.stringify(again.json()), /kept by this tool/);
  // The book changes: the same conditional request gets the new version, which replaces the stored one.
  const book = world.site.books.find((b) => b.id === "b-102")!;
  const before = book.title;
  book.title = "Second Edition";
  assert.equal((await run("books", "view", "b-102", "--json")).json().book.title, "Second Edition");
  book.title = before;
  assert.equal((await run("books", "view", "b-102", "--json")).json().book.title, before);
});

test("a write never decides on a kept answer, and empties the store", async () => {
  await run("books", "list", "--fresh");
  await run("books", "view", "b-103");
  assert.ok(readdirSync(responses()).length >= 2);
  const listed = sent("books-list");
  const renamed = await run("books", "rename", "b-103", "--title", "A Newer Title", "--json");
  assert.equal(renamed.code, 0, renamed.stdout);
  assert.equal(renamed.json().outcome, "applied");
  assert.equal(existsSync(responses()) ? readdirSync(responses()).filter((name) => name.endsWith(".json")).length <= 1 : true, true, "kept answers survived a write");
  // The list is asked for again, and shows the new title.
  const list = await run("books", "list", "--json");
  assert.equal(sent("books-list"), listed + 1);
  assert.ok(list.json().books.some((b: { title: string }) => b.title === "A Newer Title"));
  assert.doesNotMatch(list.json().as_of, /kept by this tool/);
  // A dry run sends no write: the store stays.
  await run("books", "rename", "b-103", "--title", "Unused", "--dry-run");
  assert.equal((await run("books", "list", "--json")).code, 0);
  assert.equal(sent("books-list"), listed + 1);
});

test("the commands whose point is the present never answer from the store: auth status, doctor, api", async () => {
  // The home view keeps `me` only when it has to ask who is signed in; ask through the API to be sure it is kept.
  const direct = await run("api", "me", "--json");
  assert.equal(direct.code, 0, direct.stdout);
  const asked = sent("me");
  for (let i = 0; i < 2; i++) assert.equal((await run("auth", "status", "--json")).json().session, "valid");
  assert.equal(sent("me"), asked + 2);
  assert.equal((await run("api", "me")).code, 0);
  assert.equal(sent("me"), asked + 3);
  const before = sent("books-list");
  assert.equal((await run("doctor", "--json")).code, 0);
  assert.ok(sent("books-list") > before, "doctor compared a kept answer with the contract instead of the site's");
  // A session the site no longer accepts is reported as expired, whatever was kept from when it worked.
  world.fake.override("me", { status: 401, body: {} });
  try {
    assert.equal((await run("auth", "status", "--json")).json().session, "expired");
  } finally {
    world.fake.restore();
  }
});

test("signing out and signing in empty the store", async () => {
  await run("books", "list", "--fresh");
  assert.ok(readdirSync(responses()).length >= 1);
  assert.equal((await run("auth", "logout")).code, 0);
  assert.equal(existsSync(responses()), false);
  await world.signIn();
  await run("books", "list");
  assert.ok(readdirSync(responses()).length >= 1);
  // Importing a session again (the same one, or another account's) starts from nothing kept.
  await world.signIn();
  assert.equal(existsSync(responses()), false);
});

test("the usage skill tells the reader about kept answers only when a read declares cache, and cache on a write is refused", { timeout: 120_000 }, async () => {
  edit(join(copy.root, BOOKS, "skill.ts"), (text) => text.replaceAll("bookshop-axi", "__BIN__"));
  assert.equal((await runIn(copy, "npm", ["run", "build:skills"])).code, 0);
  const skill = readFileSync(join(copy.root, "skills", "bookshop-axi", "SKILL.md"), "utf8");
  assert.match(skill, /Some answers are kept for up to 60 s and used again: `as_of` then says "kept by this tool for N s" of the whole answer, or names the part of it that is kept, and `--fresh` on any command asks Bookshop again\. A command that changes something always asks/);
  assert.doesNotMatch(skill, /__BIN__/, "a group's text names the command by its placeholder");
  assert.doesNotMatch(readFileSync(join(theProject().root, "skills", "bookshop-axi", "SKILL.md"), "utf8"), /Some answers are kept/);
  assert.match((await run("books", "list", "--help")).stdout, /--fresh/);
  assert.match((await run("--help")).stdout, /"--fresh": Ask the site again/);

  const other = copyOf(theProject());
  try {
    edit(join(other.root, BOOKS, "api.ts"), (text) => text.replace('"book-rename": rest("PATCH", "/api/books/{id}", { ', '"book-rename": rest("PATCH", "/api/books/{id}", { cache: 30, '));
    const refused = await siteKit(other, ["verify-skill"]);
    assert.notEqual(refused.code, 0);
    assert.match(refused.stdout + refused.stderr, /operation book-rename: `cache` is a number of seconds, for a read/);
  } finally {
    dropCopy(other);
  }
});

test("a tool with more than 80 commands names them in its skill, and has flags and summaries in commands.md next to it", { timeout: 120_000 }, async () => {
  const large = copyOf(theProject());
  const group = join("src", "features", "shelves");
  try {
    mkdirSync(join(large.root, group), { recursive: true });
    writeFileSync(
      join(large.root, group, "commands.ts"),
      `import { defineHandOver, defineWrite, type Command, type Group } from "axi-site-kit";
import { api } from "../books/api.ts";
const spec = (name: string) => ({ path: \`shelves \${name}\`, summary: name, examples: [\`bookshop-axi shelves \${name}\`] });
const steps = [{ says: "clear it", operation: "newsletter-set", input: {} }];
const clear = defineWrite(api, { spec: spec("clear"), noDiff: "a cleared shelf has no state", plan: async () => ({ target: "a shelf", effect: "empty", operation: "newsletter-set", input: {}, done: "cleared" }) });
const paint = defineHandOver({ spec: spec("paint"), prepares: { says: "clears the shelf", api, plan: async () => ({ target: "a shelf", steps }) }, plan: async () => ({ because: "not painted", page: "https://bookshop.example", steps: ["Paint"] }) });
const command = (n: number): Command => ({ spec: { path: \`shelves s\${n}\`, summary: \`Shelf number \${n}\`, flags: [{ name: "wide", type: "boolean", desc: "Wide" }], examples: [\`bookshop-axi shelves s\${n}\`] }, run: async () => ({}) });
const group: Group = { name: "shelves", summary: "The shop's shelves", subcommands: { clear, paint, ...Object.fromEntries(Array.from({ length: 81 }, (_, i) => [\`s\${i + 1}\`, command(i + 1)])) } };
export default group;
`,
    );
    const made = await siteKit(large, ["skill"]);
    assert.equal(made.code, 0, made.stdout + made.stderr);
    assert.match(made.stdout, /commands\.md/);
    const skill = readFileSync(join(large.root, "skills", "bookshop-axi", "SKILL.md"), "utf8");
    const commands = readFileSync(join(large.root, "skills", "bookshop-axi", "commands.md"), "utf8");
    assert.match(skill, /in `commands\.md`, next to this file/);
    assert.match(skill, /\| `bookshop-axi shelves` \| `s1`, `s2`, .*`s81` \| The shop's shelves \|/);
    assert.doesNotMatch(skill, /Shelf number 7/);
    // What lacks a flag that both files promise for every change is named in both; what a hand-over does first too.
    for (const text of [skill, commands]) assert.match(text, /`--diff` \(read the item before and after\); `bookshop-axi shelves clear`, `bookshop-axi api` have no `--diff`\./);
    assert.match(commands, /\| `bookshop-axi shelves paint` \| yes: it clears the shelf, then prints the steps for a browser \|/);
    // What a feature group says of itself moves along, to the group's part of the file.
    const heading = /heading: "([^"]+)"/.exec(readFileSync(join(large.root, BOOKS, "skill.ts"), "utf8"))?.[1] ?? "";
    assert.ok(heading && commands.includes(`### ${heading}\n`) && !skill.includes(heading), heading);
    assert.match(commands, /\| `bookshop-axi shelves s7 \[--wide\]` \| no \| Shelf number 7 \|/);
    assert.match(commands, /\| `bookshop-axi books rename <id> [^|]*` \| yes \|/);
    assert.equal((await siteKit(large, ["skill", "--check"])).code, 0);
    const verified = await siteKit(large, ["verify-skill"]);
    assert.equal(verified.code, 0, verified.stdout);
    // The file is part of the skill: without a command in it, the check fails.
    edit(join(large.root, "skills", "bookshop-axi", "commands.md"), (text) => text.replaceAll("bookshop-axi shelves s7 ", "bookshop-axi shelves s8 "));
    assert.match((await siteKit(large, ["verify-skill"])).stdout, /never shows `bookshop-axi shelves s7`/);
  } finally {
    dropCopy(large);
  }
});

test("the TLS hello fits in one packet; `tlsGroups: \"auto\"` gives back Node's own", { timeout: 180_000 }, async () => {
  // A listener that counts the bytes of the first thing a client says (the TLS hello) and hangs up.
  const flights: number[] = [];
  const server = createServer((socket) => {
    socket.once("data", (data) => {
      flights.push(data.length);
      socket.destroy();
    });
    socket.on("error", () => undefined);
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const origin = `https://127.0.0.1:${(server.address() as { port: number }).port}`;
  const hello = async (project: Project): Promise<number> => {
    flights.length = 0;
    const state = mkdtempSync(join(tmpdir(), "site-kit-e2e-tls-"));
    try {
      // A session for that address, so that the read is sent at all.
      const session = await sessionOf(project.root);
      mkdirSync(state, { recursive: true });
      writeFileSync(join(state, "session.json"), JSON.stringify({ origin, via: "import", cookies: { sid: session.sid, csrf: session.csrf }, tokens: {}, savedAt: new Date().toISOString() }));
      const result = await runIn(project, process.execPath, [join(project.root, "dist", "bin", "bookshop-axi.js"), "books", "list", "--json"], { BOOKSHOP_AXI_HOME: state, BOOKSHOP_AXI_BASE_URL: origin });
      assert.equal(result.json().code, "NETWORK_ERROR", result.stdout);
      assert.ok(flights.length >= 1, "no TLS hello arrived");
      return Math.max(...flights);
    } finally {
      rmSync(state, { recursive: true, force: true });
    }
  };
  try {
    // One packet carries about 1400 bytes; a hello with a post-quantum key share is about 1600.
    const small = await hello(copy);
    assert.ok(small < 700, `the TLS hello is ${small} bytes`);
    const [major = 0, minor = 0] = process.versions.openssl.split(".").map(Number);
    if (major > 3 || (major === 3 && minor >= 5)) {
      const other = copyOf(theProject());
      try {
        edit(join(other.root, "src", "site.ts"), (text) => text.replace("  hooks: {", '  http: { tlsGroups: "auto" },\n  hooks: {'));
        assert.equal((await runIn(other, "npm", ["run", "build"])).code, 0);
        const large = await hello(other);
        assert.ok(large > 1200, `with Node's own groups the hello is ${large} bytes: the setting no longer decides its size`);
      } finally {
        dropCopy(other);
      }
    }
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});

test("the modules are compiled once: a run turns on Node's compile cache, the --version fast path does not load them at all", async () => {
  // Node keeps the cache under the temp folder unless told otherwise; a temp folder of the test's own shows who filled it.
  const tmp = mkdtempSync(join(tmpdir(), "site-kit-e2e-compile-"));
  const cache = join(tmp, "node-compile-cache");
  const entries = (): number => (existsSync(cache) ? readdirSync(cache, { recursive: true }).length : 0);
  try {
    const version = await world.run(["--version"], { env: { TMPDIR: tmp } });
    assert.equal(version.code, 0);
    assert.equal(entries(), 0, "the --version fast path loaded modules");
    assert.equal((await world.run(["books", "--help"], { env: { TMPDIR: tmp, NODE_DISABLE_COMPILE_CACHE: "1" } })).code, 0);
    assert.equal(entries(), 0, "NODE_DISABLE_COMPILE_CACHE=1 did not turn the cache off");
    assert.equal((await world.run(["books", "--help"], { env: { TMPDIR: tmp } })).code, 0);
    assert.ok(entries() > 5, `the compile cache holds ${entries()} entries after a run`);
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
});
