import assert from "node:assert/strict";
import { test } from "node:test";
import { bench, ids } from "../../../test/e2e/bench.ts";
import type { ExploreState } from "./fake.ts";

const it = bench("explore");

test("the trends, and none on some days; the people Threads suggests", async () => {
  assert.match(JSON.stringify(await it.ok("trends")), /0 trends for this account and country/);
  it.world.stateOf<ExploreState>("explore").trends.push({ id: "t1", trend: { title: "Rain in May", query: "rain may", summary: "Everybody talks about the rain", post_count: "1200" } });
  assert.deepEqual((await it.rows()).map((row: any) => [row.id, row.title, row.about, row.posts]), [["rain may", "Rain in May", "Everybody talks about the rain", "1200"]]);
  assert.deepEqual(ids(await it.rows("people", "--all")), ["@herb_ann", "@harbor.news"]);
  assert.equal((await it.rows("people"))[0].bio, "Grows things &amp; sells them");
});
