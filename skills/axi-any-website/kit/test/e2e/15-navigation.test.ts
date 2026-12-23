import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { decode } from "@toon-format/toon";
import { BOOKS, copyOf, dropCopy, edit, openWorld, problemsOf, runIn, siteKit, theProject, type Project, type TestWorld } from "./support.ts";

/**
 * Going through a site with nothing but what each output says: the members that carry it (`page`, `tabs`, `open`,
 * `place`, `actions`), the check that holds every read command to them, and the walk that follows them.
 */
let copy: Project;
let world: TestWorld;
const commands = (): string => join(copy.root, BOOKS, "commands.ts");
/** The checks read a recorded run: change the code, run the example group's tests again, and ask for the verdict. */
const verdict = async (change: (text: string) => string): Promise<string> => {
  const good = readFileSync(commands(), "utf8");
  edit(commands(), change);
  try {
    const result = await siteKit(copy, ["group", "books"]);
    return result.stdout;
  } finally {
    writeFileSync(commands(), good);
  }
};

before(async () => {
  copy = copyOf(theProject());
  world = await openWorld(copy.root);
  await world.signIn();
});

after(async () => {
  assert.deepEqual(world.fake.unmatched.map((r) => `${r.method} ${r.path}`), []);
  await world.close();
  dropCopy(copy);
});

test("an item opened from two lists says where it stood in the newest; one from no list has no place", async () => {
  const get = async (...args: string[]) => (await world.run([...args, "--json"])).json();
  assert.equal((await get("books", "view", "b-120")).place, undefined);
  await get("books", "--limit", "5");
  await get("books", "--q", "glass");
  const found = await get("books", "view", "b-101");
  assert.match(found.place.in, /^catalogue search for 'glass', in the order of the site \(`bookshop-axi books list --q glass`, read \d{4}-/);
  assert.equal(found.place.above, "nothing: it was the first row");
  assert.match((await get("books", "view", "b-105")).place.below, /^not shown yet: `bookshop-axi books --limit 5 --offset 5`$/);
  // A list that begins in the middle has rows above it: it says so, and how to see them.
  const middle = await get("books", "--limit", "5", "--offset", "10");
  assert.ok(middle.help.includes("Run `bookshop-axi books --limit 5 --offset 5` for the rows above"));
  assert.equal((await get("books", "view", middle.books[0].id)).place.above, "not shown there: `bookshop-axi books --limit 5 --offset 5`");
  // The note holds ids and labels of what was printed, readable by this user alone, and no request pays for it.
  world.fake.clear();
  await get("books", "view", "b-104");
  assert.equal(world.fake.requests.length, 2);
});

test("walk follows the outputs alone: the list, a row, the neighbour below; it only reads", async () => {
  const result = await runIn(copy, process.execPath, [join(copy.root, "node_modules", "axi-site-kit", "dist", "bin", "site-kit.js"), "walk", "--steps", "4", "--", "bookshop-axi", "books", "--limit", "3"], world.env as Record<string, string>);
  assert.equal(result.code, 0, result.stdout + result.stderr);
  const out = decode(result.stdout) as { steps: Array<{ command: string; lacks: string; sees: string }>; result: string };
  assert.deepEqual(out.steps.map((step) => step.command), ["bookshop-axi books --limit 3", "bookshop-axi books view b-101", "bookshop-axi books view b-102", "bookshop-axi books view b-103"]);
  assert.match(out.steps[1]?.sees ?? "", /row 1 of the 3 shown/);
  assert.match(out.result, /^ok/);
  const write = await siteKit(copy, ["walk", "--", "bookshop-axi", "books", "rename", "b-101", "--title", "x"]);
  assert.equal(write.code, 1);
  assert.match(write.stdout, /changes state: a walk only reads/);
});

test("verify-nav fails for a command that does not say what it is, a list without `open`, an item without `actions`, and an offer that does not exist", async () => {
  // The example's own test looks at `open` too; the check has to find it without that test.
  edit(join(copy.root, BOOKS, "books.test.ts"), (text) => text.replace(/^.*open: .*books view.*\n/m, ""));
  const undeclared = await verdict((text) => text.replace('    screen: "item",\n', ""));
  assert.match(undeclared, /`books view` does not say what its output is/);
  const blind = await verdict((text) => text.replace("      open: `${BIN} books view <id>`,\n", ""));
  assert.match(blind, /`books list` \(list\) prints no `open`/);
  const wrong = await verdict((text) => text.replace("command: `${BIN} books sample ${id} --out <folder>`", "command: `${BIN} books sampel ${id} --out <folder>`"));
  assert.match(wrong, /offers `bookshop-axi books sampel b-10\d/);
});

test("verify-nav names a change that offers --diff although no run of it could read its item, and one that hides a --diff it could keep", async () => {
  const tests = join(copy.root, BOOKS, "books.test.ts");
  const good = readFileSync(tests, "utf8");
  writeFileSync(tests, `${good}\ntest("leaving", async () => { assert.equal((await world.run(["books", "leave", "--dry-run"])).code, 0); });\n`);
  const leave = (more: string, inPlan = "") => (text: string) =>
    text
      .replace("const books: Group = {", `const leave = defineWrite(api, { spec: { path: "books leave", summary: "Leave the newsletter", examples: [\`\${BIN} books leave\`] },${more} plan: async () => ({ target: "the newsletter", effect: "left", operation: "newsletter-set", input: { body: { subscribed: "false" } }, done: "left",${inPlan} }) });\n\nconst books: Group = {`)
      .replace("rename, sample },", "rename, sample, leave },");
  try {
    assert.match(await verdict(leave("")), /`books leave` offers --diff, but its plan has no `read`: say why in `noDiff`/);
    assert.match(await verdict(leave(' noDiff: "nowhere shown",', " read: async () => ({})")), /`books leave` has a `read` in its plan and no --diff: take `noDiff` out/);
    assert.doesNotMatch(await verdict(leave(' noDiff: "nowhere shown",')), /`books leave` (offers|has)/);
  } finally {
    writeFileSync(tests, good);
  }
});

test("verify-nav on the whole project needs a recorded run of the present build", async () => {
  const ok = await siteKit(copy, ["verify-nav"]);
  assert.equal(ok.code, 0, ok.stdout);
  assert.match(ok.stdout, /3 read commands, \d+ recorded views/);
  edit(join(copy.root, "fixtures", "me.json"), (text) => `${text}\n`);
  assert.match(problemsOf(await siteKit(copy, ["verify-nav"])), /older than the build or the fixtures/);
});

// The last test of this file: it takes the place of the shop's own list.
test("lists read at the same time are all remembered: every row still has its place", async () => {
  const COUNT = 12;
  let asked = 0;
  let open = (): void => {};
  const allHere = new Promise<void>((resolve) => (open = resolve));
  // No list is answered before all have asked, so that all commands end at the same moment.
  world.fake.handle("books-list", async (request) => {
    if (++asked === COUNT) open();
    await allHere;
    const { id, title, author, year, price_cents, in_stock } = world.site.books[Number(request.query.offset)]!;
    return { body: { total: 45, items: [{ id, title, author, year, price_cents, in_stock }] } };
  });
  const lists = await Promise.all(Array.from({ length: COUNT }, async (_, offset) => (await world.run(["books", "--limit", "1", "--offset", String(offset), "--json"])).json()));
  const views = await Promise.all(lists.map(async (list) => (await world.run(["books", "view", list.books[0].id, "--json"])).json()));
  assert.deepEqual(views.filter((view) => !view.place).map((view) => view.page), []);
});
