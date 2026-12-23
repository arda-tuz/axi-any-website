import assert from "node:assert/strict";
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { decode } from "@toon-format/toon";
import { BOOKS, copyOf, dropCopy, edit, problemsOf, runIn, siteKit, theProject, type Project } from "./support.ts";

/**
 * Feature groups: one folder per top-level command, found by scanning `src/features/`. These
 * tests give a copy of the project a second group, written the way a builder would write it,
 * and then do what several builders do at once: each runs its own group's check in the same
 * checkout at the same time. Then the whole is checked, a half-written neighbour is planted, and
 * the example group is deleted.
 */
let copy: Project;
const NOTES = join("src", "features", "notes");
const file = (...parts: string[]): string => join(copy.root, ...parts);
const group = (name: string) => runIn(copy, "npm", ["run", "test:group", "--", name]);
const cli = (...args: string[]) => runIn(copy, process.execPath, [file("dist", "bin", "bookshop-axi.js"), ...args]);

const FILES: Record<string, string> = {
  "api.ts": `import { defineApi, rest } from "axi-site-kit";
import { site } from "../../site.ts";

export const operations = {
  "notes-list": rest("GET", "/api/notes", { requires: ["notes[].text:string"], summary: "the reader's notes" }),
  "note-add": rest("POST", "/api/notes", { summary: "add a note" }),
};

export const api = defineApi(site, operations);
`,
  // A group may be one command instead of a group of subcommands: the default export is named like the folder.
  "commands.ts": `import { defineWrite, dict, dicts, flagString, str, usage, type Group, type Command } from "axi-site-kit";
import { api } from "./api.ts";

const list: Command = {
  spec: { path: "notes list", summary: "List the reader's notes", examples: ["bookshop-axi notes"], screen: "list" },
  run: async () => {
    const notes = dicts(dict(await api.call("notes-list")).notes);
    return { page: "https://bookshop.example/notes", open: "nothing: a note has no page of its own", notes: notes.length ? notes.map((note) => ({ id: str(note.id), text: str(note.text) })) : "0 notes" };
  },
};

const add = defineWrite(api, {
  spec: { path: "notes add", summary: "Add a note", flags: [{ name: "text", type: "string", value: "<text>", desc: "The note" }], examples: ['bookshop-axi notes add --text "read this"'] },
  noDiff: "a note that is added was not there before",
  plan: async (parsed) => {
    const text = flagString(parsed, "text");
    if (!text) usage("\`notes add\` needs --text <text>", []);
    return { target: "the notes of the signed-in account", effect: "a note is added", operation: "note-add", input: { body: { text } }, sets: { text }, after: (answer) => ({ text: str(dict(answer).text) }), done: "added the note" };
  },
});

const notes: Group = { name: "notes", summary: "The reader's notes", subcommands: { list, add }, fallback: "list" };
export default notes;
`,
  "fake.ts": `import type { Fake } from "axi-site-kit/testing";

export interface NotesState {
  notes: Array<{ id: string; text: string }>;
}

export default function install(fake: Fake): NotesState {
  const state: NotesState = { notes: [{ id: "n-1", text: "start with the orchard" }] };
  fake.handle("notes-list", () => ({ body: { notes: state.notes } }));
  fake.handle("note-add", (request) => {
    const note = { id: \`n-\${state.notes.length + 1}\`, text: String((request.body as { text?: unknown }).text) };
    state.notes.push(note);
    return { body: note };
  });
  return state;
}
`,
  "notes.test.ts": `import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { openWorld, type TestWorld } from "../../../test/e2e/harness.ts";
import type { NotesState } from "./fake.ts";

let world: TestWorld;

before(async () => {
  world = await openWorld();
  await world.signIn();
});

after(async () => {
  assert.deepEqual(world.fake.unmatched.map((r) => \`\${r.method} \${r.path}\`), []);
  assert.deepEqual(world.fake.problems, []);
  await world.close();
});

test("notes lists the reader's notes and adds one", async () => {
  // Slow enough that two groups' runs overlap for certain.
  for (let i = 0; i < 6; i++) assert.match((await world.run(["notes"])).stdout, /start with the orchard/);
  const added = (await world.run(["notes", "add", "--text", "then the rivers", "--json"])).json();
  assert.equal(added.outcome, "applied");
  assert.equal(world.stateOf<NotesState>("notes").notes.length, 2);
});
`,
  "parity.md": `# notes

| ID | Feature | Where on the page | Command | Status | Evidence |
|---|---|---|---|---|---|
| notes-list | Read the notes | Account page, the "Notes" tab | \`bookshop-axi notes\` | built: no-live-instance | fixtures: notes-list; test: "notes lists the reader's notes and adds one" |
| notes-add | Add a note | Account page, the "Notes" tab, the text box | \`bookshop-axi notes add --text <text>\` | built: no-live-instance | fixtures: note-add; test: "notes lists the reader's notes and adds one" |
`,
};

