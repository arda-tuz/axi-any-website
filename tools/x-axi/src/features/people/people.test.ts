import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { openWorld, type TestWorld } from "../../../test/e2e/harness.ts";
import { afterOf } from "../../../test/e2e/timeline.ts";
import { FOLLOWERS } from "./fake-network.ts";
import { idOf, POSTS, type PeopleState } from "./fake.ts";

let world: TestWorld;
let state: PeopleState;

before(async () => {
  world = await openWorld();
  state = world.stateOf<PeopleState>("people");
  await world.signIn();
});

after(async () => {
  assert.deepEqual(world.fake.unmatched.map((r) => `${r.method} ${r.path}`), []);
  assert.deepEqual(world.fake.problems, []);
  await world.close();
});

const run = async (...args: string[]): Promise<any> => {
  const result = await world.run(["people", ...args, "--json"]);
  assert.equal(result.code, 0, result.stdout);
  return result.json();
};
const refused = async (code: number, pattern: RegExp, ...args: string[]): Promise<void> => {
  const result = await world.run(["people", ...args]);
  assert.equal(result.code, code, result.stdout);
  assert.match(result.stdout, pattern);
};
const ids = (answer: any): string[] => answer.posts.map((row: any) => row.id);

test("people opens a profile by handle, link or id, with its numbers, links and how the account stands to it", async () => {
  const answer = await run("https://x.com/sample_agency");
  assert.deepEqual(answer.person, {
    handle: "@sample_agency", name: "Sample Agency", id: "9001", url: "https://x.com/sample_agency", bio: "We look up & report. https://agency.example/news", location: "Sample City", website: "https://agency.example/",
    born: "1990-05-06", joined: "2010-05-06", verified: "government, since 2012-01-02", posts_visible: "to everybody", followers: 1200, following: 7, affiliates: 3, posts: 230, media: 40, highlights: 1,
  });
  assert.equal(answer.you, "you do not follow this account, it follows you");
  assert.equal(answer.followed_by_people_you_follow, "@friend_one, @friend_two, @friend_three and 9 others");
  assert.equal(answer.can_message, "yes");
  assert.equal(answer.page, "https://x.com/sample_agency");
  assert.match(answer.tabs, /Replies `x-axi people replies @sample_agency`/);
  assert.equal(answer.actions[0].command, "x-axi people follow @sample_agency");
  assert.equal((await run("id:9001")).person.handle, "@sample_agency");
  assert.match((await run("@sample_quiet")).can_message, /^no: its inbox is closed to you, even where the page draws/);
  const locked = await run("@sample_locked");
  assert.match(locked.unavailable[0], /approved followers only/);
});

test("people says why a profile is not there", async () => {
  await refused(1, /code: NOT_FOUND/, "@nobody_here");
  await refused(1, /X suspends accounts which violate/, "@sample_banned");
  await refused(1, /code: NOT_FOUND/, "id:777");
  await refused(1, /there is no account @nobody_here/, "posts", "@nobody_here");
  await refused(2, /is not a person/, "not a name");
});

test("people about prints the facts X gives about an account", async () => {
  const { about } = await run("about", "@sample_agency");
  assert.equal(about.based_in, "Sampleland (X: may not be accurate)");
  assert.equal(about.connected_via, "Sampleland App Store");
  assert.equal(about.name_changes, "2, the last on 2021-03-03");
  assert.equal(about.joined, "2010-05-06");
});

test("people posts prints exactly --limit posts and goes on below them without a gap or a repeat, the pinned one once", async () => {
  const first = await run("posts", "@sample_agency", "--limit", "5");
  assert.deepEqual(ids(first), [900, 1, 2, 3, 4].map(idOf));
  assert.equal(first.posts[0].context, "pinned");
  assert.equal(first.advertising_left_out, 1);
  assert.match(first.posts[4].text, /\.\.\. \(\d+ characters in all\)$/);
  const second = await run("posts", "@sample_agency", "--limit", "25", "--after", afterOf(first));
  assert.deepEqual(ids(second), Array.from({ length: 25 }, (_, i) => idOf(i + 5)));
  const third = await run("posts", "@sample_agency", "--limit", "100", "--after", afterOf(second));
  assert.deepEqual(ids(third), Array.from({ length: POSTS - 29 }, (_, i) => idOf(i + 30)));
  assert.match(third.showing, /this is the end/);
  assert.equal((await run("posts", "@sample_agency")).posts.length, 21);
});

