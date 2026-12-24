import assert from "node:assert/strict";
import { test } from "node:test";
import { bench, cells, changed, ids } from "../../../test/e2e/bench.ts";
import { ANN, BO, CEM, CLIP, LIVE, MINT, OLD, POST, SAGE, SHIP, SOON, THEIRS } from "../../../test/e2e/youtube.ts";

const it = bench("channel");

test("a channel: who it is, its numbers, its tabs, and the own subscription to this one, not to another", async () => {
  const { channel, tabs } = await it.ok("view", "@herb_ann");
  assert.deepEqual(channel, { id: ANN, name: "Ann Herb", address: "@herb_ann", subscribers: "51.2K", videos: "88", views: "7,310,400", since: "Mar 4, 2015", country: "Norway", you: "subscribed, bell: personalized", has: "Videos, Shorts, Podcasts, Courses, Releases, Playlists, Posts, Store", links: ["Garden: garden.example"], keywords: "mint herbs", description: "Grows things & talks\nabout them" });
  assert.match(tabs, /channel posts @herb_ann/);
  // The page holds the state of a channel that is subscribed to beside this one, which is not.
  assert.equal((await it.ok("view", BO)).channel.you, "not subscribed");
  assert.equal((await it.ok("view", "https://www.youtube.com/@%C3%A7em")).channel.address, "@çem");
  const me = (await it.ok("view", "me")).channel;
  assert.deepEqual([me.name, "you" in me], ["Sample Viewer", false]);
  assert.match(JSON.stringify(await it.no("NOT_FOUND", "view", "@nobody_here")), /YouTube knows no channel '@nobody_here'.*search all/);
  await it.no("NOT_FOUND", "view", "UCnone00000000000000000a");
});

test("each tab of a channel, and the word for one that it lacks", async () => {
  assert.deepEqual(cells(await it.rows("videos", "@herb_ann"), "id", "length", "views"), [[MINT, "12:34", "1.2M"], [SAGE, "1:01", "9K"], [SOON, "-", "0"], [OLD, "3:30", "5K"]]);
  assert.deepEqual(ids(await it.rows("videos", "@herb_ann", "--order", "oldest")), [OLD, SAGE, MINT, SOON]);
  assert.deepEqual(ids(await it.rows("videos", "@herb_ann", "--order", "popular")).slice(0, 2), [MINT, SAGE]);
  assert.deepEqual(cells(await it.rows("shorts", "@herb_ann"), "id", "title", "views"), [[CLIP, "Mint, quickly", "20K"]]);
  assert.deepEqual(cells(await it.rows("live", "@bo_sails"), "id", "kind"), [[LIVE, "live"]]);
  assert.deepEqual(ids(await it.rows("playlists", "@herb_ann")), [THEIRS]);
  const [post] = await it.rows("posts", "@herb_ann");
  assert.deepEqual([post?.id, post?.when, post?.note], [POST, "6 hours ago", "27 likes, 1 comment, poll, 18 votes: Tea (72%) / Coffee (28%)"]);
  assert.match(post?.title, /^Tea or coffee\?.*\.\.\. \(\d+ chars\)$/);
  assert.match((await it.rows("posts", "@herb_ann", "--full"))[0]?.title, /coffee\?\nI ask[^.]*(\. I ask[^.]*){7}\. https:\/\/shop\.example\/products\/pot-and-lid$/);
  assert.deepEqual(cells(await it.rows("courses", "@herb_ann"), "id", "title", "note"), [[THEIRS, "Ann's best", "2 videos"]]);
  for (const tab of ["podcasts", "releases"]) assert.deepEqual(cells(await it.rows(tab, "@herb_ann"), "id", "title", "note"), [[THEIRS, "Ann's best", "2 videos"]]);
  assert.deepEqual((await it.rows("store", "@herb_ann")), [{ id: "https://shop.example/pot", title: "Pot & lid", price: "TRY 1,339.18", shop: "Seeds and more" }, { id: "https://shop.example/seeds", title: "Seeds", price: "TRY 12.00", shop: "Seeds and more" }]);
  assert.match((await it.ok("store", "@bo_sails")).youtube_says, /no tab 'Store'/);
  const none = await it.ok("shorts", "@bo_sails");
  assert.match(none.videos, /^0 /);
  assert.match(none.youtube_says, /no tab 'Shorts'/);
});

test("search inside a channel, and among the channels one follows", async () => {
  assert.deepEqual(ids(await it.rows("search", "@bo_sails", "ship")), [SHIP]);
  assert.equal(it.sent("browse").query, "ship");
  assert.deepEqual(cells(await it.rows("subscribed"), "id", "title", "channel", "note"), [[ANN, "Ann Herb", "@herb_ann", "51.2K subscribers, subscribed, bell: personalized"], [CEM, "Çem Quiet", "@çem", "12 subscribers, subscribed, bell: all"]]);
  assert.deepEqual(ids(await it.rows("subscribed", "--search", "GROWS")), [ANN]);
  // YouTube's page ends at 1000 channels without a word: that is no whole list.
  assert.match((await it.ok("subscribed", "--all")).showing ?? "whole list", /whole list/);
  const more = Array.from({ length: 998 }, (_, i) => `UCmany${String(i).padStart(18, "0")}`);
  for (const id of more) it.tube.channels[id] = { ...it.tube.channels[CEM] };
  assert.match((await it.ok("subscribed", "--all", "--fresh")).showing, /no more than 1000, so there may be others/);
  for (const id of more) delete it.tube.channels[id];
});

test("subscribe, set the bell, leave", async () => {
  await it.no("FORBIDDEN", "bell", "@bo_sails", "all");
  assert.equal(changed(await it.ok("subscribe", "@bo_sails")).subscribed, "yes");
  // As the page's button does: with the bell at personalized, not off.
  assert.deepEqual([it.sent("subscribe").params, it.tube.channels[BO].bell], ["EgIIAhgA", "OCCASIONAL"]);
  // YouTube's page shows it late: until then the tool says what it did, and the bell waits for it.
  it.tube.slow = 1;
  assert.match((await it.ok("view", "@bo_sails")).channel.you, /^subscribed since a moment ago/);
  it.tube.slow = 1;
  assert.deepEqual(it.sent("subscribe").channelIds, [BO]);
  const bell = await it.ok("bell", "@bo_sails", "all");
  assert.deepEqual([bell.outcome, changed(bell).bell, it.tube.channels[BO].bell], ["applied", "all", "ALL"]);
  assert.equal((await it.ok("bell", "@bo_sails", "all")).outcome, "no-op");
  await it.ok("bell", "@bo_sails", "none");
  assert.equal(it.tube.channels[BO].bell, "NONE");
  assert.match(JSON.stringify(await it.no("FORBIDDEN", "bell", "@bo_sails", "all")), /subscribe again/);
  await it.no("VALIDATION_ERROR", "bell", "@bo_sails", "loud");
  assert.equal(changed(await it.ok("unsubscribe", "@bo_sails")).subscribed, "no");
  assert.equal(it.tube.channels[BO].subscribed, false);
});
