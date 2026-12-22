import assert from "node:assert/strict";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { openWorld, type TestWorld } from "../../../test/e2e/harness.ts";
import type { BooksState } from "./fake.ts";

/**
 * SCAFFOLD EXAMPLE tests for the example commands. Each test runs the CLI as a subprocess
 * against the fake site and asserts on what an agent would read. parity.md names these tests by
 * title as the evidence of each feature row.
 */
let world: TestWorld;
let shop: BooksState;

before(async () => {
  world = await openWorld();
  shop = world.stateOf<BooksState>("books");
  await world.signIn();
});

after(async () => {
  // Every request the CLI sent was one the page was seen sending, and the fake stayed inside the fixtures' shapes.
  assert.deepEqual(world.fake.unmatched.map((r) => `${r.method} ${r.path}`), []);
  assert.deepEqual(world.fake.problems, []);
  await world.close();
});

test("home shows who is signed in and what is there", async () => {
  const result = await world.run([]);
  assert.equal(result.code, 0, result.stdout);
  assert.match(result.stdout, /user: Sample Reader/);
  assert.match(result.stdout, /shelves\[2\]\{id,name,books\}:/);
  // The group's part of the home view comes after the site's, and the help lines are joined.
  assert.match(result.stdout, /books view <id>` for one book[\s\S]*--help` for every command/);
  assert.match(result.stdout, /count: 3 of 45 books/);
  const json = (await world.run(["--json"])).json();
  assert.equal(json.user, "Sample Reader");
  assert.equal(json.books.length, 3);
});

