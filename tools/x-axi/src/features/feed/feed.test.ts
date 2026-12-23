import assert from "node:assert/strict";
import { rmSync } from "node:fs";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { openWorld, type TestWorld } from "../../../test/e2e/harness.ts";
import { afterOf } from "../../../test/e2e/timeline.ts";
import { QUOTED, type FeedState } from "./fake.ts";

let world: TestWorld;
let state: FeedState;

before(async () => {
  world = await openWorld();
  state = world.stateOf<FeedState>("feed");
  await world.signIn();
});

after(async () => {
  assert.deepEqual(world.fake.unmatched.map((r) => `${r.method} ${r.path}`), []);
  assert.deepEqual(world.fake.problems, []);
  await world.close();
});

const texts = (answer: any): string[] => answer.posts.map((row: any) => row.text);

test("feed reads For you, leaves advertising out, and brings new posts on the next run", async () => {
  const first = (await world.run(["feed", "--limit", "2", "--json"])).json();
  assert.deepEqual(texts(first), ["Fresh post of refresh 1 & more", "Second post"]);
  assert.equal(first.advertising_left_out, 1);
  assert.equal(first.posts[0].by, "@sample_writer (Sample Writer)");
  assert.equal(first.posts[0].at, "2026-01-05 10:00");
  assert.deepEqual([first.page, first.open], ["https://x.com/home", "`x-axi post <id>`"]);
  assert.match(first.tabs, /^For you \(this one\), Following `x-axi feed --tab 'Following'`/);
  const again = (await world.run(["feed", "--limit", "2", "--json"])).json();
  assert.equal(texts(again)[0], "Fresh post of refresh 2 & more");
});

test("feed goes on below a page with --after and says where the end is", async () => {
  const below = (await world.run(["feed", "--after", afterOf((await world.run(["feed", "--json"])).json()), "--limit", "5", "--json"])).json();
  assert.deepEqual(texts(below), ["Below the first page"]);
  assert.doesNotMatch(JSON.stringify(below.help), /--after/);
});

test("feed --tab Following asks once more when X sends a first page without a post, and says 0 posts when the second has none either", async () => {
  state.hollow = 1;
  const asked = state.asked.length;
  assert.equal(texts((await world.run(["feed", "--tab", "Following", "--fresh", "--json"])).json())[0], "Newest");
  assert.equal(state.asked.length, asked + 2);
  state.hollow = 2;
  assert.match((await world.run(["feed", "--tab", "Following", "--fresh"])).stdout, /0 posts in the tab Following/);
  assert.equal(state.hollow, 0);
});

test("feed --limit N prints N posts, and --after goes on with the next one of the same page, which X would not send again", async () => {
  const first = (await world.run(["feed", "--limit", "1", "--json"])).json();
  const refresh = state.refreshes;
  assert.deepEqual(texts(first), [`Fresh post of refresh ${refresh} & more`]);
  assert.equal(first.from_a_kept_page, undefined);
  const rest = (await world.run(["feed", "--limit", "2", "--after", afterOf(first), "--json"])).json();
  assert.deepEqual(rest.posts.map((row: any) => row.id), [String(2000000000000000000n + BigInt(refresh * 100 + 3)), "2000000000000000050"]);
  assert.match(rest.from_a_kept_page, /the rest of the page that X sent at/);
  assert.equal(state.refreshes, refresh);
  // A page that is not kept any more is an error with the way out, not another page.
  rmSync(join(world.state, "cache", "pages"), { recursive: true });
  const gone = await world.run(["feed", "--after", afterOf(first)]);
  assert.equal(gone.code, 1);
  assert.match(gone.stdout, /that place is not here any more: it is kept for a day[\s\S]*without --after/);
});

test("feed refuses a cursor that it did not print: a damaged one, an invented one, one of another tab", async () => {
  const asked = state.asked.length;
  const good = afterOf((await world.run(["feed", "--limit", "1", "--json"])).json());
  for (const bad of ["garbage", good.slice(0, -1), `${good}x`]) {
    const refused = await world.run(["feed", "--after", bad]);
    assert.equal(refused.code, 2, refused.stdout);
    assert.match(refused.stdout, /was not printed for this list[\s\S]*without --after/);
  }
  assert.equal((await world.run(["feed", "--tab", "Following", "--after", good])).code, 2);
  assert.equal(state.asked.length, asked + 1);
});

test("feed --full prints every word, what is quoted and the address of each attachment; the short row counts reposts and quotes apart", async () => {
  const [short] = (await world.run(["feed", "--tab", "Gardens", "--json"])).json().posts;
  assert.match(short.text, /^A pond in spring \/ with frogs.*\.\.\. \(\d+ characters in all\)$/);
  assert.equal(short.has, `photo, quote of @sample_writer ${QUOTED}: "What is quoted"`);
  assert.deepEqual([short.replies, short.reposts, short.quotes, short.likes, short.views], [1, 3, 2, 9, "-"]);
  const [plain] = (await world.run(["feed", "--json"])).json().posts;
  assert.deepEqual([plain.replies, plain.reposts, plain.quotes, plain.views], [21, 32, 43, 7600]);
  const [full] = (await world.run(["feed", "--tab", "Gardens", "--full", "--fields", "text,attached", "--json"])).json().posts;
  assert.deepEqual(Object.keys(full), ["id", "text", "attached"]);
  assert.match(full.text, /The last word$/);
  assert.match(full.attached, /photo https:\/\/pbs\.twimg\.com\/media\/pond\?format=jpg&name=orig; quotes @sample_writer \(Sample Writer\) \d+: "What is quoted"/);
  const wrong = await world.run(["feed", "--fields", "attached"]);
  assert.equal(wrong.code, 2);
});

