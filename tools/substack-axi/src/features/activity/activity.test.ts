import assert from "node:assert/strict";
import { test } from "node:test";
import { bench, ids } from "../../../test/e2e/bench.ts";
import type { ActivityState } from "./fake.ts";

const it = bench("activity");

test("activity list says who did what to which of your things, and goes on where it ended", async () => {
  const first = await it.ok("list");
  assert.deepEqual(ids(first.events), ["note_like-20", "note_reply-19", "comment_like-18"]);
  assert.deepEqual(first.events[0], { id: "note_like-20", at: "2026-11-20 09:30", who: "@herb_ann, @bo_sails and 3 more", what: "liked your note", said: "-", about: 'c-703 "My own note"' });
  assert.equal(first.events[1].said, 'c-702 "Oak, of course"');
  assert.match(first.events[2].about, /c-704 .*p-901 "Mint"/);
  const all = await it.ok("list", "--all");
  assert.equal(all.events.length, 4);
  assert.equal(all.events[3].what, "follows you");
});

test("activity seen clears what is new, says so, and does nothing a second time", async () => {
  const before = await it.ok("unread");
  const { activity, messages, chats, requests } = before.unread;
  assert.deepEqual([activity, messages, chats, requests], [3, 2, 1, 4]);
  const done = await it.ok("seen");
  assert.equal(done.outcome, "applied", JSON.stringify(done));
  assert.equal(it.world.stateOf<ActivityState>("activity").fresh, 0);
  assert.equal((await it.ok("seen")).outcome, "no-op");
  assert.equal(it.world.fake.sent("activity-seen").length, 1);
});