test("every list of a person refuses a cursor that is not its own, before it asks X", async () => {
  const good = afterOf(await run("posts", "@sample_agency", "--limit", "2"));
  const asked = state.asked.length;
  for (const tab of ["posts", "replies", "reposts", "highlights", "articles", "media", "download"]) await refused(2, /was not printed for this list[\s\S]*without --after/, tab, "@sample_agency", "--after", "garbage~3");
  await refused(2, /was not printed for this list/, "posts", "@sample_quiet", "--after", good);
  await refused(2, /was not printed for this list/, "posts", "@sample_agency", "--popular", "--after", good);
  assert.equal(state.asked.length, asked);
  assert.equal((await run("posts", "@SAMPLE_agency", "--limit", "1", "--after", good)).posts[0].id, idOf(2));
});

test("people posts --all reads down to where X stops, says so, and names the command for older posts", async () => {
  state.faults = 1;
  const all = await run("posts", "@sample_agency", "--all", "--fields", "at");
  assert.equal(state.faults, 0);
  assert.equal(all.posts.length, POSTS + 1);
  assert.deepEqual(Object.keys(all.posts[0]), ["id", "at"]);
  assert.equal(all.showing, "all 46 rows that X gives on this tab");
  assert.match(all.end, /X gives no more here; the oldest is from 2026-01-02\. It counts 230 posts/);
  assert.match(all.help[0], /people posts @sample_agency --until 2026-01-02 --all/);
});

test("people posts --all keeps what it has when X's limit ends the read, with the place to go on", async () => {
  state.limited = true;
  const cut = await run("posts", "@sample_agency", "--all");
  state.limited = false;
  assert.equal(cut.posts.length, 21);
  assert.match(cut.stopped_early, /allows no more/);
  assert.match(afterOf(cut), /\.p20$/);
});

test("people posts --full prints every word and the address of every attachment", async () => {
  const { posts } = await run("posts", "@sample_agency", "--full", "--limit", "5");
  assert.match(posts[4].text, /The end\.$/);
  assert.match(posts[4].attached, /photo https:\/\/pbs\.twimg\.com\/media\/sky\?format=jpg&name=orig \(alt: Alt of sky\)/);
  await refused(2, /with --full only/, "posts", "@sample_agency", "--fields", "attached");
});

test("people posts --popular asks X for its most liked first", async () => {
  assert.deepEqual(ids(await run("posts", "@sample_agency", "--popular")), [idOf(44), idOf(43)]);
  await refused(2, /does not go with/, "posts", "@sample_agency", "--popular", "--since", "2020-01-01");
});

test("people posts --since and --until reach older posts, and replies keep to their own command", async () => {
  const many = await run("posts", "@sample_agency", "--until", "2011-12-31", "--limit", "44");
  assert.deepEqual([many.posts.length, many.posts.at(-1).text], [44, "Older 44"]);
  assert.equal((await run("posts", "@sample_agency", "--until", "2011-12-31", "--all")).posts.length, 45);
  const old = await run("posts", "@sample_agency", "--since", "2015-01-01", "--until", "2015-12-31");
  assert.deepEqual(ids(old), [idOf(160), idOf(162)]);
  assert.match(old.left_out, /^1 reply to other people/);
  assert.equal(state.asked.findLast((a) => a.of === "people-search")?.variables.rawQuery, "from:sample_agency since_time:1420070400 until_time:1451606399 -filter:nativeretweets");
  assert.deepEqual(ids(await run("replies", "@sample_agency", "--until", "2015-12-31")), [idOf(161)]);
  assert.match((await run("posts", "@sample_quiet", "--until", "2015-12-31")).posts, /^0 posts of @sample_quiet up to 2015-12-31/);
  await refused(2, /not a day/, "posts", "@sample_agency", "--until", "2015-02-31");
  await refused(2, /later than/, "posts", "@sample_agency", "--since", "2016-01-01", "--until", "2015-01-01");
});

