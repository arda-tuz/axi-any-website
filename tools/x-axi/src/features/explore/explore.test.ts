import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { openWorld, type TestWorld } from "../../../test/e2e/harness.ts";
import { afterOf } from "../../../test/e2e/timeline.ts";
import { idOf, SHORT_STORY, STORY, type ExploreState } from "./fake.ts";

let world: TestWorld;
let state: ExploreState;

before(async () => {
  world = await openWorld();
  state = world.stateOf<ExploreState>("explore");
  await world.signIn();
});

after(async () => {
  assert.deepEqual(world.fake.unmatched.map((r) => `${r.method} ${r.path}`), []);
  assert.deepEqual(world.fake.problems, []);
  await world.close();
});

const run = async (...args: string[]): Promise<any> => {
  const result = await world.run(["explore", ...args, "--json"]);
  assert.equal(result.code, 0, result.stdout);
  return result.json();
};
const refused = async (code: number, pattern: RegExp, ...args: string[]): Promise<void> => {
  const result = await world.run(["explore", ...args]);
  assert.equal(result.code, code, result.stdout);
  assert.match(result.stdout, pattern);
};
const ids = (rows: any[]): string[] => rows.map((row) => row.id);

test("explore prints the trends of the first tab with the words X searches for, advertising left out, and the stories of another tab", async () => {
  const first = await run();
  assert.match(first.tabs, /^Explore \(this one\), News `x-axi explore --tab .News.`$/);
  assert.equal(first.advertising_left_out, 2);
  assert.match(first.not_shown, /match results/);
  assert.deepEqual(first.trends, [
    { trend: "Moss & lichen", about: "Trending in Atlantis", posts: "5,594", search: '"Moss & lichen"', with: "#fern, #ivy" },
    { trend: "#rain", about: "-", posts: "-", search: "#rain", with: "-" },
  ]);
  assert.match(first.open, /x-axi search posts/);
  assert.deepEqual(state.asked, []);
  const second = await run("--tab", "news");
  assert.deepEqual(second.trends, [{ trend: "Ferns", about: "Trending in Atlantis", posts: "5,594", search: "Ferns" }]);
  assert.deepEqual(second.stories, [{ id: STORY, title: "Moss wins & grows", about: "2 days ago · News · 148K posts" }]);
  await refused(2, /no tab of Explore is named 'Chess'/, "--tab", "Chess");
});

test("explore posts reads the posts below the trends and goes on below --limit without a gap or a repeat", async () => {
  const first = await run("posts", "--limit", "2");
  assert.deepEqual(ids(first.posts), [idOf(1), idOf(2)]);
  const rest = await run("posts", "--limit", "9", "--after", afterOf(first));
  assert.deepEqual(ids(rest.posts), [idOf(3), idOf(4), idOf(5)]);
  assert.match(rest.showing, /this is the end/);
  assert.match((await run("posts", "--tab", "News")).posts, /^0 posts in the tab News/);
  await refused(2, /was not printed for this list/, "posts", "--tab", "News", "--after", afterOf(first));
});

test("explore news lists the stories, explore story prints one with its text, the posts inside it and those about it", async () => {
  const cut = await run("news", "--limit", "1");
  assert.deepEqual([cut.stories.length, cut.showing], [1, "rows 1 to 1 of 2: --limit cut the rest"]);
  assert.deepEqual((await run("news")).stories, [{ id: STORY, title: "Moss wins & grows", category: "News", began: "2026-03-27 04:05" }, { id: SHORT_STORY, title: "Rain falls", category: "Other", began: "2026-03-27 04:05" }]);
  const one = await run("story", STORY, "--limit", "2");
  assert.deepEqual(one.story, {
    id: STORY, title: "Moss wins & grows", url: `https://x.com/i/trending/${STORY}`, category: "News", began: "2026-03-27 04:05", updated: "2026-03-28 06:07", posts_about_it: 357, written_by: "Grok, X's AI. Grok can make mistakes.", summary: "Moss won.",
    text: `Moss & stone.\n\n[post ${idOf(31)} by @herb_ann: I saw it]\n\n[post ${idOf(32)} by @herb_ann: Me too]\n\n[post ${idOf(33)}, which X does not show]\n\nThe end.`,
    related: [{ id: SHORT_STORY, title: "Rain falls", posts: 77 }],
  });
  assert.deepEqual(ids(one.posts), [idOf(11), idOf(12)]);
  const latest = await run("story", `https://x.com/i/trending/${STORY}`, "--latest", "--limit", "2");
  assert.deepEqual(ids(latest.posts), [idOf(21), idOf(22)]);
  const rest = await run("story", STORY, "--latest", "--limit", "9", "--after", afterOf(latest));
  assert.deepEqual(ids(rest.posts), [idOf(23), idOf(24)]);
  assert.equal(rest.story, undefined);
  await refused(2, /was not printed for this list/, "story", STORY, "--after", afterOf(latest));
  const short = (await run("story", SHORT_STORY)).story;
  assert.match(short.text, /no longer text/);
  assert.equal(short.related, undefined);
  await refused(1, /X has no story 2100000000000000999/, "story", "2100000000000000999");
  await refused(2, /is not a story/, "story", "moss");
});
