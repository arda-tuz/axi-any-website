import assert from "node:assert/strict";
import { test } from "node:test";
import { bench, ids } from "../../../test/e2e/bench.ts";
import { worldOf } from "../../../test/e2e/substack.ts";
import { THREAD } from "./fake.ts";

const it = bench("feed");

test("the home feed: notes, posts and chats in the page's order, why each is there, and the next page", async () => {
  const first = await it.ok("list");
  assert.deepEqual(ids(first.items), ["c-701", "p-901", `cp-${THREAD}`]);
  assert.equal(first.items[0].why, "restacked by @herb_ann, @bo_sails");
  assert.match(first.items[0].has, /poll .*Oak 13, Pine 5; 18 votes.*image/);
  assert.equal(first.items[1].why, "liked by @herb_ann");
  assert.deepEqual([first.items[2].likes, first.items[2].replies], [6, 5]);
  const next = /--after (\S+?)`/.exec(JSON.stringify(first))?.[1] as string;
  assert.ok(next, JSON.stringify(first));
  assert.deepEqual(ids(await it.rows("list", "--after", next)), ["p-903", "c-705"]);
  await it.no("VALIDATION_ERROR", "list", "--after", "made-up");
});

test("--limit gives exactly that many and goes on after the last one printed", async () => {
  const first = await it.ok("list", "--limit", "2");
  assert.equal(first.items.length, 2);
  const next = /--after (\S+?)`/.exec(JSON.stringify(first))?.[1] as string;
  assert.deepEqual(ids(await it.rows("list", "--limit", "2", "--after", next)), [`cp-${THREAD}`, "p-903"]);
});

test("the other tabs by the name the page gives them", async () => {
  assert.deepEqual(ids(await it.rows("tabs")), ["for-you", "following", "food"]);
  assert.deepEqual(ids(await it.rows("list", "--tab", "following")), ["p-902"]);
  assert.deepEqual(ids(await it.rows("list", "--tab", "food")), ["p-901"]);
  await it.no("VALIDATION_ERROR", "list", "--tab", "nosuch");
});

test("hide a note and take that back", async () => {
  await it.ok("hide", "c-701");
  await it.ok("unhide", "c-701");
  assert.deepEqual(worldOf(it.world.fake).writes.map((one) => [one.of, one.path]), [["feed-hide", "/api/v1/note/c-701/hide"], ["feed-unhide", "/api/v1/note/c-701/hide"]]);
});