test("people replies prints each reply below the post it answers, and keeps the place of a lost one", async () => {
  const answer = await run("replies", "@sample_agency");
  assert.deepEqual(answer.posts.map((p: any) => [p.id, p.by, p.context]), [[idOf(101), "@first_guest (The first_guest)", "-"], [idOf(102), "@sample_agency (Sample Agency)", `reply to @first_guest ${idOf(101)}`], [idOf(103), "-", "-"], [idOf(104), "@sample_agency (Sample Agency)", `reply to @second_guest ${idOf(103)}`], [idOf(105), "@sample_agency (Sample Agency)", `reply to @sample_agency ${idOf(4)}`]]);
  assert.match(answer.posts[2].text, /X does not show this post/);
  assert.equal(answer.of_these, "3 by @sample_agency, 2 that they answer");
  const one = await run("replies", "@sample_agency", "--limit", "1");
  assert.deepEqual(ids(one), [idOf(101)]);
  assert.deepEqual(ids(await run("replies", "@sample_agency", "--limit", "1", "--after", afterOf(one))), [idOf(102)]);
});

test("people reposts prints the original post, who shared it and when", async () => {
  const [row] = (await run("reposts", "@sample_agency")).posts;
  assert.equal(row.id, idOf(101));
  assert.equal(row.by, "@first_guest (The first_guest)");
  assert.equal(row.reposted_at, "2026-02-01 12:00");
  assert.equal(row.context, "reposted by @sample_agency at 2026-02-01 12:00");
});

test("people media lists every file with its address, over the pages of the grid", async () => {
  const first = await run("media", "@sample_agency", "--limit", "1");
  assert.deepEqual(first.files.map((f: any) => [f.id, f.n, f.kind, f.url]), [[idOf(120), 1, "photo", "https://pbs.twimg.com/media/one?format=jpg&name=orig"]]);
  const rest = await run("media", "@sample_agency", "--limit", "3", "--after", afterOf(first));
  assert.deepEqual(rest.files.map((f: any) => [f.id, f.n]), [[idOf(120), 2], [idOf(121), 1], [idOf(122), 1]]);
  const film = (await run("media", "@sample_agency", "--videos")).files[0];
  assert.deepEqual([film.kind, film.seconds, film.url], ["video", 21, "-"]);
  assert.match((await run("media", "@sample_quiet")).files, /^0 files on the tab Media, photos/);
});

test("a list with --look puts the pictures of its posts on sheets, and a file that is gone does not stop it", async () => {
  const path = join(world.work, "one.jpg");
  execFileSync("ffmpeg", ["-v", "error", "-y", "-f", "lavfi", "-i", "testsrc=duration=1:size=320x180:rate=1", "-frames:v", "1", path]);
  world.fake.override("people-picture", { body: readFileSync(path), headers: { "content-type": "image/jpeg" } }, 20);
  const seen = await run("media", "@sample_agency", "--look", "--limit", "2");
  assert.equal(seen.files.length, 2);
  assert.match(seen.on_the_sheets, /^2 files as 2 pictures/);
  assert.ok(statSync(seen.sheets[0]).size > 1000);
  assert.match(seen.help[0], /--look/);
  world.fake.override("people-picture", { status: 404, body: "" }, 1);
  const rest = await run("media", "@sample_agency", "--look", "--limit", "1", "--after", afterOf(seen));
  assert.deepEqual([rest.files.length, rest.sheets], [1, "none could be made"]);
  assert.match(rest.not_shown[0], new RegExp(`^photo 1 of post ${idOf(121)}: `));
});

test("people download saves the files, and finds a video that the list leaves out", async () => {
  const out = join(world.work, "agency");
  const photos = await run("download", "@sample_agency", "--out", out);
  assert.match(photos.result, /^3 of 3 files on disk.*\(2 posts read\)/);
  assert.match((await run("download", "@sample_agency", "--out", out, "--after", afterOf(photos))).result, /^1 of 1 file on disk/);
  const films = await run("download", "@sample_agency", "--videos", "--out", out);
  assert.equal(films.files[0].path, join(out, `${idOf(130)}-1.mp4`));
  assert.equal(readFileSync(films.files[0].path).subarray(4, 8).toString(), "ftyp");
  assert.ok(world.fake.sent("people-video").every((r) => r.path.includes("1280x720") && r.headers.cookie === undefined));
  assert.match((await run("download", "@sample_quiet", "--out", out)).files, /^0 files in 0 posts/);
  world.fake.override("people-picture", { status: 404, body: "" }, 1);
  const failed = await world.run(["people", "download", "@sample_agency", "--limit", "1", "--out", join(world.work, "other"), "--json"]);
  assert.equal(failed.code, 1);
  assert.match(failed.json().result, /1 failed/);
});

