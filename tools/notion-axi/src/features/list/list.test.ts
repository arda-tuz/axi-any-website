import assert from "node:assert/strict";
import { test } from "node:test";
import { bare, bench, idOf } from "../search/fake.ts";
import type { ListWorld } from "./fake.ts";

const it = bench<ListWorld>("list");
const TEAM = "0e0e54ea524f40d5875b933f8a350c9e";

test("the pages opened last, page by page", async () => {
  const first = await it.ok("--limit", "12");
  assert.deepEqual([first.pages.length, first.pages[0].title, first.pages[0].opened], [12, "Page 1", "2026-05-20 12:00"]);
  const after = /--after (\S+)`/.exec(JSON.stringify(first.help))?.[1] as string;
  const rest = await it.ok("recent", "--limit", "50", "--after", after);
  assert.deepEqual([rest.pages.length, rest.pages[0].title, rest.pages.at(-1).title], [18, "Page 13", "Page 30"]);
});

test("every column of the pages opened last, each from its own field", async () => {
  const { pages } = await it.ok("--limit", "3");
  const [one] = pages;
  const visit = it.state.visits[0] as { id: string; at: number };
  assert.equal(one.id, bare(visit.id));
  assert.equal(one.opened, new Date(visit.at).toISOString().slice(0, 16).replace("T", " "));
  assert.notEqual(one.edited, one.opened);
  assert.match(one.edited, /^2026-/);
  assert.deepEqual(Object.keys(one).filter((name) => !["kind", "where"].includes(name)), ["title", "opened", "edited", "id"]);
});

test("favorites, private and shared pages, in the order of the sidebar", async () => {
  assert.deepEqual((await it.ok("favorites")).pages, [{ title: "Mint", kind: "page", id: bare(idOf(2)) }, { title: "Plants", kind: "database", id: bare(idOf(4)) }]);
  const first = await it.ok("private", "--limit", "1");
  assert.equal(first.pages[0].title, "Garden");
  const after = /--after (\S+)`/.exec(JSON.stringify(first.help))?.[1] as string;
  assert.deepEqual((await it.ok("private", "--after", after)).pages, [{ title: "Empty", id: bare(idOf(8)) }]);
  assert.match((await it.ok("shared")).pages, /^0 pages/);
});

test("teamspaces, and the pages of one by its name", async () => {
  const [team] = (await it.ok("teamspaces")).teamspaces;
  assert.deepEqual([team.id, team.joined, team.role, team.pages], [TEAM, "yes", "owner", 2]);
  assert.match((await it.ok("teamspaces", "walrus")).teamspaces, /^0 teamspaces/);
  assert.match(JSON.stringify(await it.ok("teamspace", "deneme A")), /pages of the teamspace 'deneme A/);
  assert.match(await it.no("NOT_FOUND", "teamspace", "walrus"), /deneme A/);
});

test("the tree below a page: levels, order, rows only when asked for", async () => {
  const tree = await it.ok("tree", idOf(1));
  assert.match(tree.count, /pages and databases below it, beside \d+ database rows?$/);
  // What stands in a column comes after what stands on the page itself; the column is no level.
  assert.deepEqual(tree.pages.map((row: { level: number; title: string; has?: string }) => [row.level, row.title, row.has]), [[1, "River walk", ""], [1, "Plants", "1 row"], [1, "Mint", ""], [2, "Mint tea", ""], [3, "Mint tea, cold", ""]]);
  const short = await it.ok("tree", idOf(1), "--depth", "1");
  assert.equal(short.pages.at(-1).has, "2 more below");
  assert.deepEqual((await it.ok("tree", idOf(1), "--rows")).pages.map((row: { title: string }) => row.title), ["River walk", "Plants", "Sage", "Mint", "Mint tea", "Mint tea, cold"]);
  assert.match((await it.ok("tree", idOf(3))).pages, /^0 pages below 'River walk'/);
  // One request for the tree.
  it.world.fake.clear();
  await it.ok("tree", idOf(1));
  assert.equal(it.world.fake.sent("list-find").length, 1);
});

test("the library is every page, and meetings are the meeting notes", async () => {
  const library = await it.ok("library", "--limit", "3");
  assert.match(library.page, /\/library$/);
  assert.equal(library.found.length, 3);
  assert.deepEqual((await it.ok("meetings")).meetings, [{ title: "Weekly", made: "2026-05-04 09:00", edited: "2026-05-04 10:00", by: "0e0e70ff6bc848e08cd06c882077435f", id: bare(idOf(9)) }]);
  assert.match((await it.ok("meetings", "--title", "walrus")).meetings, /^0 meeting notes/);
  assert.equal(it.sent("mcp-meetings").params.arguments.filter.filters[0].property, "title");
});

test("the home view names five recent pages and the favorites", async () => {
  const home = (await it.world.run(["--json"])).json() as { recent: string; favorites: string };
  assert.equal(home.recent, "Garden; Mint; River walk");
  assert.equal(home.favorites, "Mint; Plants");
});
