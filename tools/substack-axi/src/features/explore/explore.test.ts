import assert from "node:assert/strict";
import { test } from "node:test";
import { bench, ids } from "../../../test/e2e/bench.ts";

const it = bench("explore");

test("a leaderboard: of a topic by name, with its places counted on over the pages", async () => {
  const rows = await it.rows("leaders", "--topic", "food", "--ranking", "rising", "--all");
  // The site gives 25 places a page: the first of the second page is the 26th.
  assert.deepEqual(rows.map((row) => [row.rank, row.id]), [[1, "herbs"], [26, "ships"]]);
  assert.equal(rows[0].by, "@herb_ann (Ann Herb)");
  assert.equal(rows[1].by, "Bo Sails");
  assert.match(it.world.fake.sent("explore-leaders").at(-1)?.path ?? "", /14\/trending/);
  assert.match(JSON.stringify(await it.ok("leaders", "--topic", "Travel")), /0 publications/);
  await it.no("VALIDATION_ERROR", "leaders", "--topic", "nosuch");
});

test("the topics, what Substack recommends, and what there is to listen to", async () => {
  assert.deepEqual(ids(await it.rows("topics")), ["food", "travel"]);
  assert.equal((await it.rows("recommended"))[0].address, "https://herbs.substack.com");
  const shelves = await it.rows("listen");
  assert.deepEqual(shelves.map((row) => [row.id, row.shelf, row.kind]), [["p-902", "New episodes", "podcast"], ["ships", "Shows", "show"]]);
});
