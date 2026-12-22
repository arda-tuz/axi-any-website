import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { openWorld, type TestWorld } from "../../../test/e2e/harness.ts";
import { afterOf } from "../../../test/e2e/timeline.ts";
import { FOUND, idOf, type SearchState } from "./fake.ts";

let world: TestWorld;
let state: SearchState;

before(async () => {
  world = await openWorld();
  state = world.stateOf<SearchState>("search");
  await world.signIn();
});

after(async () => {
  assert.deepEqual(world.fake.unmatched.map((r) => `${r.method} ${r.path}`), []);
  assert.deepEqual(world.fake.problems, []);
  await world.close();
});

const run = async (...args: string[]): Promise<any> => {
  const result = await world.run(["search", ...args, "--json"]);
  assert.equal(result.code, 0, result.stdout);
  return result.json();
};
const refused = async (code: number, pattern: RegExp, ...args: string[]): Promise<void> => {
  const result = await world.run(["search", ...args]);
  assert.equal(result.code, code, result.stdout);
  assert.match(result.stdout, pattern);
};
const ids = (answer: any): string[] => answer.posts.map((row: any) => row.id);
const range = (from: number, to: number): string[] => Array.from({ length: to - from + 1 }, (_, i) => idOf(from + i));

test("search posts turns every flag into X's own search words and prints the text it sent", async () => {
  const words = ["posts", "river", "north", "--exact", "slow boat", "--any", "ferry,old bridge", "--without", "sea,salt water", "--from", "@one,https://x.com/two", "--to", "me", "--mentions", "id:7001", "--since", "2026-01-01", "--until", "2026-01-31", "--lang", "HE", "--with", "photos,links", "--min-likes", "100", "--min-reposts", "20", "--min-replies", "3", "--replies", "none", "--followed", "--latest"];
  const text = 'river north "slow boat" (ferry OR "old bridge") (from:one OR from:two) to:sample_reader @river_captain min_replies:3 min_faves:100 min_retweets:20 lang:iw since_time:1767225600 until_time:1769903999 filter:images filter:links filter:follows -filter:replies -sea -"salt water"';
  const answer = await run(...words);
  assert.equal(answer.searched_for, text);
  const { rawQuery, product, querySource, count, cursor, withMediaGridTweet } = state.asked.at(-1);
  assert.deepEqual({ rawQuery, product, querySource, count, cursor, withMediaGridTweet }, { rawQuery: text, product: "Latest", querySource: "typed_query", count: 20, cursor: null, withMediaGridTweet: false });
  // The command that goes on carries the finished text, safe for a shell, and is the same list.
  assert.ok(answer.help[0].includes(`x-axi search posts '${text}' --latest --after `), answer.help[0]);
  assert.deepEqual(ids(await run("posts", text, "--latest", "--limit", "1", "--after", afterOf(answer))), [idOf(21)]);
});

test("search posts --latest prints exactly --limit posts and goes on below them without a gap or a repeat", async () => {
  const first = await run("posts", "river", "--latest", "--limit", "7");
  assert.deepEqual(ids(first), range(1, 7));
  assert.match(first.view, /tab Latest: newest first/);
  assert.equal(first.posts[0].text, "River 1 <north>");
  assert.match(first.posts[1].text, /^A long river\. .*\.\.\. \(\d+ characters in all\)$/);
  const { replies, reposts, quotes, likes, views } = first.posts[0];
  assert.deepEqual({ replies, reposts, quotes, likes, views }, { replies: 21, reposts: 32, quotes: 43, likes: 54, views: 7600 });
  const second = await run("posts", "river", "--latest", "--limit", "20", "--after", afterOf(first));
  assert.deepEqual(ids(second), range(8, 27));
  const third = await run("posts", "river", "--latest", "--limit", "100", "--after", afterOf(second));
  assert.deepEqual(ids(third), range(28, FOUND));
  assert.match(third.showing, /this is the end/);
  const whole = await run("river", "--latest", "--limit", "2", "--full", "--fields", "text");
  assert.match(whole.posts[1].text, /The mouth\.$/);
  assert.deepEqual(Object.keys(whole.posts[1]), ["id", "text"]);
});

test("search posts does not call a list whole when X names no place below a page and does not say that it ends", async () => {
  state.silent = true;
  const answer = await run("posts", "river", "--latest", "--limit", "40");
  state.silent = false;
  assert.equal(answer.posts.length, 20);
  assert.match(answer.showing, /^20 rows; X named no place below them and did not say that the list ends: there can be more$/);
  assert.match((await run("posts", "zzz", "--latest")).posts, /^0 posts/);
});

test("search posts refuses a cursor of another search or another tab before it asks X", async () => {
  const good = afterOf(await run("posts", "river", "--latest", "--limit", "2"));
  const asked = state.asked.length;
  await refused(2, /was not printed for this list/, "posts", "river", "--after", good);
  await refused(2, /was not printed for this list/, "posts", "river boat", "--latest", "--after", good);
  await refused(2, /was not printed for this list/, "people", "river", "--after", "garbage");
  assert.equal(state.asked.length, asked);
});

