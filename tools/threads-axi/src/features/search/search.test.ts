import assert from "node:assert/strict";
import { test } from "node:test";
import { bench, ids } from "../../../test/e2e/bench.ts";
import { FIRST, LATER, POEM, SHIP } from "../../../test/e2e/threads.ts";

const it = bench("search");

test("posts by words, by both tabs, with the community of that name", async () => {
  assert.deepEqual(ids(await it.rows("posts", "mint")), [POEM, LATER]);
  assert.deepEqual(ids(await it.rows("posts", "mint", "--order", "recent")), [LATER, POEM]);
  assert.equal(it.sent("search-posts").recent, 1);
  assert.deepEqual(ids(await it.rows("posts", "a", "--limit", "3")).length, 3);
  assert.match((await it.ok("posts", "herbs")).community_of_this_name, /Herb Threads \(herbs\).*communities read herbs/);
  assert.match(JSON.stringify(await it.ok("posts", "zebra")), /0 posts/);
  assert.deepEqual(ids(await it.rows("posts", "Mine", "died")), [FIRST]);
  assert.deepEqual(ids(await it.rows("posts", "garden that")), [SHIP]);
  await it.no("VALIDATION_ERROR", "posts");
});

test("people by name; the words the box suggests", async () => {
  const [ann] = await it.rows("people", "herb");
  assert.deepEqual([ann.id, ann.name, ann.followers, ann.verified], ["@herb_ann", "Ann Herb", 5120, "yes"]);
  assert.deepEqual((await it.rows("suggest", "her")).map((row: any) => [row.id, row.kind, row.name, row.posts, row.open]), [["herbs", "community", "-", 37, "threads-axi communities read herbs"], ["herring", "words", "-", "-", "threads-axi search posts herring"], ["@herb_ann", "person", "Ann Herb", "-", "threads-axi people view @herb_ann"]]);
  // Threads often gives no words, and the box is full of people all the same.
  assert.deepEqual(ids(await it.rows("suggest", "harbor")), ["@harbor.news"]);
  assert.match(JSON.stringify(await it.ok("suggest", "zebra")), /0 suggestions/);
});
