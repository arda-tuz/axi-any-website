import assert from "node:assert/strict";
import { test } from "node:test";
import { bench, changed, ids } from "../../../test/e2e/bench.ts";
import { POEM } from "../../../test/e2e/threads.ts";
import type { DraftState } from "./fake.ts";

const it = bench("drafts");
const drafts = (): any[] => it.world.stateOf<DraftState>("drafts").drafts;
const [HALF, TIMED, PICTURED] = ["1172000000000001", "1172000000000002", "1172000000000003"];

test("a draft is kept, changed, given a time, and deleted", async () => {
  await it.ok("save", "--text", "One\n---\nTwo", "--quotes", POEM, "--topic", "herbs", "--who", "followers");
  const [made] = drafts();
  assert.deepEqual(made.items.map((one: any) => one.text), ["One", "Two"]);
  assert.deepEqual([made.items[0].tag_header.display_text, made.items[1].tag_header, made.reply_control], ["herbs", null, "FOLLOWERS_ONLY"]);
  // A change replaces the draft at Threads: quote and topic are sent again.
  await it.ok("edit", made.id, "--text", "Once\n---\nTwice");
  assert.deepEqual([made.items[0].text, made.items[0].tag_header.display_text, Boolean(made.items[0].quoted_post_id), made.reply_control], ["Once", "herbs", true, "FOLLOWERS_ONLY"]);
  const timed = await it.ok("reschedule", made.id, "--at", "2030-01-05 09:30");
  assert.equal(changed(timed).publishes, "2030-01-05 09:30 UTC");
  assert.equal(made.schedule_publish_time, Date.UTC(2030, 0, 5, 9, 30) / 1000);
  assert.deepEqual(changed(await it.ok("unschedule", made.id)), { publishes: "not by itself" });
  assert.match((await it.ok("unschedule", made.id)).result, /no-op/);
  await it.ok("delete", made.id);
  assert.ok(!drafts().includes(made));
  const later = await it.ok("schedule", "--text", "Later", "--at", "2030-02-01 00:00");
  assert.deepEqual(changed(later), { id: drafts()[0].id, publishes: "2030-02-01 00:00 UTC" });
  assert.ok(later.help.includes(`Undo for good: \`threads-axi drafts delete ${drafts()[0].id}\``), JSON.stringify(later.help));
  assert.deepEqual([drafts()[0].items[0].text, drafts()[0].schedule_publish_status], ["Later", "SCHEDULED"]);
  assert.match((await it.no("VALIDATION_ERROR", "schedule", "--text", "Late", "--at", "2020-01-01")).error, /in the past/);
  // A day that no calendar has is no other day.
  const sent = it.world.fake.sent("drafts-schedule").length;
  for (const at of ["soon", "2030-02-30", "2030-02-29 10:00", "2030-13-01", "2030-01-05 25:00", "2030-01-05 09:61", "Feb 30 2030"]) await it.no("VALIDATION_ERROR", "reschedule", TIMED, "--at", at);
  assert.equal(it.world.fake.sent("drafts-schedule").length, sent);
  assert.match((await it.no("VALIDATION_ERROR", "edit", PICTURED, "--text", "x")).error, /would be lost/);
  await it.no("NOT_FOUND", "delete", "1");
});

test("the drafts and the scheduled posts are two lists", async () => {
  const list = await it.rows("list");
  const half = list.find((row: any) => row.id === HALF);
  assert.deepEqual([half.text, half.posts, half.quotes], ["Half a thought --- The other half", 2, POEM]);
  assert.match(list.find((row: any) => row.id === PICTURED).text, /\(with 1 file\)/);
  assert.ok(!ids(list).includes(TIMED));
  const later = (await it.rows("scheduled")).find((row: any) => row.id === TIMED);
  assert.deepEqual([later.text, later.publishes, later.status], ["Happy new year", "2030-01-01 00:00", "scheduled"]);
});

test("a time that Threads sets and answers with an error is reported as set", async () => {
  const { stumbles } = it.world.stateOf<DraftState>("drafts").world;
  stumbles.add("drafts-schedule");
  const moved = await it.ok("reschedule", TIMED, "--at", "2030-03-01 08:00");
  assert.deepEqual([moved.outcome, changed(moved)], ["applied", { publishes: "2030-03-01 08:00 UTC" }]);
  assert.match(moved.note, /Error performing query/);
  stumbles.add("drafts-schedule");
  assert.deepEqual(changed(await it.ok("unschedule", TIMED)), { publishes: "not by itself" });
  // Two requests make a scheduled post; the second one stumbles.
  stumbles.add("drafts-schedule");
  const made = await it.ok("schedule", "--text", "deneme", "--at", "2030-04-01");
  assert.deepEqual(changed(made), { id: drafts()[0].id, publishes: "2030-04-01 00:00 UTC" });
  // The first one stumbles: the draft is there, without a time.
  stumbles.add("drafts-create");
  const half = await it.no("THREADS_ERROR", "schedule", "--text", "deneme halb", "--at", "2030-04-01");
  assert.deepEqual([half.outcome, half.now], ["partial", { id: drafts()[0].id, publishes: "not by itself" }]);
  assert.match(JSON.stringify(half.help), new RegExp(`drafts reschedule ${drafts()[0].id} --at .*2030-04-01`));
});