test("search posts reads the tabs Top and Media, advertising left out and counted", async () => {
  const top = await run("posts", "river");
  assert.deepEqual(ids(top), [idOf(201)]);
  assert.equal(top.advertising_left_out, 1);
  assert.match(top.view, /tab Top: X's own choice/);
  assert.equal(top.posts[0].has, "community note");
  const media = await run("posts", "river", "--media-tab", "--limit", "3");
  assert.deepEqual(ids(media), [idOf(101), idOf(102), idOf(103)]);
  assert.equal(media.posts[2].has, "photo");
  assert.equal(state.asked.at(-1).withMediaGridTweet, true);
  await refused(2, /two tabs/, "posts", "river", "--media-tab", "--latest");
});

test("search posts tells an empty result from an account that does not exist", async () => {
  const none = await run("posts", "zzz", "--from", "@river_captain", "--latest");
  assert.match(none.posts, /^0 posts for this text on the tab Latest/);
  assert.equal(none.searched_for, "zzz from:river_captain");
  assert.deepEqual(state.profiles, ["river_captain"]);
  await refused(1, /there is no account @nobody_here/, "posts", "zzz", "--from", "@nobody_here");
  await refused(1, /there is no account @nobody_here/, "posts", "zzz (from:nobody_here OR to:river_captain) -from:gone_too");
  assert.ok(!state.profiles.includes("gone_too"));
});

test("search refuses what X would silently drop: no words, a wrong day, an unknown language, a text that is too long", async () => {
  const asked = state.asked.length;
  await refused(2, /nothing to search for/, "posts");
  await refused(2, /nothing to search for/, "posts", " - ");
  await refused(2, /not a day/, "posts", "river", "--since", "2026-02-30");
  await refused(2, /--since is later/, "posts", "river", "--since", "2026-02-02", "--until", "2026-02-01");
  await refused(2, /knows no language 'xx'/, "posts", "river", "--lang", "xx");
  await refused(2, /holds a quotation mark/, "posts", "--exact", 'a "b" c');
  await refused(2, /has 600 characters; X takes 512/, "posts", "r".repeat(600));
  await refused(2, /1 or more/, "posts", "river", "--min-likes", "0");
  assert.equal(state.asked.length, asked);
});

test("search says when X's limit is used up", async () => {
  world.fake.override("search-results", { status: 429, headers: { "x-rate-limit-reset": String(Math.floor(Date.now() / 1000) + 600) }, body: "" }, 1);
  await refused(1, /code: RATE_LIMITED/, "posts", "river");
});

test("search people lists people with what X says about them, and says when there is nobody", async () => {
  const answer = await run("people", "river", "captain");
  assert.deepEqual(answer.accounts, [
    { user: "@river_captain", name: "River | Captain", bio: "Boats & <b>rivers</b> / Second line", verified: "blue", you: "following, follows you", context: "Followed by Sample Friend and 2 others" },
    { user: "@river_captain2", name: "River | Captain", bio: "Boats & <b>rivers</b> / Second line", verified: "business", you: "-", context: "-" },
    { user: "id:7003", name: "(X does not show this account: suspended or withheld)", bio: "-", verified: "-", you: "-", context: "-" },
  ]);
  assert.equal(state.asked.at(-1).product, "People");
  const [one] = [await run("people", "river", "captain", "--limit", "1")];
  assert.deepEqual((await run("people", "river", "captain", "--limit", "5", "--after", afterOf(one))).accounts.map((a: any) => a.user), ["@river_captain2", "id:7003"]);
  assert.match((await run("people", "zzz", "--followed")).accounts, /^0 accounts for this text/);
  assert.equal(state.asked.at(-1).rawQuery, "zzz filter:follows");
});

test("search suggest prints searches, people, events, and stocks for a cashtag", async () => {
  const answer = await run("suggest", "riv");
  assert.deepEqual(answer.suggestions, [
    { kind: "search", what: "river cruise", detail: "-" },
    { kind: "person", what: "@river_captain (River | Captain)", detail: "verified, you follow it, follows you" },
    { kind: "person", what: "@river_captain2 (River | Captain)", detail: "business, protected" },
    { kind: "event", what: "River race", detail: "Sports, https://x.com/i/events/55" },
  ]);
  assert.deepEqual([state.suggested.at(-1).cashtagQuery, state.suggested.at(-1).withCashtag], ["riv", false]);
  assert.deepEqual((await run("suggest", "$RIV")).suggestions, [{ kind: "asset", what: "$RIV", detail: "River Works, SAMPLE, 14.67 USD, -0.49 % in 24 h" }]);
  assert.match((await run("suggest", "zzz")).suggestions, /^0 suggestions/);
});
