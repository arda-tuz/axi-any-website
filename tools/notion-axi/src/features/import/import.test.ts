import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { openWorld, type TestWorld } from "../../../test/e2e/harness.ts";
import { PAGE, SOURCE, TABLE, type Imports } from "./fake.ts";

let world: TestWorld;
let site: Imports;

before(async () => {
  world = await openWorld();
  await world.signIn();
  site = world.stateOf<Imports>("import");
});

after(async () => {
  await world.close();
  assert.deepEqual(world.fake.unmatched.map((one) => `${one.method} ${one.path}`), []);
  assert.deepEqual(world.fake.problems, []);
});

const file = (name: string, text: string): string => {
  const path = join(world.work, name);
  writeFileSync(path, text);
  return path;
};
const run = async (code: number, ...args: string[]): Promise<any> => {
  const ran = await world.run([...args, "--json"]);
  assert.equal(ran.code, code, ran.stdout);
  return ran.json();
};
const requestOf = (name: string): any => Object.values(site.tasks).find((task) => task.request.fileName === name)?.request;

test("markdown is a page at once, with the title of its heading or of the file", async () => {
  const out = await run(0, "import", file("a.md", "# Başlık & <b>\n\n- x"), file("notlar içi.md", "no heading"), "--to", PAGE);
  assert.equal(out.outcome, "applied");
  assert.deepEqual(out.changed.map((row: any) => row.what), ["a.md", "notlar içi.md"]);
  const made = Object.values(site.blocks).filter((block) => block.markdown);
  assert.deepEqual(made.map((block) => block.properties.title[0][0]), ["Başlık & <b>", "notlar içi"]);
  assert.deepEqual(made[0].parent, { page_id: PAGE });
  await run(0, "import", file("b.md", "row"), "--to", TABLE);
  assert.deepEqual(Object.values(site.blocks).at(-1).parent, { data_source_id: SOURCE });
});

test("other files are uploaded, imported and waited for", async () => {
  const out = await run(0, "import", file("Ölçü tablosu.html", "<p>x</p>"), "--to", PAGE);
  assert.equal(out.outcome, "applied");
  assert.match(out.changed[0].after, /^page 'Ölçü tablosu' https:\/\/app\.notion\.com\/p\/0e0e2222/);
  const kept = Object.values(site.stored).at(-1);
  assert.deepEqual([kept?.type, kept?.bytes.toString()], ["text/html", "<p>x</p>"]);
  // A table for a database goes into it as rows.
  const rows = await run(0, "import", file("more.csv", "a,b\n1,2"), "--to", TABLE);
  assert.match(rows.changed[0].after, /^rows added to database 'Meyveler'/);
  assert.deepEqual(requestOf("more.csv").destination.type, "mergeIntoCollection");
  // Into the empty page itself, and as a private page.
  await run(0, "import", file("self.txt", "x"), "--to", PAGE, "--into");
  assert.deepEqual(requestOf("self.txt").destination.block.id, PAGE);
  await run(0, "import", file("mine.txt", "x"), "--to", "private", "--wait", "0");
  assert.deepEqual(requestOf("mine.txt").destination, { type: "createPage", importLocation: { type: "privatePage" } });
});

test("a .zip fills a page made for it, a Confluence export has a page for its log", async () => {
  await run(0, "import", file("export.zip", "PK"), "--to", PAGE);
  const zip = requestOf("export.zip");
  assert.equal(site.blocks[zip.rootPageId].properties.title[0][0], "export");
  await run(0, "import", file("space.zip", "PK"), "--to", PAGE, "--from", "confluence");
  const space = requestOf("space.zip");
  assert.equal(site.blocks[space.loggerPageId].properties.title[0][0], "space: import log");
  assert.notEqual(space.page.id, space.loggerPageId);
  await run(0, "import", file("rows.zip", "PK"), "--to", TABLE);
  assert.deepEqual([requestOf("rows.zip").rootPageId, requestOf("rows.zip").rootTableId], [SOURCE, "collection"]);
});

test("an import that fails is not called done, and a file Notion does not take is refused before anything is sent", async () => {
  const out = await run(0, "import", file("broken.docx", "x"), "--to", PAGE);
  assert.equal(out.outcome, "unknown");
  assert.match(out.note, /The file is damaged/);
  const sent = world.fake.requests.length;
  assert.match(JSON.stringify(await run(2, "import", file("notes.enex", "x"), "--to", PAGE)), /ui import evernote/);
  assert.match(JSON.stringify(await run(2, "import", file("empty.md", ""), "--to", PAGE)), /is empty/);
  assert.equal(world.fake.requests.length, sent);
  const dry = await run(0, "import", file("dry.pdf", "x"), "--to", PAGE, "--dry-run");
  assert.equal(dry.would_send.length, 3);
  assert.equal(requestOf("dry.pdf"), undefined);
});

test("clip web pages into a page", async () => {
  const out = await run(0, "import", "web", "example.com/a?b=1&c=ü", "https://example.org/", "--to", PAGE, "--title", "Bir");
  assert.equal(out.changed.length, 2);
  const sent = world.fake.sent("import-clip").at(-1)?.body as any;
  assert.deepEqual(sent.items.map((item: any) => item.title), ["Bir", "https://example.org/"]);
  assert.match(JSON.stringify(await run(2, "import", "web", "ftp://x", "--to", PAGE)), /is no web address/);
});

test("the imports of the workspace, and none", async () => {
  const out = await run(0, "import", "list", "--limit", "3");
  assert.equal(out.imports.length, 3);
  assert.equal(out.imports[0].what, "deneme.csv");
  world.fake.override("import-done", { body: { items: [] } }, 1);
  assert.match((await run(0, "import", "list")).imports, /^0 imports/);
});
