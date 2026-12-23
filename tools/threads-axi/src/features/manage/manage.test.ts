import assert from "node:assert/strict";
import { test } from "node:test";
import { bench, changed, ids } from "../../../test/e2e/bench.ts";
import { KEPT, LATER, MINE, OLD, ONMINE, worldOf, type Threads } from "../../../test/e2e/threads.ts";

const it = bench("manage");
const site = (): Threads => worldOf(it.world.fake);

test("pin, hide the counts, archive, each with its way back", async () => {
  for (const [on, off, state, key] of [["pin", "unpin", "pinned", "pinned"], ["hide-likes", "show-likes", "counts hidden", "hidden"]] as const) {
    assert.deepEqual(changed(await it.ok(on, MINE)), { [state]: "yes" });
    assert.equal(site().posts[MINE][key], true);
    assert.match((await it.ok(on, MINE)).result, /no-op/);
    assert.deepEqual(changed(await it.ok(off, MINE)), { [state]: "no" });
    assert.equal(site().posts[MINE][key], false);
  }
  assert.deepEqual(changed(await it.ok("archive", MINE)), { archived: "yes" });
  assert.equal(site().posts[MINE].archived, true);
  assert.deepEqual(changed(await it.ok("unarchive", MINE)), { archived: "no" });
  assert.match((await it.no("VALIDATION_ERROR", "pin", KEPT)).error, /is not yours/);
  await it.no("VALIDATION_ERROR", "archive", KEPT);
});

test("the archive", async () => {
  await it.ok("archive", MINE);
  assert.deepEqual(ids(await it.rows("archived", "--all")), [MINE, OLD]);
  // An archived post answers no request for one post; it is found in the archive, on its second page too.
  assert.match(JSON.stringify(await it.no("VALIDATION_ERROR", "pin", OLD)), /in your archive.*manage unarchive/);
  await it.ok("unarchive", OLD);
  await it.ok("unarchive", MINE);
  assert.match(JSON.stringify(await it.ok("archived")), /0 posts/);
});

test("a reply is pinned and hidden below an own post, and back", async () => {
  assert.deepEqual(changed(await it.ok("pin-reply", ONMINE)), { pinned: "yes" });
  assert.deepEqual(changed(await it.ok("unpin-reply", ONMINE)), { pinned: "no" });
  assert.deepEqual(changed(await it.ok("hide-reply", ONMINE)), { hidden: "yes" });
  assert.deepEqual(changed(await it.ok("show-reply", ONMINE)), { hidden: "no" });
  assert.match((await it.no("VALIDATION_ERROR", "pin-reply", MINE)).error, /is no reply/);
  // Threads hides only what others wrote, and its own words say so.
  assert.match((await it.no("THREADS_ERROR", "hide-reply", LATER)).error, /Cannot hush this post/);
});

test("who can reply is chosen after publishing, and replies wait for a yes", async () => {
  assert.deepEqual(changed(await it.ok("options", MINE, "--who", "mentioned", "--approval", "on")), { who_can_reply: "mentioned", replies_wait_for_your_yes: "yes" });
  assert.deepEqual([site().posts[MINE].who, site().posts[MINE].asks], ["mentioned_only", true]);
  // The page sends both choices each time: the one that is not named stays.
  const back = await it.ok("options", MINE, "--who", "everyone");
  assert.deepEqual([changed(back), site().posts[MINE].asks], [{ who_can_reply: "everyone" }, true]);
  assert.match(back.help[0], new RegExp(`Undo: \`threads-axi manage options ${MINE} --who mentioned --approval on\``));
  assert.match((await it.ok("options", MINE, "--approval", "on")).result, /no-op/);
  await it.no("VALIDATION_ERROR", "options", MINE);
  assert.match((await it.no("VALIDATION_ERROR", "options", KEPT, "--who", "everyone")).error, /is not yours/);
  assert.match((await it.no("VALIDATION_ERROR", "options", LATER, "--who", "everyone")).error, /is a reply/);

  Object.assign(site().posts, { DWait000021: { ...site().posts[ONMINE], text: "May I?", waits: "pending", at: 1_794_900_000 }, DWait000022: { ...site().posts[ONMINE], text: "Buy pots", waits: "pending", at: 1_794_800_000 } });
  assert.deepEqual((await it.rows("pending", MINE, "--all")).map((row: any) => [row.id, row.by, row.text]), [["DWait000021", "@herb_ann", "May I?"], ["DWait000022", "@herb_ann", "Buy pots"]]);
  // The second one stands on the second part.
  assert.deepEqual(changed(await it.ok("ignore", MINE, "DWait000022")), { reply: "ignored" });
  assert.deepEqual(changed(await it.ok("approve", MINE, "DWait000021")), { reply: "seen by others" });
  assert.match((await it.ok("ignore", MINE, "DWait000022")).result, /no-op/);
  assert.deepEqual(ids(await it.rows("pending", MINE, "--ignored")), ["DWait000022"]);
  assert.match(JSON.stringify(await it.ok("pending", MINE)), /0 replies/);
  await it.no("NOT_FOUND", "approve", MINE, ONMINE);
});

test("a change that was answered with an error is read back before anything is said", async () => {
  site().stumbles.add("manage-pin");
  const made = await it.ok("pin", MINE);
  assert.deepEqual([made.outcome, changed(made)], ["applied", { pinned: "yes" }]);
  await it.ok("unpin", MINE);
  // Threads turned it away: the state is as before, and both are said.
  const not = await it.no("THREADS_ERROR", "hide-reply", LATER);
  assert.deepEqual([not.outcome, not.now, not.read_back], ["not applied", { hidden: "no" }, "yes, after the error"]);
});
