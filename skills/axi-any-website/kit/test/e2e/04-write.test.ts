import assert from "node:assert/strict";
import { join } from "node:path";
import { after, afterEach, before, test } from "node:test";
import { BOOKS, copyOf, dropCopy, edit, openWorld, runIn, sessionOf, theProject, type Project, type TestWorld } from "./support.ts";

/**
 * The write sequence of `defineWrite`. The scaffold's `books rename` takes the state after the
 * write from the write's own answer. A copy of the project gets three more commands, written the
 * way an author would write them, for the other plans: `books retitle` (a read and a no-op test),
 * `books newsletter` (nothing to read back) and `books shelf` (a target from a flag or a saved default).
 */
let copy: Project;
let world: TestWorld;
let csrf: string;
const run = (...args: string[]) => world.run(args);
const titleOf = (id: string): string => world.site.books.find((book) => book.id === id)?.title ?? "";
const renames = () => world.fake.sent("book-rename");
const fixturesSent = (): Array<string | undefined> => world.fake.requests.map((r) => r.fixture);

const PLANTED = `
const retitle = defineWrite(api, {
  spec: {
    path: "books retitle",
    summary: "Change the title of a book, unless it already has it",
    positionals: [{ name: "id", desc: "Book id as the list prints it", required: true }],
    flags: [{ name: "title", type: "string", value: "<text>", desc: "The new title" }],
    examples: [\`\${BIN} books retitle b-101 --title "The Glass Orchard"\`],
  },
  plan: async (parsed) => {
    const id = parsed.positionals[0] as string;
    const title = flagString(parsed, "title") ?? "";
    return {
      target: \`book \${id} in the catalogue\`,
      effect: \`the title of book \${id} becomes '\${title}'\`,
      operation: "book-rename",
      input: { path: { id }, body: { title } },
      read: async () => ({ title: str(dict(await api.call("book-get", { path: { id } })).title) }),
      noop: (before) => (before.title === title ? \`book \${id} already has this title\` : undefined),
      done: \`renamed book \${id}\`,
      check: \`\${BIN} books view \${id}\`,
    };
  },
});

const newsletter = defineWrite(api, {
  spec: { path: "books newsletter", summary: "Subscribe the account to the newsletter", examples: [\`\${BIN} books newsletter\`] },
  plan: async () => ({
    target: "the newsletter setting of the signed-in account",
    effect: "the account is subscribed to the newsletter",
    operation: "newsletter-set",
    input: { body: { subscribed: "true" } },
    sets: { subscribed: "yes" },
    done: "subscribed to the newsletter",
  }),
});

const unsubscribe = defineWrite(api, {
  spec: { path: "books unsubscribe", summary: "Leave the newsletter", examples: [\`\${BIN} books unsubscribe\`] },
  noDiff: "the shop shows the setting nowhere: look into your mail",
  plan: async () => ({ target: "the newsletter setting", effect: "the account leaves the newsletter", operation: "newsletter-set", input: { body: { subscribed: "false" } }, done: "left the newsletter" }),
});

const relabel = defineWrite(api, {
  spec: { path: "books relabel", summary: "Rename a book and print all the site answers", positionals: [{ name: "book", desc: "Book id", required: true }], examples: [\`\${BIN} books relabel b-101\`] },
  plan: async (parsed) => ({
    target: "a book",
    effect: "the book gets the title Relabelled",
    operation: "book-rename",
    input: { path: { id: String(parsed.positionals[0]) }, body: { title: "Relabelled" } },
    sets: { title: "Relabelled" },
    whole: true,
    after: (answer) => ({ id: String((answer as { id: string }).id), title: String((answer as { title: string }).title) }),
    done: "relabelled",
  }),
});

const reshelve = defineWrite(api, {
  spec: { path: "books reshelve", summary: "Rename a book the plan has read already", positionals: [{ name: "book", desc: "Book id", required: true }], examples: [\`\${BIN} books reshelve b-101\`] },
  plan: async (parsed) => {
    const id = String(parsed.positionals[0]);
    const read = async () => ({ title: String((await api.call("book-get", { path: { id } }) as { title: string }).title) });
    return { target: "a book", effect: "the book gets the title Reshelved", operation: "book-rename", input: { path: { id }, body: { title: "Reshelved" } }, sets: { title: "Reshelved" }, first: await read(), read, done: "reshelved" };
  },
});

const restock = defineWrite(api, {
  spec: { path: "books restock", summary: "Rename a book and look at it afterwards only", positionals: [{ name: "book", desc: "Book id", required: true }], examples: [\`\${BIN} books restock b-101\`] },
  plan: async (parsed) => {
    const path = { id: String(parsed.positionals[0]) };
    return { target: "a book", effect: "the book gets the title Restocked", operation: "book-rename", input: { path, body: { title: "Restocked" } }, read: async () => ({ title: String((await api.call("book-get", { path }) as { title: string }).title) }), done: "restocked" };
  },
});

const shelf: Command = {
  spec: { path: "books shelf", summary: "Say which shelf a command would work on", flags: [{ name: "shelf", type: "string", value: "<id>", desc: "Shelf id" }], examples: [\`\${BIN} books shelf --shelf s-1\`] },
  run: async (parsed) => ({ ...target(api.site, parsed, "shelf") }),
};

const books: Group = {`;