test("people articles and highlights list their tab, or say that it is empty", async () => {
  const [article] = (await run("articles", "@sample_agency")).articles;
  assert.deepEqual([article.id, article.title, article.preview], [idOf(140), "How we look up", "It began / with a telescope"]);
  assert.match((await run("articles", "@sample_quiet")).articles, /^0 articles of @sample_quiet/);
  assert.deepEqual(ids(await run("highlights", "@sample_agency")), [idOf(150)]);
  assert.match((await run("highlights", "@sample_quiet")).posts, /^0 posts/);
});

test("people follow and unfollow print the state before and after, wait until X shows it, and send nothing when it is so already", async () => {
  state.slow = 1;
  const followed = await run("follow", "@sample_agency");
  assert.equal(followed.outcome, "applied");
  assert.deepEqual(followed.changed, [{ what: "following", before: "no", after: "yes" }]);
  assert.equal((await run("follow", "id:9001")).outcome, "no-op");
  const undone = await run("unfollow", "@sample_agency");
  assert.deepEqual(undone.changed, [{ what: "following", before: "yes", after: "no" }]);
  state.slow = 0;
  assert.equal((await run("unfollow", "@sample_agency")).outcome, "no-op");
  assert.deepEqual(state.writes, ["follow 9001", "unfollow 9001"]);
});

test("people follow asks a protected account, and says what it would send or why it cannot", async () => {
  assert.match((await run("follow", "@sample_locked", "--dry-run")).would_send.request, /^POST \/1\.1\/friendships\/create\.json$/);
  assert.deepEqual((await run("follow", "@sample_locked")).changed, [{ what: "following", before: "no", after: "requested" }]);
  assert.match((await run("follow", "@sample_locked")).result, /is waiting already/);
  const sent = state.writes.length;
  await refused(1, /code: NOT_FOUND/, "follow", "@nobody_here");
  assert.equal(state.writes.length, sent);
  world.fake.override("people-follow", { status: 404, body: "" }, 1);
  await refused(1, /nothing was changed/, "follow", "@sample_quiet");
});

const users = (answer: any): string[] => answer.accounts.map((row: any) => row.user);
const fans = (from: number, to: number): string[] => Array.from({ length: to - from + 1 }, (_, i) => `@fan_${from + i}`);

test("people affiliates lists the accounts of an organisation, and says why another profile has none", async () => {
  const team = await run("affiliates", "@sample_agency");
  assert.deepEqual(users(team), ["@sample_lab", "@sample_museum"]);
  assert.match((await run("affiliates", "@sample_quiet")).accounts, /^0 accounts belong to @sample_quiet: only a verified organisation/);
});

test("people followers prints exactly --limit people and goes on below them, although X puts its end mark on every page", async () => {
  const first = await run("followers", "@sample_agency");
  assert.deepEqual(users(first), fans(1, 70));
  assert.deepEqual(first.accounts[0], { user: "@fan_1", name: "Fan 5001", bio: "I & the sky", verified: "no", you: "-" });
  assert.match(first.showing, /more below/);
  const cut = await run("followers", "@sample_agency", "--limit", "12");
  assert.deepEqual(users(cut), fans(1, 12));
  const rest = await run("followers", "@Sample_Agency", "--limit", "500", "--after", afterOf(cut));
  assert.deepEqual(users(rest), fans(13, FOLLOWERS));
  assert.match(rest.showing, /this is the end/);
  const all = await run("followers", "@sample_agency", "--all");
  assert.equal(users(all).length, FOLLOWERS);
  assert.equal(all.read, "2 pages of X");
});

