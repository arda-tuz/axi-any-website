import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { decode } from "@toon-format/toon";
import { openWorld, SITE, theProject, type TestWorld } from "./support.ts";

let world: TestWorld;
const run = (...args: string[]) => world.run(args);

before(async () => {
  world = await openWorld();
});

after(async () => {
  assert.deepEqual(world.fake.unmatched.map((r) => `${r.method} ${r.path}`), []);
  assert.deepEqual(world.fake.problems, []);
  await world.close();
});

test("--version prints the version and nothing else", async () => {
  const version = (JSON.parse(readFileSync(join(theProject().root, "package.json"), "utf8")) as { version: string }).version;
  for (const flag of ["--version", "-v"]) {
    const result = await run(flag);
    assert.equal(result.code, 0);
    assert.equal(result.stdout, `${version}\n`);
  }
});

test("--version stays near the cost of starting node at all", () => {
  // The floor, measured the way the AXI skill describes: the cheapest thing node can do.
  const time = (args: string[]): number => {
    const started = process.hrtime.bigint();
    execFileSync(process.execPath, args, { stdio: "ignore", env: world.env });
    return Number(process.hrtime.bigint() - started) / 1e6;
  };
  // In turn, so that a machine that is busy for a moment is so for all three; the best of each counts.
  const kinds = [["-e", "console.log(1)"], [world.cli, "--version"], [world.cli, "--help"]];
  const rounds = Array.from({ length: 9 }, () => kinds.map(time));
  const [floor, version, help] = kinds.map((_, i) => Math.min(...rounds.map((round) => round[i] as number))) as [number, number, number];
  assert.ok(version < floor * 2 + 40, `--version took ${version.toFixed(0)} ms; the node floor is ${floor.toFixed(0)} ms`);
  // The fast path must really skip the command graph: the full CLI costs visibly more.
  assert.ok(version < help, `--version (${version.toFixed(0)} ms) is not cheaper than --help (${help.toFixed(0)} ms)`);
});

test("home view without a session says so, in TOON and in JSON", async () => {
  const toon = await run();
  assert.equal(toon.code, 0);
  const parsed = decode(toon.stdout) as Record<string, unknown>;
  assert.equal(parsed.session, "not signed in");
  assert.match(String(parsed.description), /Agent-facing CLI for Bookshop/);
  assert.match(toon.stdout, /auth import --file <file>/);
  const json = await run("--json");
  assert.equal(json.code, 0);
  const document = json.json();
  assert.equal(document.session, "not signed in");
  assert.ok(typeof document.bin === "string" && typeof document.description === "string");
  assert.equal(world.fake.requests.length, 0, "a home view without a session must not send anything");
});

test("help needs no session and lists every command by kind", async () => {
  const top = await run("--help");
  assert.equal(top.code, 0);
  const parsed = decode(top.stdout) as Record<string, Record<string, string>>;
  assert.deepEqual(Object.keys(parsed.read ?? {}), ["books", "coverage"]);
  assert.deepEqual(Object.keys(parsed.setup ?? {}), ["auth", "config", "doctor", "discover", "setup", "update"]);
  const group = await run("books", "--help");
  assert.equal(group.code, 0);
  for (const sub of ["list", "view", "rename", "sample"]) assert.match(group.stdout, new RegExp(`\\b${sub}\\b`));
  const command = await run("books", "rename", "--help");
  assert.equal(command.code, 0);
  assert.match(command.stdout, /usage: "bookshop-axi books rename <id> --title <text> \[flags\]"/);
  assert.match(command.stdout, /"--title <text>": The new title/);
  assert.match(command.stdout, /"--dry-run":/);
  assert.match(command.stdout, /examples\[2\]:/);
  assert.equal(world.fake.requests.length, 0);
});

