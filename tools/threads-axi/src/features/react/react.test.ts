import assert from "node:assert/strict";
import { test } from "node:test";
import { bench, changed, ids } from "../../../test/e2e/bench.ts";
import { OWNPOLL, POEM, POLL, SHIP, worldOf, type Threads } from "../../../test/e2e/threads.ts";

const it = bench("react");
const site = (): Threads => worldOf(it.world.fake);

test("like and repost, each with its way back, and no second change", async () => {
  for (const [on, off, state] of [["like", "unlike", "liked"], ["repost", "unrepost", "reposted"]] as const) {
    assert.deepEqual(changed(await it.ok(on, POEM)), { [state]: "yes" });
    assert.equal(site().posts[POEM][state], true);
    assert.match((await it.ok(on, POEM)).result, /no-op/);
    assert.match((await it.ok(on, POEM, "--dry-run")).result, /no-op/);
    assert.deepEqual(changed(await it.ok(off, POEM)), { [state]: "no" });
    assert.equal(site().posts[POEM][state], false);
  }
  assert.equal(site().writes.length, 4);
  const dry = await it.ok("like", POEM, "--dry-run");
  assert.match(JSON.stringify(dry), /Mint grows everywhere/);
  assert.equal(site().writes.length, 4);
});

test("a post that must not be reposted is refused before anything is sent", async () => {
  assert.match((await it.no("VALIDATION_ERROR", "repost", SHIP)).error, /does not allow a repost/);
  assert.ok(!site().writes.some((one) => one.of === "react-repost" && one.sent.mediaID === site().post(SHIP).pk));
});

test("a vote goes to the answer that was named; the own poll and a second vote are refused", async () => {
  assert.match(JSON.stringify((await it.no("VALIDATION_ERROR", "vote", POLL, "--option", "Milk")).help), /1 Tea, 2 Coffee/);
  assert.match((await it.no("VALIDATION_ERROR", "vote", POEM, "--option", "1")).error, /has no poll/);
  assert.match((await it.no("VALIDATION_ERROR", "vote", OWNPOLL, "--option", "1")).error, /your own poll/);
  assert.deepEqual(changed(await it.ok("vote", POLL, "--option", "coffee")), { vote: "Coffee" });
  assert.equal(it.sent("react-vote").voteIndex, 1);
  assert.equal(site().posts[POLL].poll.tallies[1].count, 6);
  assert.match((await it.ok("vote", POLL, "--option", "2")).result, /no-op/);
  assert.match((await it.no("VALIDATION_ERROR", "vote", POLL, "--option", "1")).error, /voted "Coffee" already/);
});

test("the posts the account liked", async () => {
  assert.match(JSON.stringify(await it.ok("likes")), /0 posts/);
  await it.ok("like", POEM);
  await it.ok("like", POLL);
  assert.deepEqual(ids(await it.rows("--all")), [POLL, POEM]);
  assert.equal((await it.rows("likes", "--limit", "1"))[0].you, "liked, saved");
});
