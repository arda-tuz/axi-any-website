import assert from "node:assert/strict";
import { test } from "node:test";
import { bench, changed, ids } from "../../../test/e2e/bench.ts";
import { POEM, POLL, worldOf } from "../../../test/e2e/threads.ts";

const it = bench("communities");

test("the own communities, the suggested ones, and those by words", async () => {
  assert.deepEqual((await it.rows("mine")).map((row: any) => [row.id, row.title, row.members, row.you]), [["herbs", "Herb Threads", 4100, "member"], ["books", "Book Threads", 88000, "member"]]);
  assert.deepEqual((await it.rows("explore")).map((row: any) => [row.id, row.you]), [["herbs", "member"], ["sailing", "-"], ["books", "member"]]);
  // A topic without members stands in Threads' answer, not in the list.
  assert.deepEqual((await it.rows("find", "herb")).map((row: any) => [row.id, row.new_posts, row.you]), [["herbs", 37, "member"]]);
});

test("a community: what it is, its posts and its members", async () => {
  const one = await it.ok("view", "herbs");
  assert.deepEqual([one.community.title, one.community.members, one.community.known_members, one.community.you], ["Herb Threads", 4100, ["@herb_ann"], "member"]);
  assert.ok(one.actions.some((act: any) => act.command === "threads-axi communities leave herbs"));
  assert.deepEqual(ids(await it.rows("herbs", "--all")), [POEM, POLL]);
  assert.equal(it.sent("communities-posts").tagID, "7001");
  assert.deepEqual(ids(await it.rows("read", "herbs", "--order", "recent", "--all")), [POLL, POEM]);
  const people = await it.ok("members", "Book", "Threads", "--all");
  assert.deepEqual(ids(people.people), ["@herb_ann", "@bo_sails", "@harbor.news"]);
  assert.match((await it.no("NOT_FOUND", "view", "zebra")).error, /no community is called "zebra"/);
  assert.match(JSON.stringify((await it.no("NOT_FOUND", "view", "herb")).help), /herbs \(Herb Threads\)/);
});

test("join and leave keep the other communities", async () => {
  const world = worldOf(it.world.fake);
  assert.deepEqual(changed(await it.ok("join", "Sailing")), { member: "yes" });
  assert.deepEqual(world.joined, ["7001", "7003", "7002"]);
  assert.match((await it.ok("join", "sailing")).result, /no-op/);
  assert.deepEqual(changed(await it.ok("leave", "herbs")), { member: "no" });
  assert.deepEqual(world.joined, ["7003", "7002"]);
  assert.match((await it.ok("leave", "herbs")).result, /no-op/);
});
