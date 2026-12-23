import assert from "node:assert/strict";
import { test } from "node:test";
import { bench, ids } from "../../../test/e2e/bench.ts";
import { ANN, BO, CEM } from "../../../test/e2e/substack.ts";
import type { PeopleState } from "./fake.ts";

const it = bench("people");
const state = (): PeopleState => it.world.stateOf<PeopleState>("people");

test("a profile: who somebody is, what they write, and what is between the two of you", async () => {
  const ann = await it.ok("view", "@herb_ann");
  assert.deepEqual([ann.person.subscribers, ann.person.followers], ["1.2K subscribers", 340]);
  assert.match(ann.person.writes[0], /herbs "Herb Letter" \(admin\)/);
  assert.equal(ann.person.you, "you follow, takes messages");
  assert.match(JSON.stringify(ann), /chat list herbs/);
  assert.ok(ann.actions.some((act: any) => act.command === "substack-axi people unfollow @herb_ann"));
  const bo = await it.ok("view", "https://substack.com/@bo_sails");
  assert.match(JSON.stringify(bo), /herb_ann/);
  assert.match((await it.ok("view")).person.reads, /^1 publication:/);
  await it.no("NOT_FOUND", "view", "@nobody_here");
});

test("the tabs of a profile", async () => {
  const all = await it.ok("notes", "@bo_sails", "--all");
  assert.deepEqual(ids(all.items), ["p-901", "c-701", "p-903"]);
  assert.match(all.items[0].why, /^their latest post/);
  assert.match(JSON.stringify(all.view), /below their latest post/);
  assert.deepEqual((await it.rows("podcasts", "@herb_ann")).map((row) => [row.id, row.title, row.by, row.link]), [["herbs", "Herbs Aloud", "Ann Herb", "https://herbs.substack.com/podcast"]]);
  assert.match(JSON.stringify(await it.ok("podcasts", "@bo_sails")), /0 podcasts/);
  assert.deepEqual(ids(await it.rows("notes", "@bo_sails", "--only", "notes")), ["c-701"]);
  assert.deepEqual(ids(await it.rows("posts", "@herb_ann", "--all")), ["p-902", "p-901"]);
  assert.deepEqual(ids(await it.rows("replies", "@bo_sails")), ["c-702"]);
  assert.deepEqual(ids(await it.rows("likes", "@bo_sails")), ["p-901"]);
  assert.deepEqual(ids(await it.rows("search", "@bo_sails", "wood")), ["c-701"]);
  assert.match(JSON.stringify(await it.ok("search", "@bo_sails", "stone")), /0 hits/);
  const reads = await it.rows("reads", "@bo_sails");
  assert.deepEqual([reads[0].id, reads[0].about, reads[0].by], ["herbs", "One herb", "@herb_ann (Ann Herb)"]);
});

test("whom Substack suggests, whom you block, and followers through the page", async () => {
  const suggested = await it.rows("suggested");
  assert.deepEqual(suggested.map((row) => [row.id, row.why]), [["@bo_sails", "followed by @herb_ann"], ["@cem_quiet", "-"]]);
  assert.deepEqual(await it.rows("blocked"), [{ id: "@cem_quiet", name: "Cem Quiet", state: "blocked" }]);
  assert.match((await it.no("NEEDS_BROWSER", "followers", "@bo_sails")).steps[0], /@bo_sails\/followers/);
  assert.match((await it.no("NEEDS_BROWSER", "followers", "@bo_sails", "--following")).steps[0], /@bo_sails\/following/);
});

test("follow, mute and block, each with its way back", async () => {
  const { world, muted, blocked } = state();
  assert.equal((await it.ok("follow", "@herb_ann")).outcome, "no-op");
  assert.equal((await it.ok("follow", "@bo_sails")).outcome, "applied");
  assert.deepEqual([...world.following], [ANN, BO]);
  await it.ok("unfollow", "@bo_sails");
  assert.deepEqual([...world.following], [ANN]);
  await it.ok("mute", "@bo_sails");
  assert.ok(muted.has(BO) && !blocked.has(BO));
  await it.ok("unmute", "@bo_sails");
  assert.ok(!muted.has(BO));
  await it.ok("block", "@bo_sails", "--dry-run");
  assert.ok(!blocked.has(BO));
  await it.ok("block", "@bo_sails");
  await it.ok("unblock", "@bo_sails");
  assert.deepEqual([...blocked], [CEM]);
  await it.no("VALIDATION_ERROR", "follow", "me");
});
