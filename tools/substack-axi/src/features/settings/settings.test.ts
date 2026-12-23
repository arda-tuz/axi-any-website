import assert from "node:assert/strict";
import { test } from "node:test";
import { bench } from "../../../test/e2e/bench.ts";
import { ME } from "../../../test/e2e/substack.ts";
import type { SettingsState } from "./fake.ts";

const it = bench("settings");
const state = (): SettingsState => it.world.stateOf<SettingsState>("settings");

test("the switches: read, turned, and turned again without a request", async () => {
  assert.deepEqual(await it.rows("list"), [{ id: "autoPlayVideo", state: "on" }, { id: "showBadges", state: "off" }]);
  assert.equal((await it.ok("set", "autoPlayVideo", "off")).outcome, "applied");
  assert.equal(state().switches.autoPlayVideo, false);
  assert.equal((await it.ok("set", "autoPlayVideo", "off")).outcome, "no-op");
  assert.match(JSON.stringify(await it.no("VALIDATION_ERROR", "set", "nosuch", "on")), /showBadges/);
  await it.no("VALIDATION_ERROR", "set", "showBadges", "maybe");
});

test("a notification by e-mail or on the phone", async () => {
  assert.deepEqual((await it.rows("notifications"))[0], { id: "poll", email: "on", push: "off" });
  await it.ok("notify", "poll", "on", "--by", "push");
  assert.deepEqual(state().notifications.poll, { email: true, push: true });
  await it.no("VALIDATION_ERROR", "notify", "nosuch", "on");
});

test("what the feed shows: preferences, topics and muted words", async () => {
  const feed = await it.ok("feed");
  assert.deepEqual([feed.feed.video_preference, feed.feed.muted_words, feed.feed.topics_chosen], [5, "crypto", "Boats (less)"]);
  await it.ok("feed-set", "video_preference", "3");
  await it.ok("feed-set", "auto_play_video", "off");
  assert.deepEqual([state().controls.video_preference, state().controls.auto_play_video], [3, false]);
  assert.deepEqual((await it.rows("topics")).map((row) => row.name), ["Boats", "Art", "Gardens"]);
  await it.ok("topic", "gardens", "more");
  assert.deepEqual(it.sent("feed-controls-set"), { preference: [{ tagId: 1, sentiment: "positive" }] });
  await it.ok("topic", "2", "neutral");
  assert.equal(state().controls.interests[1].sentiment, null);
  await it.ok("phrase", "crypto", "off");
  await it.ok("phrase", "two words", "on");
  assert.deepEqual(state().controls.hidden_phrases, ["two words"]);
  await it.no("VALIDATION_ERROR", "feed-set", "video_preference", "much");
  await it.no("VALIDATION_ERROR", "topic", "Gardens", "maybe");
  await it.no("VALIDATION_ERROR", "topic", "Nothing", "more");
});

test("name and bio of the profile: only what was given is sent, and an empty bio empties it", async () => {
  const before = await it.ok("profile", "--bio", "New bio", "--dry-run");
  assert.match(JSON.stringify(before), /New bio/);
  assert.equal(state().world.people[ME].bio, "Reads a lot");
  await it.ok("profile", "--bio", "");
  assert.deepEqual(it.sent("profile-set"), { bio: "" });
  await it.ok("profile", "--name", "Sample R.");
  assert.equal(state().world.people[ME].name, "Sample R.");
  await it.no("VALIDATION_ERROR", "profile");
  await it.no("VALIDATION_ERROR", "profile", "--name", "");
});
