import assert from "node:assert/strict";
import { test } from "node:test";
import { join } from "node:path";
import { bench, changed, ids } from "../../../test/e2e/bench.ts";
import { ANN, BO, DEE, FILM, FIRST, LATER, NEWS, POEM, POEM2, POLL, worldOf, type Threads } from "../../../test/e2e/threads.ts";

const it = bench("people");
const site = (): Threads => worldOf(it.world.fake);

test("a profile: who it is, the numbers, what is between, the tabs", async () => {
  const one = await it.ok("@herb_ann");
  assert.deepEqual([one.person.name, one.person.bio, one.person.followers, one.person.verified, one.person.you], ["Ann Herb", "Grows things\n&amp; sells them", 5120, "yes", "you follow"]);
  assert.deepEqual(one.person.links, ["Garden https://garden.example"]);
  assert.deepEqual(one.person.about, ["Joined: July 2023", "Former usernames: 2", "Based in: Netherlands"]);
  assert.match(one.person.views, /^81234, Nov 1 to Nov 30/);
  assert.match(one.tabs, /Profile \(this one\).*people reposts @herb_ann/);
  assert.ok(one.actions.some((act: any) => act.command === "threads-axi people unfollow @herb_ann"));
  // By the address.
  assert.equal((await it.ok("view", "https://www.threads.com/@herb_ann")).person.id, "@herb_ann");
  assert.match((await it.ok("view", "@bo_sails")).person.you, /follows you/);
  const me = await it.ok("view");
  assert.deepEqual([me.person.id, me.person.communities, me.person.you], ["@sample_reader", ["herbs", "books"], undefined]);
  await it.no("NOT_FOUND", "view", "@nobody_here");
  await it.no("VALIDATION_ERROR", "view", "two words");
});

test("posts, replies with what they answer, media and reposts of a person, by pages", async () => {
  assert.deepEqual(ids(await it.rows("posts", "@herb_ann")), [POEM, POEM2, FILM]);
  assert.deepEqual(ids(await it.rows("posts", "@herb_ann", "--all")), [POEM, POEM2, FILM, POLL]);
  assert.deepEqual((await it.rows("replies", "me")).map((row: any) => [row.id, row.by]), [[POEM, "@herb_ann"], [LATER, "@sample_reader"]]);
  assert.deepEqual(ids(await it.rows("media", "@herb_ann")), [FILM, POEM]);
  const [repost] = await it.rows("reposts", "@herb_ann");
  assert.deepEqual([repost.id, repost.by], [FIRST, "@bo_sails"]);
  assert.match(repost.note, /reposted by @herb_ann/);
  assert.match(JSON.stringify(await it.ok("posts", "@bo_sails")), /0 posts that this account can see here/);
});

test("the newest files of a person are saved", async () => {
  const saved = await it.ok("download", "@herb_ann", "--last", "1", "--out", join(it.world.work, "ann"));
  assert.match(saved.from, /the 1 newest post of @herb_ann/);
  assert.deepEqual(saved.files.map((row: any) => [row.post, row.kind, row.state]), [[FILM, "video", "downloaded"]]);
  assert.equal((await it.ok("download", "@herb_ann", "--out", join(it.world.work, "ann"))).files.length, 3);
});

test("followers and following to the end, and a search among them that Threads ignores", async () => {
  const part = await it.ok("followers", "@herb_ann");
  assert.match(part.count, /^2 of 5120 people/);
  const all = await it.ok("followers", "@herb_ann", "--all");
  assert.deepEqual(ids(all.people), ["@bo_sails", "@dee_asks", "@harbor.news"]);
  assert.match(all.showing, /all 3 Threads gives here; it counts 5120/);
  // Threads gives everybody for the words; only those who have them are printed.
  assert.deepEqual(ids(await it.rows("followers", "@herb_ann", "--find", "sails")), ["@bo_sails"]);
  assert.deepEqual(ids(await it.rows("following", "--all")), ["@herb_ann", "@harbor.news", "@cem_quiet"]);
  assert.deepEqual(ids(await it.rows("following", "--find", "herb")), ["@herb_ann"]);
  assert.match(JSON.stringify(await it.ok("following", "--find", "zebra")), /0 people with .{1,3}zebra/);
});

