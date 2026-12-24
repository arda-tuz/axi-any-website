import assert from "node:assert/strict";
import { test } from "node:test";
import { bench, cells, changed, ids } from "../../../test/e2e/bench.ts";
import { CLIP, FILM, MINT, SAGE, SHIP } from "../../../test/e2e/youtube.ts";

const it = bench("history");

test("the history by days, with its next part, and the search in it", async () => {
  const all = await it.rows("list", "--limit", "9");
  assert.deepEqual(cells(all, "id", "kind", "watched", "section"), [[SHIP, "video", "-", "Today"], [CLIP, "short", "-", "Today / Shorts"], [MINT, "video", "40%", "Dec 20"], [SAGE, "video", "-", "Dec 20"], [FILM, "video", "-", "Dec 11"]]);
  assert.deepEqual(ids(await it.rows("search", "mint")), [CLIP, MINT]);
  assert.equal(it.sent("browse").query, "mint");
  const none = await it.ok("search", "volcano");
  assert.match(none.videos, /^0 videos/);
  assert.equal(none.youtube_says, "No results found");
});

test("a video is taken out: with what its row held, and without a list before it", async () => {
  const out = await it.ok("remove", SAGE);
  assert.deepEqual([out.outcome, changed(out).in_history], ["applied", "no"]);
  assert.ok(!it.tube.history.includes(SAGE));
  // It was on no page printed here: the first parts of the history are read for it.
  it.tube.history.push(SAGE);
  await it.world.run(["config", "--help"]);
  const again = await it.ok("remove", FILM);
  assert.equal(again.outcome, "applied");
  assert.ok(!it.tube.history.includes(FILM));
  assert.match(JSON.stringify(await it.no("NOT_FOUND", "remove", "AAnever0000")), /history search/);
});

test("pause and resume: the state is read first, and once more when the page is behind", async () => {
  const paused = await it.ok("pause");
  assert.deepEqual([paused.outcome, changed(paused).kept, it.tube.keeps], ["applied", "no", false]);
  assert.equal((await it.ok("pause")).outcome, "no-op");
  assert.equal(it.tube.writes.filter((one) => one.of === "history-change" && one.sent.feedbackTokens[0] === "pause").length, 1);
  // For a moment the page still shows the state before the change: without a second look this would be "already".
  it.tube.lag = 1;
  assert.equal((await it.ok("resume")).outcome, "applied");
  assert.equal(it.tube.keeps, true);
});

test("clear empties the history, and its dry run sends nothing", async () => {
  const before = it.tube.history.length;
  assert.match(JSON.stringify(await it.ok("clear", "--dry-run")), /the watch history of your account/);
  assert.equal(it.tube.history.length, before);
  assert.equal((await it.ok("clear")).outcome, "applied");
  assert.equal(it.tube.history.length, 0);
  assert.match((await it.ok("list")).videos, /^0 videos/);
});