test("people followers --verified and --known are lists of their own, and a cursor of one is refused by the others", async () => {
  assert.deepEqual((await run("followers", "@sample_agency", "--verified")).accounts, [{ user: "@fan_1", name: "Fan 5001", bio: "I & the sky", verified: "blue", you: "-" }]);
  assert.deepEqual((await run("followers", "@sample_agency", "--known")).accounts, [{ user: "@fan_2", name: "Fan 5002", bio: "I & the sky", verified: "no", you: "following, follows you" }]);
  await refused(2, /two lists/, "followers", "@sample_agency", "--known", "--verified");
  const cursor = afterOf(await run("followers", "@sample_agency", "--limit", "3"));
  const asked = state.network.lists.length;
  await refused(2, /was not printed for this list/, "following", "@sample_agency", "--after", cursor);
  await refused(2, /was not printed for this list/, "followers", "@sample_agency", "--known", "--after", cursor);
  await refused(2, /was not printed for this list/, "followers", "@sample_quiet", "--after", cursor);
  assert.equal(state.network.lists.length, asked);
});

test("people following keeps the place of a suspended account, and says why a list is empty", async () => {
  const answer = await run("following", "@sample_agency");
  assert.deepEqual(answer.accounts.map((row: any) => [row.user, row.name]), [["@a_friend", "Fan 6001"], ["id:6002", "(X does not show this account: suspended)"]]);
  assert.equal(answer.not_shown, 1);
  assert.match((await run("following", "@sample_quiet")).accounts, /^0 accounts are followed by @sample_quiet/);
  assert.match((await run("followers", "@sample_locked")).accounts, /protected, so X shows this list to approved followers only/);
  await refused(1, /there is no account @nobody_here/, "followers", "@nobody_here");
});