test("follow and unfollow; a private account is asked", async () => {
  const followed = await it.ok("follow", "@harbor.news");
  assert.deepEqual([followed.outcome, changed(followed)], ["applied", { following: "yes" }]);
  assert.match((await it.ok("follow", "@harbor.news")).result, /no-op/);
  assert.equal(site().writes.filter((one) => one.of === "people-follow").length, 1);
  await it.ok("unfollow", "@harbor.news");
  assert.equal(site().people[NEWS].state.following, false);
  await it.ok("follow", "@bo_sails");
  assert.match((await it.ok("view", "@bo_sails")).person.you, /you asked to follow, follows you/);
  await it.ok("unfollow", "@bo_sails");
  await it.no("VALIDATION_ERROR", "follow", "me");
});

test("the bell: which posts of a person make a notification", async () => {
  const set = await it.ok("bell", "@herb_ann", "--posts", "highlights");
  assert.deepEqual(changed(set), { posts: "highlights" });
  assert.deepEqual([it.sent("people-bell-set").top_level_posts_notification_frequency, it.sent("people-bell-set").enable_replies], ["MOST_RELEVANT", false]);
  // What is not named stays.
  await it.ok("bell", "@herb_ann", "--replies", "all");
  assert.equal(it.sent("people-bell-set").top_level_posts_notification_frequency, "MOST_RELEVANT");
  assert.match((await it.ok("bell", "@herb_ann", "--replies", "all")).result, /no-op/);
  assert.match((await it.no("VALIDATION_ERROR", "bell", "@harbor.news", "--posts", "all")).error, /do not follow/);
});

test("mute, block and restrict, each with its way back, and no second change", async () => {
  for (const [on, off, state] of [["mute", "unmute", "muting"], ["block", "unblock", "blocking"], ["restrict", "unrestrict", "is_restricted"]] as const) {
    const done = await it.ok(on, "@herb_ann");
    assert.equal(done.outcome, "applied", on);
    assert.equal(site().people[ANN].state[state], true);
    assert.match((await it.ok(on, "@herb_ann")).result, /no-op/);
    assert.match(JSON.stringify(done.help), new RegExp(`people ${off} @herb_ann`));
    await it.ok(off, "@herb_ann");
    assert.equal(site().people[ANN].state[state], false);
  }
});

test("whom the account blocked, restricted, and who asks to follow", async () => {
  assert.deepEqual(ids(await it.rows("blocked")), ["@cem_quiet"]);
  assert.deepEqual(ids(await it.rows("restricted")), ["@harbor.news"]);
  const [asks] = await it.rows("requests");
  assert.deepEqual([asks.id, asks.says], ["@dee_asks", "Requested to follow you"]);
  // Threads answers the name of a blocked person as if nobody had it. The list of the blocked ones is read in parts.
  await it.ok("block", "@harbor.news");
  assert.match((await it.ok("view", "@harbor.news")).person.you, /blocked/);
  for (const name of ["@harbor.news", "@cem_quiet"]) assert.deepEqual(changed(await it.ok("unblock", name)), { blocked: "no" });
  assert.match(JSON.stringify(await it.ok("blocked")), /0 people/);
});

test("a request is accepted or refused, and a follower is removed", async () => {
  await it.ok("accept", "@dee_asks");
  assert.deepEqual([site().people[DEE].state.incoming_request, site().people[DEE].state.followed_by], [false, true]);
  assert.match((await it.no("VALIDATION_ERROR", "refuse", "@dee_asks")).error, /does not ask to follow you/);
  site().people[DEE].state.incoming_request = true;
  await it.ok("refuse", "@dee_asks");
  assert.equal(site().people[DEE].state.incoming_request, false);
  assert.deepEqual(changed(await it.ok("remove-follower", "@bo_sails")), { "follows you": "no" });
  assert.equal(site().people[BO].state.followed_by, false);
});