test("home view with a session is live content, valid TOON and one valid JSON document", async () => {
  await world.signIn();
  const toon = await run();
  assert.equal(toon.code, 0, toon.stdout);
  const parsed = decode(toon.stdout) as Record<string, unknown>;
  assert.equal(parsed.user, "Sample Reader");
  assert.equal(parsed.count, "3 of 45 books");
  assert.equal((parsed.books as unknown[]).length, 3);
  assert.match(String(parsed.as_of), /^\d{4}-\d{2}-\d{2} \d{2}:\d{2} UTC$/);
  assert.ok((parsed.help as string[]).some((line) => line.includes("bookshop-axi books")));

  const json = await run("--json");
  const document = json.json();
  assert.deepEqual(Object.keys(document).slice(0, 2), ["bin", "description"]);
  assert.equal(document.user, parsed.user);
  assert.deepEqual(document.shelves, parsed.shelves);
});

test("a list says how many there are and where its rows are", async () => {
  const first = (await run("books", "--json")).json();
  assert.equal(first.view, "catalogue, in the order of the site");
  assert.equal(first.count, "30 of 45 books");
  assert.equal(first.showing, "rows 1 to 30 of 45; this is the top, 15 below");
  assert.equal(first.books.length, 30);
  assert.equal(first.page, "https://bookshop.example/books");
  assert.equal(first.open, "`bookshop-axi books view <id>`");
  assert.equal(first.help[0], "Run `bookshop-axi books --offset 30` for the 15 below");

  const middle = (await run("books", "--limit", "10", "--offset", "20", "--json")).json();
  assert.equal(middle.showing, "rows 21 to 30 of 45; 20 above, 15 below");
  assert.equal(middle.help[0], "Run `bookshop-axi books --limit 10 --offset 30` for the 15 below");

  const end = (await run("books", "--offset", "30", "--json")).json();
  assert.equal(end.count, "15 of 45 books");
  assert.equal(end.showing, "rows 31 to 45 of 45; 30 above, this is the end");
  assert.deepEqual(end.help.filter((line: string) => /rows above|below/.test(line)), ["Run `bookshop-axi books` for the rows above"]);

  const whole = (await run("books", "--q", "glass", "--json")).json();
  assert.match(whole.showing, /^all \d+ rows?: this is the whole list$/);

  const past = (await run("books", "--offset", "90", "--json")).json();
  assert.equal(past.showing, "nothing: row 91 is past the end of the 45 rows");
  assert.equal(past.books, "0 books at this position");
});

test("an empty result is a definitive answer with its scope, not an error", async () => {
  const none = await run("books", "--q", "zzzz");
  assert.equal(none.code, 0);
  assert.match(none.stdout, /^books: 0 books match 'zzzz' in the catalogue$/m);
  assert.doesNotMatch(none.stdout, /^count:/m);
  assert.equal(none.stderr, "");
});

test("long text is cut with its real size and the command that prints all of it", async () => {
  const cut = (await run("books", "view", "b-101", "--json")).json();
  assert.match(cut.description, /\n\.\.\. \(truncated, 559 chars total\)$/);
  assert.ok(cut.description.length < 320);
  assert.deepEqual(cut.help, ["Run `bookshop-axi books view b-101 --full` for the complete description (559 chars)"]);
  const full = (await run("books", "view", "b-101", "--full", "--json")).json();
  assert.equal(full.description.length, 559);
  assert.equal(full.help, undefined);
});

test("a detail view carries the next moves as ready commands", async () => {
  const book = (await run("books", "view", "b-102", "--json")).json();
  assert.equal(book.view, "book b-102");
  assert.deepEqual(book.actions, [
    { action: "rename", command: 'bookshop-axi books rename b-102 --title "<new title>"' },
    { action: "download the sample", command: "bookshop-axi books sample b-102 --out <folder>" },
  ]);
  world.site.books[2]!.sample_url = null as unknown as string;
  const without = (await run("books", "view", "b-103", "--json")).json();
  assert.deepEqual(without.unavailable, ["download the sample: this book has none"]);
  assert.equal(without.actions.length, 1);
});

test("an unknown flag is refused with exit 2 and the valid flags inline", async () => {
  const before = world.fake.requests.length;
  const result = await run("books", "list", "--sort", "title");
  assert.equal(result.code, 2);
  assert.match(result.stdout, /error: unknown flag --sort for `books list`/);
  assert.match(result.stdout, /code: VALIDATION_ERROR/);
  assert.match(result.stdout, /valid flags for `books list`: --q, --limit, --offset, --json/);
  assert.equal(world.fake.requests.length, before, "a usage mistake must not reach the site");
  const json = await run("books", "list", "--sort", "title", "--json");
  assert.equal(json.code, 2);
  assert.equal(json.json().code, "VALIDATION_ERROR");
});

