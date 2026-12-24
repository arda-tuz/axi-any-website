import assert from "node:assert/strict";
import { test } from "node:test";
import { ANN, bare, bench, idOf, ME, type SearchWorld } from "./fake.ts";

const it = bench<SearchWorld>("search");
const titles = (answer: { found: Array<{ title: string }> }): string[] => answer.found.map((row) => row.title);

test("a search shows title, path, the piece of the text with the hit, the time and the id", async () => {
  const answer = await it.ok("river");
  assert.deepEqual(titles(answer as never), ["Mint", "River walk", "Sage", "Shared river plan"]);
  const [mint, walk, sage] = answer.found;
  assert.equal(mint.where, "Garden");
  assert.equal(mint.edited, "2026-05-20 12:00");
  assert.equal(mint.id, bare(idOf(2)));
  assert.match(mint.text, /^\.\.\..*river water it needs, twice a day in summer$/);
  assert.ok(mint.text.length <= 106, mint.text);
  // The title again is no news.
  assert.equal(walk.text, "");
  assert.equal(sage.where, "Garden / Plants");
  assert.equal(answer.count, "4 of 4 results");
  // One request, and nothing of the site's own marks.
  assert.equal(it.world.fake.sent("search-find").length, 1);
  assert.doesNotMatch(await it.text("river"), /gzk/);
});

test("every filter goes to the site, by names a person knows", async () => {
  assert.deepEqual(titles((await it.ok("river", "--titles")) as never), ["River walk", "Shared river plan"]);
  assert.deepEqual(titles((await it.ok("river", "--in", idOf(4))) as never), ["Sage"]);
  assert.deepEqual(titles((await it.ok("river", "--created-by", "Örnek 1", "--sort", "edited")) as never), ["Sage", "River walk", "Shared river plan"]);
  assert.deepEqual(it.sent("search-find").filters.createdBy, [ME]);
  assert.deepEqual(titles((await it.ok("--edited-by", ANN)) as never), ["Mint"]);
  assert.deepEqual(titles((await it.ok("--since", "2026-05-11", "--until", "2026-05-12")) as never), ["Sage", "Plants"]);
  assert.deepEqual(titles((await it.ok("--created-since", "2026-05-04")) as never), ["Mint"]);
  const databases = await it.ok("--databases");
  assert.deepEqual([databases.found.length, databases.found[0].title, databases.found[0].kind], [1, "Plants", "database"]);
  assert.deepEqual(titles((await it.ok("--verified")) as never), ["Mint"]);
  assert.deepEqual(titles((await it.ok("--archived")) as never), ["Old river map"]);
  assert.deepEqual(titles((await it.ok("river", "--teamspace", "0e0e54ea-524f-40d5-875b-933f8a350c9e")) as never), ["Shared river plan"]);
  assert.match((await it.ok("--since", "7d")).view, /edited since \d{4}-\d\d-\d\d/);
  await it.no("VALIDATION_ERROR", "--since", "someday");
});

test("a long list: the site counts to 100, and the rows below come without a double", async () => {
  const first = await it.ok("--in", idOf(8), "--sort", "created-first", "--limit", "60");
  assert.equal(first.count, "60 of 100 or more results (the site counts no further)");
  const after = /--after (\S+)`/.exec(JSON.stringify(first.help))?.[1] as string;
  const second = await it.ok("--in", idOf(8), "--sort", "created-first", "--limit", "60", "--after", after);
  assert.equal(new Set([...first.found, ...second.found].map((row) => row.id)).size, 120);
  const all = await it.ok("--in", idOf(8), "--all", "--snippet", "0");
  assert.equal(all.found.length, 131);
  assert.match(all.count, /^131 of 131/);
});

test("nothing found, columns, and no words at all", async () => {
  assert.match((await it.ok("walrus")).found, /^0 results match 'walrus'/);
  assert.deepEqual(Object.keys((await it.ok("river", "--fields", "title,created")).found[0]), ["title", "created", "id"]);
  assert.match((await it.ok("--limit", "2")).view, /last edited first/);
});

test("people by name, and the search of the MCP server with what it refuses", async () => {
  assert.deepEqual((await it.ok("ann", "--people")).people, [{ name: 'Ann "Mint" Herb', email: "ann@example.com", id: bare(ANN) }]);
  assert.match((await it.ok("nobody", "--people")).people, /^0 people/);
  const semantic = await it.ok("river", "--semantic", "--limit", "2");
  assert.deepEqual(semantic.found.map((row: { title: string }) => row.title), ["Mint", "River walk"]);
  const refused = await it.ok("river", "--semantic", "--edited-by", "me");
  assert.match(JSON.stringify(refused.notices), /No search was run/);
  assert.doesNotMatch(JSON.stringify(refused.notices), /https/);
  await it.no("VALIDATION_ERROR", "river", "--semantic", "--databases");
});