before(async () => {
  copy = copyOf(theProject());
  edit(join(copy.root, BOOKS, "commands.ts"), (text) =>
    text
      .replace("const books: Group = {", PLANTED)
      .replace("subcommands: { list, view: show, rename, sample },", "subcommands: { list, view: show, rename, sample, retitle, newsletter, unsubscribe, relabel, reshelve, restock, shelf },")
      .replace("  safeFilename,\n", "  safeFilename,\n  target,\n"),
  );
  // The site names one book of a target, and cannot name any other: that never fails a command.
  edit(join(copy.root, "src", "site.ts"), (text) =>
    text.replace(
      "  hooks: {",
      '  hooks: {\n    describeTarget: async (target, { dryRun }) => {\n      if (!target.includes("b-109")) throw new Error("no name for it");\n      return target.replace("b-109", `b-109 "Known Title"${dryRun ? " (dry run)" : ""}`);\n    },',
    ),
  );
  edit(join(copy.root, "src", "site.ts"), (text) => text.replace("  hosts: { files:", '  defaults: { shelf: { what: "the shelf that commands work on" } },\n  hosts: { files:'));
  const built = await runIn(copy, "npm", ["run", "build"]);
  assert.equal(built.code, 0, built.stdout + built.stderr);
  world = await openWorld(copy.root);
  csrf = (await sessionOf(copy.root)).csrf;
  await world.signIn();
});

afterEach(() => {
  world.fake.restore();
});

after(async () => {
  assert.deepEqual(world.fake.unmatched.map((r) => `${r.method} ${r.path}`), []);
  assert.deepEqual(world.fake.problems, []);
  await world.close();
  dropCopy(copy);
});

test("there is no switch: a fresh state folder writes at once, and `config` knows no such setting", async () => {
  world.fake.clear();
  const result = await run("books", "rename", "b-103", "--title", "Straight Through", "--json");
  assert.equal(result.code, 0, result.stdout);
  assert.equal(result.json().outcome, "applied");
  assert.equal(titleOf("b-103"), "Straight Through");
  const config = await run("config");
  assert.doesNotMatch(config.stdout, /writes/);
  const gone = await run("config", "set", "writes", "on");
  assert.equal(gone.code, 2);
  assert.match(gone.stdout, /unknown setting/);
  assert.match(gone.stdout, /settings: shelf, concurrency/);
});

test("--dry-run names the target, the effect and the exact request, and sends nothing at all", async () => {
  world.fake.clear();
  const result = await run("books", "rename", "b-104", "--title", "A New Title", "--dry-run", "--json");
  assert.equal(result.code, 0, result.stdout);
  assert.deepEqual(result.json(), {
    dry_run: "nothing was sent",
    target: "book b-104 in the catalogue",
    effect: "the title of book b-104 becomes 'A New Title'",
    would_send: {
      operation: "book-rename",
      request: "PATCH /api/books/b-104",
      body_kind: "json",
      body: { title: "A New Title" },
      headers: ["accept", "content-type", "cookie", "x-csrf-token"],
    },
  });
  // Not even a read: a dry run of a plan with a no-op test sends nothing either.
  assert.equal((await run("books", "retitle", "b-104", "--title", "A New Title", "--dry-run")).code, 0);
  assert.equal(world.fake.requests.length, 0);
});