test("a flag the command spells differently gets the hint to the right one", async () => {
  const result = await run("books", "--search", "river");
  assert.equal(result.code, 2);
  assert.match(result.stdout, /Use --q <text> to search the catalogue/);
});

test("usage mistakes name what is wrong, with what was typed", async () => {
  const badInt = await run("books", "--limit", "many");
  assert.equal(badInt.code, 2);
  assert.match(badInt.stdout, /--limit expects a whole number, got \\?"many\\?"/);
  const badFlag = await run("books", "--Sort_By", "title");
  assert.equal(badFlag.code, 2);
  assert.match(badFlag.stdout, /unknown flag --Sort_By for `books list`/);
  const noId = await run("books", "view");
  assert.equal(noId.code, 2);
  assert.match(noId.stdout, /<id>/);
  const unknown = await run("bookz");
  assert.equal(unknown.code, 2);
  assert.match(unknown.stdout, /error: "?unknown command: bookz"?/);
  assert.match(unknown.stdout, /commands: books, auth, config, api, coverage, doctor, discover, setup, update/);
  // The way to the right command is in the answer to the wrong one, and in the home view: nobody has to ask for help first.
  assert.match(unknown.stdout, /commands:\n\s+books: .*list \(default\), view <id>, rename <id> --title <text>/);
  const home = await run();
  assert.match(home.stdout, /\n\s*books: .*view <id>/);
  const help = await run("books", "--help");
  assert.match(help.stdout, /usage\[\d+\]:[^]*bookshop-axi books rename <id> --title <text>/);
  const sub = await run("books", "burn");
  assert.match(sub.stdout, /bookshop-axi books view <id>/);
  assert.equal(sub.code, 2);
  assert.match(sub.stdout, /has no such subcommand: burn/);
  assert.match(sub.stdout, /code: VALIDATION_ERROR/);
});

test("an item that does not exist is NOT_FOUND, exit 1", async () => {
  const result = await run("books", "view", "b-999");
  assert.equal(result.code, 1);
  assert.match(result.stdout, /code: NOT_FOUND/);
  assert.match(result.stdout, /retry: /);
  assert.match(result.stdout, /there is no book with this id/);
});

test("the api escape hatch lists the operations and shows a request without sending it", async () => {
  const list = (await run("api", "--list", "--json")).json();
  assert.equal(list.operations.length, 11);
  assert.deepEqual(list.operations.find((o: { operation: string }) => o.operation === "shelf-list").sends, "POST /api/rpc [body method=shelf.list]");
  const before = world.fake.requests.length;
  const planned = (await run("api", "book-reviews", "-p", "bookId=b-101", "-p", "first=2", "--dry-run", "--json")).json();
  assert.equal(planned.would_send.request, "POST /graphql");
  assert.equal(planned.would_send.body.operationName, "BookReviews");
  assert.deepEqual(planned.would_send.body.variables, { bookId: "b-101", first: 2 });
  assert.equal(world.fake.requests.length, before);
  const raw = (await run("api", "shelf-list", "--json")).json();
  assert.equal(raw.answer.shelves.length, 2);
  assert.equal(SITE.bin, "bookshop-axi");
});

test("the send log records what went out as the names and shapes verify-params compares", async () => {
  const log = join(world.work, "sent.jsonl");
  const result = await world.run(["books", "--q", "orchard", "--limit", "2"], { env: { BOOKSHOP_AXI_SEND_LOG: log } });
  assert.equal(result.code, 0, result.stdout);
  const text = readFileSync(log, "utf8");
  const lines = text.trim().split("\n").map((line) => JSON.parse(line));
  assert.equal(lines.length, 1);
  assert.equal(lines[0].operation, "books-list");
  assert.equal(lines[0].method, "GET");
  assert.equal(lines[0].template, "/api/books");
  assert.deepEqual(lines[0].query, { limit: "string", offset: "string", q: "string" });
  assert.ok(readdirSync(world.work).includes("sent.jsonl"));
});