test("feed --tab Following cuts at --limit, also between a reply and the post it answers, and goes on there", async () => {
  const first = (await world.run(["feed", "--tab", "Following", "--limit", "2", "--json"])).json();
  assert.deepEqual(texts(first), ["Newest", "The question"]);
  assert.deepEqual(texts((await world.run(["feed", "--tab", "Following", "--after", afterOf(first), "--json"])).json()), ["The new answer", "An old post", "Older"]);
});

test("feed --tab Following says when a repost was made, the time by which it stands in the list", async () => {
  const row = (await world.run(["feed", "--tab", "Following", "--json"])).json().posts[3];
  assert.deepEqual([row.by, row.at, row.context], ["@old_writer (Sample Writer)", "2026-01-01 08:00", "reposted by @sample_writer at 2026-01-05 09:30"]);
});

test("feed --tab Following shows replies below the post they answer, newest first unless --ranked", async () => {
  const answer = (await world.run(["feed", "--tab", "following", "--json"])).json();
  assert.deepEqual(texts(answer), ["Newest", "The question", "The new answer", "An old post", "Older"]);
  assert.equal(state.asked.findLast((v) => "enableRanking" in v)?.enableRanking, false);
  await world.run(["feed", "--tab", "Following", "--ranked"]);
  assert.equal(state.asked.findLast((v) => "enableRanking" in v)?.enableRanking, true);
  assert.equal((await world.run(["feed", "--ranked"])).code, 2);
});

test("feed tabs lists the pinned tabs, and feed --tab reads one by its name", async () => {
  const tabs = (await world.run(["feed", "tabs", "--json"])).json();
  assert.deepEqual(tabs.tabs.map((tab: any) => tab.name), ["For you", "Following", "Gardens", "Robots"]);
  assert.deepEqual(texts((await world.run(["feed", "--tab", "robots", "--json"])).json()), ["A robot folds a towel"]);
  const unknown = await world.run(["feed", "--tab", "Cooking"]);
  assert.equal(unknown.code, 2);
  assert.match(unknown.stdout, /feed tabs/);
});

test("feed tabs names a pinned list and a pinned community, and feed --tab says where each is read", async () => {
  const pinned = [{ __typename: "ListPinnedTimeline", list: { rest_id: "1000000000000000203", name: "Sky" } }, { __typename: "CommunityPinnedTimeline", community_results: { result: { rest_id: "88", name: "Harbour talk" } } }];
  world.fake.override("pinned-tabs", { unchecked: true, body: { data: { pinned_timelines: { pinned_timelines: pinned } } } }, 3);
  assert.deepEqual((await world.run(["feed", "tabs", "--json"])).json().tabs.slice(2), [{ id: "1000000000000000203", name: "Sky", topic: "a list" }, { id: "88", name: "Harbour talk", topic: "a community" }]);
  assert.match((await world.run(["feed", "--tab", "Sky"])).stdout, /x-axi lists read 1000000000000000203/);
  assert.match((await world.run(["feed", "--tab", "88"])).stdout, /x-axi communities read 88/);
});

test("feed not-interested tells X about a post that feed printed, with X's own text for it, and takes it back", async () => {
  state.told = [];
  const [first, second] = (await world.run(["feed", "--json"])).json().posts;
  const dry = await world.run(["feed", "not-interested", second.id, "--dry-run", "--json"]);
  assert.equal(dry.code, 0, dry.stdout);
  assert.deepEqual(state.told, []);
  const done = (await world.run(["feed", "not-interested", second.id, "--json"])).json();
  assert.equal(done.outcome, "accepted");
  assert.match(done.target, /Second post/);
  assert.deepEqual(state.told, [`about+tweet-${second.id}/= undo=false`]);
  assert.equal((await world.run(["feed", "not-interested", `https://x.com/sample_writer/status/${second.id}`, "--undo", "--json"])).json().outcome, "accepted");
  assert.equal(state.told[1], `about+tweet-${second.id}/= undo=true`);
  // An earlier page still counts after another read of Home.
  await world.run(["feed"]);
  assert.equal((await world.run(["feed", "not-interested", first.id])).code, 0);
  const unknown = await world.run(["feed", "not-interested", "2000000000000009999", "--json"]);
  assert.equal(unknown.code, 1);
  assert.match(unknown.json().error, /was not in a page of Home that this tool read/);
  assert.equal(state.told.length, 3);
});