test("books lists the catalogue with totals and position", async () => {
  const first = await world.run(["books"]);
  assert.equal(first.code, 0, first.stdout);
  assert.match(first.stdout, /count: 30 of 45 books/);
  assert.match(first.stdout, /showing: "rows 1 to 30 of 45; this is the top, 15 below"/);
  assert.match(first.stdout, /books --offset 30` for the 15 below/);
  assert.match(first.stdout, /open: "?`[^`]*books view <id>`/);
  const rest = (await world.run(["books", "--offset", "30", "--json"])).json();
  assert.equal(rest.books.length, 15);
  assert.equal(rest.showing, "rows 31 to 45 of 45; 30 above, this is the end");
});

test("books --q searches and says so when nothing matches", async () => {
  const found = (await world.run(["books", "--q", "orchard", "--json"])).json();
  assert.ok(found.books.length >= 1);
  assert.match(found.view, /catalogue search for 'orchard'/);
  const none = await world.run(["books", "--q", "zzzz"]);
  assert.equal(none.code, 0);
  assert.match(none.stdout, /books: 0 books match 'zzzz' in the catalogue/);
});

test("a book opened from a list says where it stood and what is above and below", async () => {
  await world.run(["books", "--limit", "3"]);
  const second = (await world.run(["books", "view", "b-102", "--json"])).json();
  assert.match(second.page, /\/books\/b-102$/);
  assert.match(second.place.in, /^catalogue, in the order of the site \(`.* books list --limit 3`, read /);
  assert.equal(second.place.row, "2 of the 3 shown");
  assert.equal(second.place.above, "b-101 Mara Lindqvist: The Glass Orchard");
  assert.match(second.place.below, /^b-103 /);
  const last = (await world.run(["books", "view", "b-103", "--json"])).json();
  assert.match(last.place.below, /^not shown yet: `.* books --limit 3 --offset 3`$/);
});

test("books view shows one book, its reviews and the next moves", async () => {
  const result = await world.run(["books", "view", "b-101"]);
  assert.equal(result.code, 0, result.stdout);
  assert.match(result.stdout, /title: The Glass Orchard/);
  assert.match(result.stdout, /\.\.\. \(truncated, \d+ chars total\)/);
  assert.match(result.stdout, /books view b-101 --full` for the complete description/);
  assert.match(result.stdout, /reviews: 2 of 2 reviews/);
  assert.match(result.stdout, /books rename b-101 --title/);
  const full = (await world.run(["books", "view", "b-101", "--full", "--json"])).json();
  assert.ok(!full.description.includes("truncated"));
  const missing = await world.run(["books", "view", "b-999"]);
  assert.equal(missing.code, 1);
  assert.match(missing.stdout, /code: NOT_FOUND/);
});

test("books rename previews, applies with one request, and shows before and after with --diff", async () => {
  const reads = (): number => world.fake.sent("book-get").length;
  const readsBefore = reads();
  const preview = (await world.run(["books", "rename", "b-102", "--title", "Rivers at Dusk", "--dry-run", "--json"])).json();
  assert.equal(preview.dry_run, "nothing was sent");
  assert.equal(preview.target, "book b-102 in the catalogue");
  assert.equal(preview.would_send.request, "PATCH /api/books/b-102");
  assert.deepEqual(preview.would_send.body, { title: "Rivers at Dusk" });
  // A dry run sends nothing at all: no write and no read.
  assert.equal(world.fake.sent("book-rename").length, 0);
  assert.equal(reads(), readsBefore);

  const applied = (await world.run(["books", "rename", "b-102", "--title", "Rivers at Dusk", "--json"])).json();
  assert.equal(applied.outcome, "applied");
  assert.equal(applied.target, "book b-102 in the catalogue");
  assert.deepEqual(applied.changed, [{ what: "title", after: "Rivers at Dusk" }]);
  assert.equal(shop.books[1]?.title, "Rivers at Dusk");
  // The state after the write came from the write's own answer: one request in all.
  assert.equal(world.fake.sent("book-rename").length, 1);
  assert.equal(reads(), readsBefore);

  const diff = (await world.run(["books", "rename", "b-102", "--title", "Rivers at Dawn", "--diff", "--json"])).json();
  assert.deepEqual(diff.changed, [{ what: "title", before: "Rivers at Dusk", after: "Rivers at Dawn" }]);
  assert.equal(reads(), readsBefore + 1);
});

test("books sample downloads the file and keeps one that exists", async () => {
  const out = join(world.work, "samples");
  const first = (await world.run(["books", "sample", "b-101", "--out", out, "--json"])).json();
  assert.equal(first.result, "1 saved");
  assert.equal(first.files[0].status, "downloaded");
  const file = join(out, first.files[0].file);
  assert.equal(readFileSync(file).subarray(0, 8).toString(), "%PDF-1.4");
  assert.ok(existsSync(join(out, "manifest.json")));
  // The file host is another origin: the session cookie must not travel there.
  assert.equal(world.fake.sent("sample-file").at(-1)?.headers.cookie, undefined);
  const again = (await world.run(["books", "sample", "b-101", "--out", out, "--json"])).json();
  assert.equal(again.result, "all 1 already downloaded (no-op)");
  assert.equal(world.fake.sent("sample-file").length, 1);
});

test("the other request styles reach the site: form and multipart", async () => {
  const form = (await world.run(["api", "newsletter-set", "-p", "subscribed=true", "--json"])).json();
  assert.equal(form.answer.subscribed, true);
  assert.equal(shop.newsletter, true);

  const image = join(world.work, "cover.png");
  writeFileSync(image, Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=", "base64"));
  const upload = (await world.run(["api", "cover-upload", "--path", "id=b-103", "-p", "caption=Front", "--file", `cover=${image}`, "--json"])).json();
  assert.equal(upload.answer.id, "b-103");
  assert.deepEqual(shop.covers, [{ book: "b-103", caption: "Front", bytes: 68 }]);
});

test("a signed-out session is reported as AUTH_REQUIRED with the way back in", async () => {
  await world.run(["auth", "logout"]);
  const result = await world.run(["books"]);
  assert.equal(result.code, 1);
  assert.match(result.stdout, /code: AUTH_REQUIRED/);
  assert.match(result.stdout, /auth import/);
  await world.signIn();
});