test("a write whose answer carries the new state costs one request and names its target", async () => {
  world.fake.clear();
  const result = await run("books", "rename", "b-104", "--title", "A New Title", "--json");
  assert.equal(result.code, 0, result.stdout);
  const out = result.json();
  assert.equal(out.result, "renamed book b-104");
  assert.equal(out.target, "book b-104 in the catalogue");
  assert.equal(out.outcome, "applied");
  assert.deepEqual(out.changed, [{ what: "title", after: "A New Title" }]);
  assert.match(out.as_of, /from the site's answer to the request$/);
  assert.equal(titleOf("b-104"), "A New Title");
  assert.deepEqual(fixturesSent(), ["book-rename"]);
  assert.equal(renames()[0]?.headers["x-csrf-token"], csrf);
  assert.deepEqual(renames()[0]?.body, { title: "A New Title" });
});

test("--diff reads the item first and prints before and after: one more request, not two", async () => {
  world.fake.clear();
  const result = await run("books", "rename", "b-104", "--title", "Another Title", "--diff", "--json");
  assert.equal(result.code, 0, result.stdout);
  assert.deepEqual(result.json().changed, [{ what: "title", before: "A New Title", after: "Another Title" }]);
  assert.deepEqual(fixturesSent(), ["book-get", "book-rename"]);
});

test("a plan with a no-op test reads first, sends once, reads back; and sends nothing when it is already so", async () => {
  world.fake.clear();
  const before = titleOf("b-105");
  const first = (await run("books", "retitle", "b-105", "--title", "Read And Written", "--json")).json();
  assert.equal(first.outcome, "applied");
  assert.deepEqual(first.changed, [{ what: "title", before, after: "Read And Written" }]);
  assert.match(first.as_of, /read back from the site after the request$/);
  assert.deepEqual(fixturesSent(), ["book-get", "book-rename", "book-get"]);

  world.fake.clear();
  const again = await run("books", "retitle", "b-105", "--title", "Read And Written", "--json");
  assert.equal(again.code, 0);
  assert.deepEqual(again.json(), { result: "book b-105 already has this title (no-op)", target: "book b-105 in the catalogue", outcome: "no-op" });
  assert.deepEqual(fixturesSent(), ["book-get"]);
});

test("a plan that read the item already gives it as `first`: before and after are printed, and the read after the write is a new one", async () => {
  const reads = world.fake.sent("book-get").length;
  const result = await run("books", "reshelve", "b-103", "--json");
  assert.equal(result.json().outcome, "applied", result.stdout);
  assert.equal(result.json().changed.length, 1);
  assert.equal(result.json().changed[0].after, "Reshelved");
  assert.notEqual(result.json().changed[0].before, undefined);
  assert.equal(world.fake.sent("book-get").length - reads, 2);
});

test("accepted by the site but the item reads as before: outcome unknown, not applied", async () => {
  world.fake.clear();
  // The site answers 200 and changes nothing (a moderation queue, a delayed job, a silent refusal).
  world.fake.override("book-rename", { body: { id: "b-106", title: "Ghost", updated_at: "2026-01-05T10:00:00Z" } });
  const before = titleOf("b-106");
  const result = await run("books", "retitle", "b-106", "--title", "Ghost", "--json");
  assert.equal(result.code, 0, result.stdout);
  const out = result.json();
  assert.equal(out.outcome, "unknown");
  assert.match(out.changed, /^nothing: the site accepted the request, but book b-106 in the catalogue reads exactly as before$/);
  assert.deepEqual(out.help, ["Run `bookshop-axi books view b-106` to see book b-106 in the catalogue as it is now", "Do not repeat the command before you have looked: it may have been applied"]);
  assert.equal(titleOf("b-106"), before);
  assert.equal(renames().length, 1);
});

test("the read after a write fails: outcome unknown, with the reason the site gave", async () => {
  world.fake.override("book-get", { status: 422, body: { error: { code: "closed", message: "the shelf is being counted" } } }, 1);
  const result = await run("books", "restock", "b-111", "--json");
  assert.equal(result.code, 0, result.stdout);
  assert.equal(result.json().outcome, "unknown");
  assert.match(result.json().changed, /^could not be read back \(.+\): .*the shelf is being counted/);
});

test("a field that reads back otherwise than asked is not `applied`: the note gives both values", async () => {
  world.fake.override("book-rename", { body: { id: "b-106", title: "A Title Cut", updated_at: "2026-01-05T10:00:00Z" } });
  const result = await run("books", "rename", "b-106", "--title", "A Title Cut Short", "--json");
  assert.equal(result.code, 0, result.stdout);
  assert.equal(result.json().outcome, "unknown");
  assert.equal(result.json().note, 'not as asked: title is "A Title Cut", asked for "A Title Cut Short"');
  assert.match(result.json().help.join("\n"), /Do not repeat the command before you have looked/);
  // The same when the state before was read too: something changed, but not to what was asked for.
  const both = await run("books", "rename", "b-106", "--title", "A Title Cut Short", "--diff", "--json");
  assert.equal(both.json().outcome, "unknown");
  assert.equal(both.json().note, 'not as asked: title is "A Title Cut", asked for "A Title Cut Short"');
  assert.equal(both.json().changed.length, 1);
  // `whole` prints the fields nobody asked for as well, and they are not judged.
  world.fake.override("book-rename", { body: { id: "b-107", title: "Relabelled", updated_at: "2026-01-05T10:00:00Z" } });
  const whole = await run("books", "relabel", "b-107", "--json");
  assert.equal(whole.json().outcome, "applied", whole.stdout);
  assert.deepEqual(whole.json().changed, [{ what: "id", after: "b-107" }, { what: "title", after: "Relabelled" }]);
});

test("the site's own names go into every target: a dry run, a write and an error", async () => {
  const dry = await run("books", "rename", "b-109", "--title", "New", "--dry-run", "--json");
  assert.equal(dry.json().target, 'book b-109 "Known Title" (dry run) in the catalogue');
  assert.deepEqual(Object.keys(dry.json()).slice(0, 3), ["dry_run", "target", "effect"]);
  assert.equal((await run("books", "rename", "b-109", "--title", "New", "--json")).json().target, 'book b-109 "Known Title" in the catalogue');
  world.fake.override("book-rename", { body: { id: "b-109", title: "x", updated_at: "2026-01-05T10:00:00Z" } });
  world.fake.cut("book-rename", 0);
  const lost = await run("books", "rename", "b-109", "--title", "Newer", "--json");
  assert.equal(lost.code, 1);
  assert.equal(lost.json().target, 'book b-109 "Known Title" in the catalogue');
});

test("a write with nothing to read back costs one request and says accepted, with what was sent", async () => {
  world.fake.clear();
  const result = await run("books", "newsletter", "--json");
  assert.equal(result.code, 0, result.stdout);
  assert.deepEqual(result.json(), {
    result: "subscribed to the newsletter: the site accepted the request",
    target: "the newsletter setting of the signed-in account",
    outcome: "accepted",
    changed: [{ what: "subscribed", sent: "yes" }],
  });
  assert.deepEqual(fixturesSent(), ["newsletter-set"]);
  assert.equal(world.site.newsletter, true);

  world.fake.clear();
  const diff = await run("books", "newsletter", "--diff");
  assert.equal(diff.code, 2);
  assert.match(diff.stdout, /cannot read its item back, so there is no --diff/);
  assert.equal(world.fake.requests.length, 0);
});

test("a write that says why it has no --diff does not offer it: the help and the answer to the flag say the reason", async () => {
  world.fake.clear();
  const help = (await run("books", "unsubscribe", "--help", "--json")).json();
  assert.ok("--dry-run" in help.flags && !("--diff" in help.flags), JSON.stringify(help.flags));
  assert.ok(help.notes.includes("No --diff here: the shop shows the setting nowhere: look into your mail"));
  const asked = await run("books", "unsubscribe", "--diff");
  assert.equal(asked.code, 2);
  assert.match(asked.stdout, /flag --diff is not valid for `books unsubscribe`/);
  assert.match(asked.stdout, /the shop shows the setting nowhere/);
  assert.equal(world.fake.requests.length, 0);
  assert.equal((await run("books", "unsubscribe", "--json")).json().outcome, "accepted");
});

test("the answer to a write is lost but the change is there: applied, on the evidence of one read", async () => {
  world.fake.clear();
  world.fake.cut("book-rename", 0);
  const result = await run("books", "rename", "b-107", "--title", "Survived", "--json");
  assert.equal(result.code, 0, result.stdout);
  const out = result.json();
  assert.equal(out.outcome, "applied");
  assert.deepEqual(out.changed, [{ what: "title", after: "Survived" }]);
  assert.match(out.note, /answer to the request was lost/);
  assert.match(out.as_of, /read back from the site after the request$/);
  assert.deepEqual(fixturesSent(), ["book-rename", "book-get"], "a write is never sent twice");
});

test("the answer to a write is lost and the change is not there: an error with outcome unknown and no blind retry", async () => {
  world.fake.clear();
  world.fake.override("book-rename", { body: { id: "b-108", title: "x", updated_at: "2026-01-05T10:00:00Z" } });
  world.fake.cut("book-rename", 0);
  const result = await run("books", "rename", "b-108", "--title", "Lost", "--json");
  assert.equal(result.code, 1);
  const out = result.json();
  assert.equal(out.code, "NETWORK_ERROR");
  assert.equal(out.outcome, "unknown");
  assert.equal(out.target, "book b-108 in the catalogue");
  assert.equal(out.retry, "no: look first");
  assert.ok(out.help.some((line: string) => line.includes("bookshop-axi books view b-108")));
  assert.equal(renames().length, 1);

  // With nothing to read back, a lost answer is the same error at once.
  world.fake.clear();
  world.fake.cut("newsletter-set", 0);
  const bare = await run("books", "newsletter", "--json");
  assert.equal(bare.code, 1);
  assert.equal(bare.json().code, "NETWORK_ERROR");
  assert.equal(bare.json().outcome, "unknown");
  assert.equal(world.fake.sent("newsletter-set").length, 1);
});

test("the site answers a change with an error and has made it all the same: one read says so; an error about a change that is not there stays an error", async () => {
  const error = { status: 422, body: { error: { code: "busy", message: "error performing query" } } };
  world.fake.clear();
  world.fake.override("book-rename", error, 1);
  world.site.books.find((book) => book.id === "b-110")!.title = "Made";
  const made = await run("books", "rename", "b-110", "--title", "Made", "--json");
  assert.equal(made.code, 0, made.stdout);
  assert.equal(made.json().outcome, "applied");
  assert.match(made.json().note, /^the site answered with an error, but .* reads as asked for: .*error performing query/);
  assert.deepEqual(fixturesSent(), ["book-rename", "book-get"]);

  world.fake.override("book-rename", error, 1);
  const refused = await run("books", "rename", "b-110", "--title", "Not made", "--json");
  assert.equal(refused.code, 1);
  assert.match(refused.json().error, /error performing query/);
});

test("a write is not retried over a server error, and a refusal carries the site's reason", async () => {
  world.fake.clear();
  world.fake.override("book-rename", { status: 503, body: "busy" }, 1);
  const busy = await run("books", "rename", "b-109", "--title", "Once");
  assert.equal(busy.code, 1);
  assert.match(busy.stdout, /code: BOOKSHOP_ERROR/);
  assert.equal(renames().length, 1);

  world.fake.override("book-rename", { status: 422, body: { error: { code: "title_taken", message: "another book already has this title" } } });
  const refused = await run("books", "rename", "b-109", "--title", "Taken");
  assert.equal(refused.code, 1);
  assert.match(refused.stdout, /code: BOOKSHOP_ERROR/);
  assert.match(refused.stdout, /another book already has this title/);
});

test("a write command validates its input before it sends anything, and the site's own refusal comes through", async () => {
  world.fake.clear();
  const noTitle = await run("books", "rename", "b-109");
  assert.equal(noTitle.code, 2);
  assert.match(noTitle.stdout, /needs --title <text>/);
  assert.equal(world.fake.requests.length, 0);
  const noBook = await run("books", "rename", "b-999", "--title", "x");
  assert.equal(noBook.code, 1);
  assert.match(noBook.stdout, /code: NOT_FOUND/);
});

test("the raw api command sends any declared operation, a write once, and prints the raw answer", async () => {
  world.fake.clear();
  const result = await run("api", "book-rename", "--path", "id=b-110", "-p", "title=Raw", "--json");
  assert.equal(result.code, 0, result.stdout);
  assert.equal(result.json().outcome, "accepted");
  assert.equal(result.json().answer.title, "Raw");
  assert.equal(titleOf("b-110"), "Raw");
  assert.equal(renames().length, 1);
});

test("a target comes from the flag or from the saved default, never from elsewhere: without both it is a usage error that names the command", async () => {
  world.fake.clear();
  const none = await run("books", "shelf");
  assert.equal(none.code, 2);
  assert.match(none.stdout, /no shelf given and no default saved/);
  assert.match(none.stdout, /Pass --shelf <value>/);
  assert.match(none.stdout, /bookshop-axi config set shelf <value>/);

  assert.deepEqual((await run("books", "shelf", "--shelf", "s-1", "--json")).json(), { value: "s-1", label: "s-1", from: "argument" });
  const saved = await run("config", "set", "shelf", "s-2");
  assert.equal(saved.code, 0, saved.stdout);
  assert.deepEqual((await run("books", "shelf", "--json")).json(), { value: "s-2", label: "s-2", from: "default" });
  assert.deepEqual((await run("books", "shelf", "--shelf", "s-1", "--json")).json().from, "argument");
  assert.match((await run("config")).stdout, /shelf: s-2/);
  assert.match((await run("config", "set", "shelf", "s-2")).stdout, /already set, no-op/);

  assert.equal((await run("config", "unset", "shelf")).code, 0);
  assert.equal((await run("books", "shelf")).code, 2);
  // Settings are local files: none of this sent a request.
  assert.equal(world.fake.requests.length, 0);
});

test("the concurrency of bulk commands is a setting with a default", async () => {
  assert.equal((await run("config", "--json")).json().settings.concurrency, 6);
  assert.equal((await run("config", "set", "concurrency", "3")).code, 0);
  assert.equal((await run("config", "--json")).json().settings.concurrency, 3);
  const bad = await run("config", "set", "concurrency", "0");
  assert.equal(bad.code, 2);
  assert.match(bad.stdout, /whole number from 1 to 64/);
  assert.equal((await run("config", "unset", "concurrency")).code, 0);
  assert.equal((await run("config", "--json")).json().settings.concurrency, 6);

  // A bulk command keeps that many requests in flight, no more, and its rows keep the order they were asked in.
  // (The last test of the file: the handler below replaces the fake's own for the rest of this world.)
  let inFlight = 0;
  let most = 0;
  world.fake.handle("book-get", async (request) => {
    most = Math.max(most, ++inFlight);
    await new Promise((resolve) => setTimeout(resolve, 60));
    inFlight--;
    return { body: { ...world.site.books.find((book) => book.id === request.path.split("/")[3]) } };
  });
  const ids = ["b-120", "b-121", "b-122", "b-123", "b-124", "b-125"];
  assert.equal((await run("config", "set", "concurrency", "2")).code, 0);
  const two = (await run("books", "sample", ...ids, "--out", join(world.work, "two"), "--json")).json();
  assert.deepEqual(two.files.map((file: { id: string }) => file.id), ids);
  assert.equal(most, 2);
  most = 0;
  assert.equal((await world.run(["books", "sample", ...ids, "--out", join(world.work, "five"), "--json"], { env: { BOOKSHOP_AXI_CONCURRENCY: "5" } })).code, 0);
  assert.equal(most, 5);
});
