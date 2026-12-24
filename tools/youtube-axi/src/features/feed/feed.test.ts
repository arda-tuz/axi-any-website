import assert from "node:assert/strict";
import { test } from "node:test";
import { bench, cells, ids } from "../../../test/e2e/bench.ts";
import { CLIP, FILM, LIVE, MINT, SHIP, SOON } from "../../../test/e2e/youtube.ts";

const it = bench("feed");

test("the home page: what YouTube picks, its topics, and the next part", async () => {
  const home = await it.ok("home", "--limit", "3");
  assert.deepEqual(cells(home.videos, "id", "kind", "title", "by", "channel", "length", "views", "when", "watched"), [
    [MINT, "video", "Mint in a pot & how to keep it", "Ann Herb", "@herb_ann", "12:34", "1.2M", "3 weeks ago", "40%"],
    [SHIP, "video", "A ship is a garden that floats", "Bo Sails", "@bo_sails", "62:05", "88K", "2 years ago", "-"],
    [LIVE, "live", "Harbor, now", "Bo Sails", "@bo_sails", "-", "412 watching", "-", "-"],
  ]);
  assert.equal(home.topics, "Music, Gardens");
  assert.equal(home.ads_left_out, 1);
  assert.deepEqual(ids(await it.rows("home", "--limit", "9")), [MINT, SHIP, LIVE, FILM, SOON]);
  // `feed` alone is the home page.
  const plain = (await it.world.run(["feed", "--limit", "1", "--json"])).json() as any;
  assert.deepEqual(ids(plain.videos), [MINT]);
});

test("a topic of the home page is a page of its own, and an unknown one names those there are", async () => {
  assert.deepEqual(ids(await it.rows("home", "--topic", "gardens")), [SHIP]);
  assert.match(JSON.stringify(await it.no("VALIDATION_ERROR", "home", "--topic", "Chess")), /Topics: Music, Gardens/);
});

test("the subscriptions name the channel although the row holds no link, and the Shorts stand in their row", async () => {
  const rows = await it.rows("subscriptions", "--fields", "kind,by,channel,section");
  assert.deepEqual(cells(rows, "id", "kind", "by", "channel", "section"), [[LIVE, "live", "Bo Sails", "@bo_sails", "-"], [MINT, "video", "Ann Herb", "@herb_ann", "-"], [CLIP, "short", "-", "-", "Shorts"]]);
});

test("not-interested hides a video, hide-channel a channel, undo takes both back", async () => {
  await it.ok("home");
  const dry = await it.ok("not-interested", MINT, "--dry-run");
  assert.match(JSON.stringify(dry), new RegExp(`video ${MINT} .*Mint in a pot.* on your home page`));
  assert.equal(it.world.fake.sent("feedback").length, 0);
  const told = await it.ok("not-interested", MINT);
  assert.equal(told.outcome, "applied");
  assert.deepEqual(it.sent("feedback").feedbackTokens, [`Not interested|${MINT}`]);
  assert.ok(!ids(await it.rows("home")).includes(MINT));
  await it.ok("undo", MINT);
  assert.ok(ids(await it.rows("home")).includes(MINT));
  // Of a channel: every video of it goes.
  await it.ok("hide-channel", SHIP);
  assert.deepEqual(ids(await it.rows("home")).filter((id) => [SHIP, LIVE, FILM].includes(id as never)), []);
  await it.ok("undo", SHIP);
  // Only a row that was printed has what YouTube wants to be told.
  assert.match(JSON.stringify(await it.no("NOT_FOUND", "not-interested", "AAnever0000")), /feed/);
});
