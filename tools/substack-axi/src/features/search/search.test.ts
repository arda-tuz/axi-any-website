import assert from "node:assert/strict";
import { test } from "node:test";
import { bench, ids } from "../../../test/e2e/bench.ts";

const it = bench("search");

test("the best hits of every kind, each with the id its command takes, over two pages", async () => {
  const rows = await it.rows("top", "herb", "--all");
  assert.deepEqual(ids(rows), ["p-901", "@herb_ann", "herbs", "c-701"]);
  assert.deepEqual(rows.map((row) => row.has).slice(1, 3), ["person", "publication"]);
  assert.match(JSON.stringify(await it.ok("top", "xyzzy")), /0 hits for/);
  await it.no("VALIDATION_ERROR", "top");
});

test("each tab of the search page", async () => {
  assert.deepEqual(ids(await it.rows("recent", "herb")), ["c-701", "p-902"]);
  assert.deepEqual(ids(await it.rows("posts", "herb", "--all")), ["p-901", "p-902"]);
  assert.deepEqual((await it.rows("people", "herb")).map((row) => [row.id, row.subscribers]), [["@herb_ann", "1200"], ["@bo_sails", "-"]]);
  assert.deepEqual((await it.rows("pubs", "herb", "--all")).map((row) => [row.id, row.subscribers]), [["herbs", "Over 1,000 subscribers"], ["ships", "-"]]);
  assert.deepEqual((await it.rows("podcasts", "herb")).map((row) => [row.id, row.kind]), [["herbs", "podcast"], ["p-902", "episode"]]);
  assert.equal((await it.rows("trending"))[0].id, "winter herbs");
});

test("the filters of the post search reach the site", async () => {
  await it.rows("posts", "herb", "--in", "subscribed");
  assert.equal(it.world.fake.sent("search-posts").at(-1)?.query.filter, "subscribed");
  await it.rows("posts", "herb", "--since", "week", "--language", "en");
  const { query } = it.world.fake.sent("search-posts").at(-1) as { query: Record<string, string> };
  assert.deepEqual([query.dateRange, query.language], ["week", "en"]);
});