test("people mute and unmute change one thing and read it back; muted lists it", async () => {
  state.network.changes.length = 0;
  assert.match((await run("muted")).accounts, /^0 accounts are muted/);
  // The way back was never proven: the dry run says so, with the way in the page. A dry run of what is so already says that.
  assert.match((await run("mute", "@sample_quiet", "--dry-run")).way_back, /people unmute @sample_quiet`; not proven over HTTP: .*its button "More", "Unmute @sample_quiet"/);
  assert.equal((await run("unmute", "@sample_quiet", "--dry-run")).outcome, "no-op");
  const done = await run("mute", "@sample_quiet");
  assert.deepEqual([done.outcome, done.changed], ["applied", [{ what: "muted", before: "no", after: "yes" }]]);
  assert.equal((await run("mute", "@sample_quiet")).outcome, "no-op");
  assert.deepEqual(users(await run("muted")), ["@account_9003"]);
  assert.match((await run("@sample_quiet")).you, /you muted it/);
  assert.equal((await run("unmute", "@sample_quiet")).outcome, "applied");
  assert.equal((await run("unmute", "@sample_quiet")).outcome, "no-op");
  assert.deepEqual(state.network.changes, ["mute 9003", "unmute 9003"]);
  await refused(2, /your own account/, "mute", "me");
});

test("people block acts at once and says that no command takes it back; unblock hands over to the page", async () => {
  state.network.changes.length = 0;
  // It acts at once; an unknown flag is the normal error with the valid ones.
  await refused(2, /unknown flag[\s\S]*--dry-run/i, "block", "@sample_agency", "--sure");
  const dry = await run("block", "@sample_agency", "--dry-run");
  assert.match(dry.would_send.request, /^POST \/1\.1\/blocks\/create\.json$/);
  assert.match(dry.way_back, /^not by command: .*people unblock @sample_agency.*\(@sample_agency follows you\)/);
  assert.deepEqual(state.network.changes, []);
  const done = await run("block", "@sample_agency");
  assert.deepEqual(done.changed, [{ what: "blocked", before: "no", after: "yes" }, { what: "follows_you", before: "yes", after: "no" }]);
  assert.match(done.way_back, /^not by command: /);
  assert.deepEqual(users(await run("blocked")), ["@account_9001"]);
  assert.equal((await run("block", "@sample_agency")).outcome, "no-op");
  // An empty tab of a blocked account names the block, not only "0 posts".
  state.network.blocked.add("9003");
  assert.match((await run("posts", "@sample_quiet", "--until", "2015-12-31")).why_nothing, /^you blocked @sample_quiet/);
  assert.match((await run("media", "@sample_quiet")).why_nothing, /^you blocked @sample_quiet/);
  state.network.blocked.delete("9003");
  const over = await world.run(["people", "unblock", "@sample_agency", "--json"]);
  assert.equal(over.json().batch.map((one: any) => one.input.text ?? "").join().split(".click()").length, 3, "the button, then the question");
  assert.equal(over.code, 1, over.stdout);
  const { code, page, steps, read_back } = over.json();
  assert.deepEqual([code, page, read_back], ["NEEDS_BROWSER", "https://x.com/sample_agency", "x-axi people unblock @sample_agency"]);
  assert.deepEqual(steps.slice(1), ["Press the button 'Unblock @sample_agency'", "The question 'Unblock @sample_agency?' comes: press 'Unblock' in it"]);
  assert.deepEqual(state.network.changes, ["block 9001"]);
  state.network.blocked.clear();
  assert.equal((await run("unblock", "@sample_agency")).outcome, "no-op");
  state.network.followsOwner.clear();
});

test("people remove-follower acts at once, says that there is no way back, and has nothing to do for somebody who does not follow", async () => {
  state.network.changes.length = 0;
  assert.match((await run("remove-follower", "@sample_agency", "--dry-run")).way_back, /^none: only the person can follow you again/);
  assert.deepEqual((await run("remove-follower", "@sample_agency")).changed, [{ what: "follows_you", before: "yes", after: "no" }]);
  assert.equal((await run("remove-follower", "@sample_agency")).outcome, "no-op");
  assert.equal((await run("remove-follower", "@sample_agency", "--dry-run")).outcome, "no-op");
  assert.deepEqual(state.network.changes, ["remove-follower 9001"]);
  state.network.followsOwner.clear();
});

test("people bell and hide-reposts turn a switch of a followed account, and refuse one that is not followed", async () => {
  state.network.changes.length = 0;
  await refused(2, /you do not follow @sample_quiet/, "bell", "@sample_quiet", "on");
  state.following["9001"] = true;
  await refused(2, /neither on nor off/, "bell", "@sample_agency", "maybe");
  assert.deepEqual((await run("bell", "@sample_agency", "on")).changed, [{ what: "bell", before: "off", after: "on" }]);
  assert.equal((await run("bell", "@sample_agency", "on")).outcome, "no-op");
  assert.deepEqual((await run("hide-reposts", "@sample_agency", "on")).changed, [{ what: "hide_reposts", before: "off", after: "on" }]);
  assert.equal((await run("@sample_agency")).you, "you follow this account, it follows you, its bell is on, its reposts are hidden from your feeds");
  assert.equal((await run("bell", "@sample_agency", "off")).outcome, "applied");
  assert.equal((await run("hide-reposts", "@sample_agency", "off")).outcome, "applied");
  assert.deepEqual(state.network.changes, ["switch 9001 device=true", "switch 9001 retweets=false", "switch 9001 device=false", "switch 9001 retweets=true"]);
  state.following["9001"] = false;
});

test("people requests lists who asks, accept and refuse answer one, and an empty list says why", async () => {
  state.network.changes.length = 0;
  assert.deepEqual(users(await run("requests")), ["@sample_asker"]);
  await refused(2, /@sample_quiet does not ask to follow you/, "accept", "@sample_quiet");
  assert.match((await run("refuse", "@sample_asker", "--dry-run")).way_back, /^none: only the person can ask again/);
  assert.deepEqual((await run("accept", "@sample_asker")).changed, [{ what: "asks_to_follow", before: "yes", after: "no" }, { what: "follows_you", before: "no", after: "yes" }]);
  assert.equal((await run("accept", "@sample_asker")).outcome, "no-op");
  assert.match((await run("requests")).accounts, /your posts are public, so everybody follows without asking/);
  state.network.closed = true;
  assert.match((await run("requests")).accounts, /^0 accounts ask to follow you$/);
  state.network.asking = ["9004"];
  state.network.followsOwner.clear();
  assert.deepEqual((await run("refuse", "@sample_asker")).changed, [{ what: "asks_to_follow", before: "yes", after: "no" }]);
  assert.deepEqual(state.network.changes, ["accept-request 9004", "refuse-request 9004"]);
});

test("people unfollow takes back a request that is still waiting", async () => {
  state.requested = true;
  state.writes.length = 0;
  const done = await run("unfollow", "@sample_locked");
  assert.deepEqual([done.outcome, done.changed], ["applied", [{ what: "following", before: "requested", after: "no" }]]);
  assert.match(done.result, /took back the request/);
  assert.equal((await run("unfollow", "@sample_locked")).outcome, "no-op");
  assert.deepEqual(state.writes, ["cancel 9002"]);
});
