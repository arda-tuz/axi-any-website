import assert from "node:assert/strict";
import { test } from "node:test";
import { bare, bench, idOf } from "../search/fake.ts";
import type { FavoriteWorld } from "./fake.ts";

const it = bench<FavoriteWorld>("favorite");
const id = (n: number): string => bare(idOf(n));

test("pages become favorites, change places and leave again", async () => {
  const added = await it.ok("add", idOf(4), idOf(5), "--after", idOf(1));
  assert.equal(added.outcome, "applied");
  assert.deepEqual(it.state.ids, [1, 4, 5, 2, 3].map(id));
  await it.ok("move", idOf(3), "--first");
  await it.ok("move", idOf(1), "--last");
  assert.deepEqual(it.state.ids, [3, 4, 5, 2, 1].map(id));
  assert.deepEqual((await it.ok()).pages.map((row: { title: string }) => row.title), ["Page 3", "Page 4", "Page 5", "Page 2", "Page 1"]);
  await it.ok("remove", idOf(4), idOf(5));
  assert.deepEqual(it.state.ids, [3, 2, 1].map(id));
});

test("a dry run sends nothing, a place is needed to move, and an unknown page is an error", async () => {
  const before = [...it.state.ids];
  assert.match(await it.text("remove", idOf(1), "--dry-run"), /nothing was sent/);
  assert.match(await it.no("VALIDATION_ERROR", "move", idOf(1)), /--first/);
  await it.no("VALIDATION_ERROR", "add", idOf(1), "--first", "--last");
  await it.no("NOT_FOUND", "add", idOf(404));
  assert.deepEqual(it.state.ids, before);
});

test("without favorites the list says so", async () => {
  it.state.ids = [];
  assert.match((await it.ok("list")).pages, /^0 pages/);
});
