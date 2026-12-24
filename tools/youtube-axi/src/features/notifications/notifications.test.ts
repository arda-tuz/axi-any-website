import assert from "node:assert/strict";
import { test } from "node:test";
import { bench, cells } from "../../../test/e2e/bench.ts";
import { ANSWER, BO, CLIP, MINT } from "../../../test/e2e/youtube.ts";

const it = bench("notifications");

test("the number on the bell is read without opening it, and opening it sets it to 0", async () => {
  assert.equal((await it.ok("count")).unseen, 3);
  assert.equal(it.tube.unseen, 3);
  const list = await it.ok("list", "--limit", "9");
  assert.deepEqual(cells(list.notifications, "id", "text", "when", "read", "about"), [
    [9001, "Ann Herb uploaded: Mint, quickly", "4 days ago", "no", CLIP],
    [9002, 'Ann Herb replied: "Too much water"', "13 days ago", "yes", `${MINT} ${ANSWER}`],
    [9003, "Bo Sails is live", "1 hour ago", "no", BO],
  ].map(([id, ...rest]) => [String(id), ...rest]));
  assert.match(list.bell, /its number is 0 now/);
  assert.equal((await it.ok("count")).unseen, 0);
});

test("an empty bell says so in YouTube's words", async () => {
  it.tube.notices = [];
  const none = await it.ok("list");
  assert.match(none.notifications, /^0 notifications/);
  assert.equal(none.youtube_says, "Your notifications live here");
});