const fixture = (id: string, method: string, body: { kind: string; shape: unknown }, answer: unknown, shape: unknown, effect: string): string =>
  JSON.stringify({
    fixture_version: 1,
    id,
    request: { method, origin: "https://bookshop.example", path: "/api/notes", query: {}, discriminator: null, headers: method === "GET" ? ["accept", "cookie"] : ["accept", "content-type", "cookie", "x-csrf-token"], effect, body },
    response: { status: 200, headers: { "content-type": "application/json" }, body_kind: "json", body: answer, shape },
  });

function writeNotes(): void {
  mkdirSync(file(NOTES, "fixtures"), { recursive: true });
  for (const [name, text] of Object.entries(FILES)) writeFileSync(file(NOTES, name), text);
  writeFileSync(file(NOTES, "fixtures", "notes-list.json"), fixture("notes-list", "GET", { kind: "none", shape: null }, { notes: [{ id: "n-1", text: "a note" }] }, { notes: [{ id: "string", text: "string" }] }, "read"));
  writeFileSync(file(NOTES, "fixtures", "note-add.json"), fixture("note-add", "POST", { kind: "json", shape: { text: "string" } }, { id: "n-2", text: "a note" }, { id: "string", text: "string" }, "write"));
}

before(() => {
  copy = copyOf(theProject());
  writeNotes();
});

after(() => {
  dropCopy(copy);
});

test("a group's own check covers its types, its tests from source, its requests and its rows, and needs no build", { timeout: 120_000 }, async () => {
  // The group was just written: nothing was built, no skill or baseline was regenerated, and its check is green all the same.
  rmSync(file("dist"), { recursive: true });
  const notes = await group("notes");
  assert.equal(notes.code, 0, notes.stdout.slice(-3000));
  for (const check of ["types (notes)", "verify-params (notes)", "verify-parity (notes)"]) assert.match(notes.stdout, new RegExp(`check: ${check.replace(/[()]/g, "\\$&")}\\nresult: ok`));
  assert.match(notes.stdout, /2 fixtures, \d+ requests received/);
  assert.match(notes.stdout, /2 feature rows hold \(2 built\)/);
  assert.equal(existsSync(file("dist")), false, "a group's check built the project");
  // Its log is its own folder, and the fake was made of the site's fixtures and this group's alone.
  const lines = readdirSync(file(".site-kit", "received", "group-notes"))
    .filter((name) => name.endsWith(".jsonl"))
    .flatMap((name) => readFileSync(file(".site-kit", "received", "group-notes", name), "utf8").split("\n").filter(Boolean))
    .map((line) => (JSON.parse(line) as { fixture: string }).fixture);
  assert.deepEqual([...new Set(lines)].sort(), ["me", "note-add", "notes-list"]);
});

test("two groups are checked at the same time in one checkout without touching each other", { timeout: 240_000 }, async () => {
  // A view may lead into another group, whose commands a group's own check has not loaded.
  const own = 'open: "nothing: a note has no page of its own"';
  edit(file(NOTES, "commands.ts"), (text) => text.replace(own, 'open: "`bookshop-axi books view <id>`"'));
  for (let round = 0; round < 2; round++) {
    const [books, notes] = await Promise.all([group("books"), group("notes")]);
    assert.equal(books.code, 0, books.stdout.slice(-3000));
    assert.equal(notes.code, 0, notes.stdout.slice(-3000));
    assert.match(books.stdout, /check: verify-params \(books\)\nresult: ok\ndetail: "9 fixtures, /);
    assert.match(notes.stdout, /check: verify-params \(notes\)\nresult: ok\ndetail: "2 fixtures, /);
  }
  edit(file(NOTES, "commands.ts"), (text) => text.replace('open: "`bookshop-axi books view <id>`"', own));
  // Each run recorded its own requests, and only those.
  const fixturesIn = (name: string): string[] => {
    const dir = file(".site-kit", "received", name);
    return [...new Set(readdirSync(dir).filter((f) => f.endsWith(".jsonl")).flatMap((f) => readFileSync(join(dir, f), "utf8").split("\n").filter(Boolean)).map((line) => (JSON.parse(line) as { fixture: string }).fixture))];
  };
  assert.ok(!fixturesIn("group-books").some((id) => id.startsWith("note")), "the books run recorded a request of notes");
  assert.ok(!fixturesIn("group-notes").some((id) => id.startsWith("book")), "the notes run recorded a request of books");
});

test("a group keeps its own list of deliberate differences, next to its code; another group's check does not read it", { timeout: 240_000 }, async () => {
  // A capture kept for a feature that is next in the inventory: no command sends it yet.
  const extra = file(NOTES, "fixtures", "note-archive.json");
  const allowlist = file(NOTES, "params-allowlist.json");
  writeFileSync(extra, fixture("note-archive", "POST", { kind: "json", shape: { id: "string" } }, { id: "n-1", archived: true }, { id: "string", archived: "boolean" }, "write").replace('"path":"/api/notes"', '"path":"/api/notes/archive"'));
  try {
    const unused = await group("notes");
    assert.equal(unused.code, 1);
    assert.match(unused.stdout, /fixture note-archive: no request of the end-to-end run matched it/);
    writeFileSync(allowlist, JSON.stringify({ unused: [{ fixture: "note-archive", reason: "Captured for archiving a note, the next row of this group" }] }));
    const kept = await group("notes");
    assert.equal(kept.code, 0, kept.stdout.slice(-3000));
    assert.match(kept.stdout, /check: verify-params \(notes\)\nresult: ok\ndetail: "3 fixtures, /);
    // The entry names a fixture the books group does not have: its check would call that a stale entry if it read the file.
    const books = await group("books");
    assert.equal(books.code, 0, books.stdout.slice(-3000));
    // An entry without a reason, or one that excuses nothing, fails the group's own check.
    writeFileSync(allowlist, JSON.stringify({ unused: [{ fixture: "note-archive", reason: "Captured for archiving a note, the next row of this group" }, { fixture: "note-add", reason: "Sent by `notes add`, so this entry excuses nothing" }] }));
    const stale = await group("notes");
    assert.equal(stale.code, 1);
    assert.match(stale.stdout, /src\/features\/notes\/params-allowlist\.json: \\?"unused\\?" names fixture note-add, which is used or does not exist/);
  } finally {
    rmSync(extra, { force: true });
    rmSync(allowlist, { force: true });
  }
});

test("a group's check reports its own type errors and failing tests, and is not failed by a neighbour that is half written", { timeout: 240_000 }, async () => {
  // A neighbour in the middle of being written: code that does not compile, a fixture that is not JSON, a row without a status.
  const half = join("src", "features", "drafts");
  mkdirSync(file(half, "fixtures"), { recursive: true });
  writeFileSync(file(half, "commands.ts"), 'import { nothing } from "./not-there.ts";\nexport default { name: "drafts", summary: 12 };\nconst broken: number = "text";\n');
  writeFileSync(file(half, "fixtures", "draft-get.json"), "{ not json");
  writeFileSync(file(half, "parity.md"), "| ID | Feature | Where on the page | Command | Status | Evidence |\n|---|---|---|---|---|---|\n| draft-open | Open a draft | Drafts page | | later | |\n");
  try {
    const notes = await group("notes");
    assert.equal(notes.code, 0, notes.stdout.slice(-3000));
    const books = await group("books");
    assert.equal(books.code, 0, books.stdout.slice(-3000));
    // The neighbour's own check names what is wrong with it.
    const drafts = await group("drafts");
    assert.equal(drafts.code, 1);
    assert.match(drafts.stdout, /check: types \(drafts\)\nresult: "FAIL: \d+ problems?"/);
    assert.match(drafts.stdout, /src\/features\/drafts\/commands\.ts\(\d+,\d+\): error TS/);
    // And the whole project is red while it is there, with the file named.
    const whole = await siteKit(copy, ["verify-parity"]);
    assert.equal(whole.code, 1);
  } finally {
    rmSync(file(half), { recursive: true });
  }

  // A type error and a failing test of the group itself.
  edit(file(NOTES, "commands.ts"), (text) => text.replace('"0 notes" };', '"0 notes", total: notes.lenght };'));
  const typed = await group("notes");
  assert.equal(typed.code, 1);
  assert.match(typed.stdout, /src\/features\/notes\/commands\.ts\(\d+,\d+\): error TS2551/);
  assert.doesNotMatch(typed.stdout, /verify-params/);
  writeFileSync(file(NOTES, "commands.ts"), FILES["commands.ts"] as string);
  edit(file(NOTES, "notes.test.ts"), (text) => text.replace("notes.length, 2)", "notes.length, 3)"));
  const failing = await group("notes");
  assert.equal(failing.code, 1);
  assert.match(problemsOf({ ...failing, stdout: failing.stdout.slice(failing.stdout.lastIndexOf("check: tests (notes)")) }), /an end-to-end test of the group failed/);
  writeFileSync(file(NOTES, "notes.test.ts"), FILES["notes.test.ts"] as string);

  // A request the page was never seen sending, and a fixture nothing sends: the group's own verify-params says so.
  edit(file(NOTES, "commands.ts"), (text) => text.replace('api.call("notes-list")', 'api.call("notes-list", { query: { sort: "new" } })'));
  const params = await group("notes");
  assert.equal(params.code, 1);
  assert.match(params.stdout, /fixture notes-list: query\.sort \(extra\) - the CLI sends it, the page did not/);
  writeFileSync(file(NOTES, "commands.ts"), FILES["commands.ts"] as string);
  assert.equal((await group("no-such-group")).code, 1);
});

test("the whole is assembled from the groups: commands, operations, the fake, the rows and both skills, with nothing listed by hand", { timeout: 300_000 }, async () => {
  for (const script of ["baseline", "build:skills"]) assert.equal((await runIn(copy, "npm", ["run", script])).code, 0);
  const check = await runIn(copy, "npm", ["run", "check"]);
  assert.equal(check.code, 0, check.stdout.slice(-4000) + check.stderr.slice(-2000));
  assert.match(check.stdout, /10 feature rows hold \(7 built, 1 needs-role, 1 needs-browser, 1 open\)/);
  assert.match(check.stdout, /check: verify-params\nresult: ok\ndetail: "14 fixtures, /);
  assert.match(check.stdout, /ℹ fail 0/);

  const help = decode((await cli("--help")).stdout) as { read: Record<string, string> };
  assert.deepEqual(Object.keys(help.read), ["books", "notes", "coverage"]);
  const operations = ((await cli("api", "--list", "--json")).json().operations as Array<{ operation: string }>).map((op) => op.operation);
  for (const id of ["me", "books-list", "notes-list", "note-add"]) assert.ok(operations.includes(id), `api --list lacks ${id}`);
  const skill = readFileSync(file("skills", "bookshop-axi", "SKILL.md"), "utf8");
  assert.match(skill, /\| `bookshop-axi notes add \[--text <text>\]` \| Add a note \|/);
  assert.equal((await cli("coverage", "--json")).json().features, 10);

  // Ids are unique across the groups, and the whole check is where a clash shows: a fixture, then an operation.
  const clash = file(NOTES, "fixtures", "book-get.json");
  writeFileSync(clash, readFileSync(file(BOOKS, "fixtures", "book-get.json"), "utf8"));
  assert.match(problemsOf(await siteKit(copy, ["baseline", "--check"])), /src\/features\/notes\/fixtures\/book-get\.json: the id "book-get" is also used by .*src\/features\/books\/fixtures\/book-get\.json; fixture ids are unique across all fixture folders/);
  rmSync(clash);
  edit(file(NOTES, "api.ts"), (text) => text.replace('"notes-list": rest(', '"books-list": rest("GET", "/api/books"),\n  "notes-list": rest('));
  const twice = await siteKit(copy, ["verify-skill"]);
  assert.notEqual(twice.code, 0);
  assert.match(twice.stdout + twice.stderr, /operation books-list is declared twice \(operation ids are unique across src\/api\.ts and every feature group\)/);
  writeFileSync(file(NOTES, "api.ts"), FILES["api.ts"] as string);
});

/** A second builder's group: it captured the request `notes` captured too, reads a fixture the whole site shares, and sends a map. */
const SHELF = join("src", "features", "shelf");
const SHELF_FILES: Record<string, string> = {
  "api.ts": `import { defineApi, rest } from "axi-site-kit";
import { site } from "../../site.ts";

export const operations = {
  "shelf-notes": rest("GET", "/api/notes", { requires: ["notes[].text:string"], summary: "the notes on the shelf" }),
  "tag-get": rest("GET", "/api/tags/{id}", { requires: ["name:string"], summary: "one tag" }),
  "shelf-order": rest("POST", "/api/shelf", { summary: "save the order of the shelf" }),
};

export const api = defineApi(site, operations);
`,
  "commands.ts": `import { defineWrite, dict, dicts, str, type Command, type Group } from "axi-site-kit";
import { api } from "./api.ts";

const list: Command = {
  spec: { path: "shelf list", summary: "List the notes on the shelf", examples: ["bookshop-axi shelf"], screen: { none: "a test of the fake, not of a view" } },
  run: async () => ({ notes: dicts(dict(await api.call("shelf-notes")).notes).map((note) => str(note.text)) }),
};

const tag: Command = {
  spec: { path: "shelf tag", summary: "Show one tag", positionals: [{ name: "tag", desc: "The tag", required: true }], examples: ["bookshop-axi shelf tag t-1"], screen: { none: "a test of the fake, not of a view" } },
  run: async (parsed) => ({ tag: str(dict(await api.call("tag-get", { path: { id: parsed.positionals[0] as string } })).name) }),
};

const order = defineWrite(api, {
  spec: { path: "shelf order", summary: "Put the notes in the order of their text", examples: ["bookshop-axi shelf order"] },
  noDiff: "the shelf shows its order nowhere",
  plan: async () => {
    // The whole order is saved at once, so it is built from what is there: a read, also for a dry run.
    const texts = dicts(dict(await api.call("shelf-notes")).notes).map((note) => str(note.text)).sort();
    return { target: "the shelf", effect: "the notes are sorted", operation: "shelf-order", input: { body: { order: Object.fromEntries(texts.map((text, i) => [text, i])) } }, done: "sorted the shelf" };
  },
});

const shelf: Group = { name: "shelf", summary: "The shelf", subcommands: { list, tag, order }, fallback: "list" };
export default shelf;
`,
  "fake.ts": `import type { Fake } from "axi-site-kit/testing";

export default function install(fake: Fake) {
  fake.handle("shelf-notes", () => ({ body: { notes: [{ id: "s-1", text: "winter" }, { id: "s-2", text: "autumn" }] } }));
  fake.handle("tag-get", (request) => (request.path.endsWith("/t-shelf") ? { body: { id: "t-shelf", name: "of the shelf" } } : undefined));
  return {};
}
`,
  "shelf.test.ts": `import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { openWorld, type TestWorld } from "../../../test/e2e/harness.ts";

let world: TestWorld;

before(async () => {
  world = await openWorld();
  await world.signIn();
});

after(async () => {
  assert.deepEqual(world.fake.unmatched.map((r) => \`\${r.method} \${r.path}\`), []);
  assert.deepEqual(world.fake.problems, []);
  await world.close();
});

test("shelf lists its own notes and saves their order", async () => {
  assert.deepEqual((await world.run(["shelf", "--json"])).json().notes, ["winter", "autumn"]);
  const dry = (await world.run(["shelf", "order", "--dry-run", "--json"])).json();
  assert.equal(dry.dry_run, "nothing was sent");
  assert.equal(dry.read_first, "1 read: the request and its target are made from what the site holds now");
  assert.deepEqual(dry.would_send.body, { order: { autumn: 0, winter: 1 } });
  assert.equal(world.fake.sent("shelf-order").length, 0);
  assert.equal((await world.run(["shelf", "order"])).code, 0);
  assert.equal(world.fake.sent("shelf-order").length, 1);
});

test("shelf tag shows a tag", async () => {
  const name = async (id: string) => (await world.run(["shelf", "tag", id, "--json"])).json().tag;
  assert.equal(await name("t-shelf"), "of the shelf");
  // A neighbour's behaviour on the shared request is not part of this group's world.
  assert.equal(await name("t-notes"), "plain");
  // Handlers chain: the one added last is asked first, and what it does not know goes to the one before it.
  world.fake.handle("tag-get", (request) => (request.path.endsWith("/t-test") ? { body: { id: "t-test", name: "of the test" } } : undefined));
  assert.equal(await name("t-test"), "of the test");
  assert.equal(await name("t-shelf"), "of the shelf");
  assert.equal(await name("t-9"), "plain");
});
`,
  "parity.md": `# shelf

| ID | Feature | Where on the page | Command | Status | Evidence |
|---|---|---|---|---|---|
| shelf-list | Read the shelf | Shelf page | \`bookshop-axi shelf\` | built: no-live-instance | fixtures: shelf-notes; test: "shelf lists its own notes and saves their order" |
| shelf-order | Sort the shelf | Shelf page, "Sort" | \`bookshop-axi shelf order\` | built: no-live-instance | fixtures: shelf-order; test: "shelf lists its own notes and saves their order" |
| shelf-tag | See a tag | Shelf page, a tag | \`bookshop-axi shelf tag <tag>\` | built: no-live-instance | fixtures: tag-get; test: "shelf tag shows a tag" |
| shelf-add | Add a note from the shelf | Shelf page, "New note" (the same request as on the Notes tab) | \`bookshop-axi notes add --text <text>\` | built: no-live-instance | fixtures: tag-get; test: "shelf tag shows a tag" |
`,
};

test("groups that captured the same request each get their own answers in the whole run, and a shared fixture is answered by every group for its own ids", { timeout: 300_000 }, async () => {
  mkdirSync(file(SHELF, "fixtures"), { recursive: true });
  for (const [name, text] of Object.entries(SHELF_FILES)) writeFileSync(file(SHELF, name), text);
  // `notes` sorts before `shelf`, so without a rule its fixture and its handler would answer the shelf's tests.
  writeFileSync(file(SHELF, "fixtures", "shelf-notes.json"), fixture("shelf-notes", "GET", { kind: "none", shape: null }, { notes: [{ id: "s-0", text: "a leaf" }] }, { notes: [{ id: "string", text: "string" }] }, "read"));
  const order = fixture("shelf-order", "POST", { kind: "json", shape: { order: { "*": "number" } } }, { ok: true }, { ok: "boolean" }, "write").replace('"path":"/api/notes"', '"path":"/api/shelf"');
  writeFileSync(file(SHELF, "fixtures", "shelf-order.json"), order);
  writeFileSync(file("fixtures", "tag-get.json"), fixture("tag-get", "GET", { kind: "none", shape: null }, { id: "t-0", name: "plain" }, { id: "string", name: "string" }, "read").replace('"path":"/api/notes"', '"path":"/api/tags/{id}"'));
  edit(file(NOTES, "fake.ts"), (text) => text.replace("  return state;", '  if (fake.fixtures.some((fixture) => fixture.id === "tag-get")) fake.handle("tag-get", (request) => (request.path.endsWith("/t-notes") ? { body: { id: "t-notes", name: "of the notes" } } : undefined));\n  return state;'));
  const whole = file("test", "e2e", "shared.test.ts");
  writeFileSync(
    whole,
    `import assert from "node:assert/strict";
import { test } from "node:test";
import { openWorld } from "./harness.ts";

test("a test of the site as a whole gets every group's behaviour, each for the ids it knows", async () => {
  const world = await openWorld();
  try {
    await world.signIn();
    const name = async (id: string) => (await world.run(["shelf", "tag", id, "--json"])).json().tag;
    assert.deepEqual([await name("t-notes"), await name("t-shelf"), await name("t-9")], ["of the notes", "of the shelf", "plain"]);
  } finally {
    await world.close();
  }
});
`,
  );
  try {
    // Alone: the group's own check knows the neighbour's command its row names, and takes `*` in a captured request for any key.
    const alone = await group("shelf");
    assert.equal(alone.code, 0, alone.stdout.slice(-3000));
    assert.match(alone.stdout, /4 feature rows hold \(4 built\)/);
    // Together: the same tests, the same answers, for both groups that captured GET /api/notes; several files at a time or one.
    for (const script of ["baseline", "build:skills"]) assert.equal((await runIn(copy, "npm", ["run", script])).code, 0);
    const check = await runIn(copy, "npm", ["run", "check"]);
    assert.equal(check.code, 0, check.stdout.slice(-4000) + check.stderr.slice(-2000));
    assert.match(check.stdout, /check: verify-params\nresult: ok\ndetail: "17 fixtures, /);
    const single = await runIn(copy, "npm", ["test"], { SITE_KIT_TEST_FILES: "1" });
    assert.equal(single.code, 0, single.stdout.slice(-3000));

    // A map takes any key, not any value.
    writeFileSync(file(SHELF, "fixtures", "shelf-order.json"), order.replace('{"*":"number"}', '{"*":"string"}'));
    const typed = await group("shelf");
    assert.equal(typed.code, 1);
    assert.match(typed.stdout, /fixture shelf-order: body\.order\.\* \(type\) - the page sends string, the CLI sends number/);
    writeFileSync(file(SHELF, "fixtures", "shelf-order.json"), order);
    // A row that names a command no group has is still a problem.
    edit(file(SHELF, "parity.md"), (text) => text.replace("bookshop-axi notes add --text", "bookshop-axi notes burn --text"));
    assert.match((await group("shelf")).stdout, /names a subcommand that does not exist: `notes burn`/);
  } finally {
    rmSync(file(SHELF), { recursive: true });
    rmSync(file("fixtures", "tag-get.json"));
    rmSync(whole);
    writeFileSync(file(NOTES, "fake.ts"), FILES["fake.ts"] as string);
  }
});

test("the example is removed by deleting its folder, and so is every other group: what is left is green", { timeout: 300_000 }, async () => {
  rmSync(file(BOOKS), { recursive: true });
  for (const script of ["baseline", "build:skills"]) assert.equal((await runIn(copy, "npm", ["run", script])).code, 0);
  const check = await runIn(copy, "npm", ["run", "check:final"]);
  assert.equal(check.code, 0, check.stdout.slice(-4000) + check.stderr.slice(-2000));
  // The stop rule holds now: no example, no open row.
  assert.match(check.stdout, /check: verify-parity --final\nresult: ok\ndetail: 2 feature rows hold \(2 built\)/);
  const help = decode((await cli("--help")).stdout) as { read: Record<string, string> };
  assert.deepEqual(Object.keys(help.read), ["notes", "coverage"]);
  assert.equal((await cli("books")).code, 2);

  // No group at all: the site's own tests still pass, and the stop rule says the inventory is empty.
  rmSync(file(NOTES), { recursive: true });
  for (const script of ["baseline", "build:skills"]) assert.equal((await runIn(copy, "npm", ["run", script])).code, 0);
  const bare = await runIn(copy, "npm", ["run", "check"]);
  assert.equal(bare.code, 0, bare.stdout.slice(-4000) + bare.stderr.slice(-2000));
  assert.match(problemsOf(await siteKit(copy, ["verify-parity", "--final"])), /the inventory is empty/);
});
