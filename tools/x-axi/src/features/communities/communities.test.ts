import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { openWorld, type TestWorld } from "../../../test/e2e/harness.ts";
import { afterOf } from "../../../test/e2e/timeline.ts";
import { CAVES, HERBS, idOf, SHIPS, SKY, TREES, type CommunitiesState } from "./fake.ts";

let world: TestWorld;
let state: CommunitiesState;

before(async () => {
  world = await openWorld();
  state = world.stateOf<CommunitiesState>("communities");
  await world.signIn();
});

after(async () => {
  assert.deepEqual(world.fake.unmatched.map((r) => `${r.method} ${r.path}`), []);
  assert.deepEqual(world.fake.problems, []);
  await world.close();
});

const run = async (...args: string[]): Promise<any> => {
  const result = await world.run(["communities", ...args, "--json"]);
  assert.equal(result.code, 0, result.stdout);
  return result.json();
};
const refused = async (code: number, pattern: RegExp, ...args: string[]): Promise<void> => {
  const result = await world.run(["communities", ...args]);
  assert.equal(result.code, code, result.stdout);
  assert.match(result.stdout, pattern);
};
const ids = (rows: any[]): string[] => rows.map((row) => row.id);
const range = (from: number, to: number): string[] => Array.from({ length: to - from + 1 }, (_, i) => idOf(from + i));
const lastWrite = (): unknown => {
  const { of, sent } = state.writes.at(-1) as CommunitiesState["writes"][number];
  return { of, ...Object.fromEntries(Object.entries(sent).filter(([key]) => !key.startsWith("__relay"))) };
};

test("communities lists the own ones, and communities feed the posts of all of them with the community of each", async () => {
  assert.deepEqual((await run()).communities, [
    { id: HERBS, name: "Herbs & spices", topic: "Gardening", members: 5803, marks: "pinned to Home" },
    { id: TREES, name: "Trees", topic: "Gardening", members: 5801, marks: "-" },
  ]);
  const first = await run("feed", "--limit", "2");
  assert.deepEqual(first.posts.map((row: any) => [row.id, row.community, row.by, row.at]), [[idOf(101), `Herbs & spices (${HERBS})`, "@herb_ann (Ann)", "2026-03-27 00:00"], [idOf(102), `Herbs & spices (${HERBS})`, "@herb_ann (Ann)", "2026-03-26 00:00"]]);
  const rest = await run("feed", "--limit", "100", "--after", afterOf(first), "--fields", "community,text");
  assert.deepEqual(ids(rest.posts), range(103, 107));
  assert.deepEqual(Object.keys(rest.posts[0]), ["id", "community", "text"]);
  assert.match(rest.showing, /this is the end/);
  assert.deepEqual(ids((await run("feed", "--ranked")).posts), range(201, 203));
  await refused(2, /was not printed for this list/, "feed", "--ranked", "--after", afterOf(first));
});

test("communities find searches by words, explore reads posts of X's choice or of a topic named by id or name", async () => {
  assert.deepEqual((await run("find", "s", "sea")).communities.map((row: any) => [row.name, row.topic]), [["Sky", "-"], ["Ships", "Gardening"]]);
  assert.match((await run("find", "zzz")).communities, /^0 community groups for 'zzz'/);
  assert.deepEqual((await run("topics")).topics, [{ id: "1", name: "Sports", within: "-" }, { id: "2", name: "Rowing", within: "Sports" }, { id: "901", name: "Science", within: "-" }]);
  const picked = await run("explore", "--limit", "1");
  assert.equal(picked.posts[0].community, `Sky (${SKY})`);
  assert.equal(state.asked.at(-1).topicId, null);
  assert.deepEqual(ids((await run("explore", "--topic", "rowing")).posts), range(301, 303));
  assert.equal(state.asked.at(-1).topicId, "2");
  await refused(2, /was not printed for this list/, "explore", "--topic", "2", "--after", afterOf(picked));
  await refused(2, /no topic is named 'Chess'[\s\S]*communities topics/, "explore", "--topic", "Chess");
});

test("communities read prints the posts in the three orders of the page, and goes on below --limit without a gap or a repeat", async () => {
  const first = await run("read", "herbs & spices", "--limit", "4");
  assert.deepEqual(first.community, { id: HERBS, name: "Herbs & spices", url: `https://x.com/i/communities/${HERBS}`, members: 5803, you: "member" });
  assert.deepEqual(ids(first.posts), range(1, 4));
  assert.deepEqual(ids((await run("read", HERBS, "--limit", "100", "--after", afterOf(first))).posts), range(5, 7));
  assert.deepEqual(ids((await run("read", `https://x.com/i/communities/${SKY}`, "--sort", "latest")).posts), range(11, 13));
  assert.deepEqual(ids((await run("read", SKY, "--sort", "likes")).posts), range(21, 23));
  assert.equal(state.asked.at(-1).mode, "Likes");
  await refused(2, /was not printed for this list/, "read", HERBS, "--sort", "latest", "--after", afterOf(first));
  await refused(1, /there is no community 1500000000000000999/, "read", "1500000000000000999");
  await refused(2, /no community of yours is named 'Sky'/, "read", "Sky");
});

test("communities read finds posts by words, the most liked first like the page, and lists those with media over the pages of the grid", async () => {
  assert.deepEqual(ids((await run("read", SKY, "--query", "mint")).posts), range(31, 33));
  assert.deepEqual(state.asked.at(-1), { of: "words", mode: "Likes", query: "mint" });
  await run("read", SKY, "--query", "mint", "--sort", "latest");
  assert.equal(state.asked.at(-1).mode, "Recency");
  assert.match((await run("read", SKY, "--query", "zzz")).posts, /^0 posts with 'zzz' in it/);
  const media = await run("read", SKY, "--media", "--limit", "9");
  assert.deepEqual(ids(media.posts), range(41, 43));
  // X gives no time on the second page of a grid: it is in the id.
  assert.equal(media.posts[2].at, "2025-12-14 00:28");
  await refused(2, /--media has one order/, "read", SKY, "--media", "--sort", "likes");
});

test("communities view shows text, rules, how to join and where the owner stands; members lists the people", async () => {
  const { community } = await run("view", SHIPS);
  assert.deepEqual(community, {
    id: SHIPS, name: "Ships", url: `https://x.com/i/communities/${SHIPS}`, members: 5801, you: "not a member", about: "Who grows <what>", topic: "Gardening", created: "2024-05-06 07:08", by: "@herb_ann (Ann)",
    joining: "on request: a moderator decides", question_to_who_asks: "Which ship & why?", you_and_joining: `you can ask to be let in: \`x-axi communities join ${SHIPS} --answer "<text>"\``, pinned_to_home: "no", rules: ["1. Be kind.", "2. No & never ads."],
  });
  const caves = (await run("view", CAVES)).community;
  assert.deepEqual([caves.adult_content, caves.you_and_joining, caves.removed_for_breaking], ["yes", "you cannot join: a moderator removed you from it, and you cannot join again", "Be kind."]);
  const first = await run("members", HERBS, "--limit", "1");
  assert.deepEqual(first.accounts, [{ user: "@herb_ann", name: "Ann", bio: "Grows & sells", verified: "no", you: "-" }]);
  assert.equal(first.x_counts, 5803);
  const rest = await run("members", HERBS, "--all", "--after", afterOf(first));
  assert.deepEqual(rest.accounts.map((row: any) => row.user), ["@herb_bo", "id:53"]);
  assert.equal(rest.not_shown, 1);
  assert.deepEqual((await run("members", HERBS, "--moderators")).accounts.map((row: any) => row.user), ["@herb_ann"]);
  await refused(1, /there is no community/, "members", "1500000000000000999");
});

test("communities join joins an open one, asks where a moderator decides, and sends nothing where X says no", async () => {
  const dry = await run("join", SKY, "--dry-run");
  assert.match(dry.would_send.request, /communityJoinButtonJoinMutation/);
  assert.match(JSON.stringify(dry), /its rules: Be kind\.; No & never ads\./);
  // The dry run says how to get out again if X refuses that from here.
  assert.match(dry.way_back, /communities leave \d+`; not proven over HTTP: .*Then in the page: the community, its button 'Joined', 'Leave'/);
  assert.equal(state.writes.length, 0);
  assert.deepEqual((await run("join", SKY)).changed, [{ what: "you", before: "not a member", after: "member" }]);
  assert.deepEqual(lastWrite(), { of: "join", communityId: SKY });
  assert.equal((await run("join", "Sky")).outcome, "no-op");
  state.refuse = true;
  await refused(1, /X did not take the request: CommunityJoinRequestUnavailable/, "join", SHIPS);
  state.refuse = false;
  assert.deepEqual((await run("join", SHIPS, "--answer", " The tall one ")).changed, [{ what: "you", before: "not a member", after: "asked to join, not answered yet" }]);
  assert.deepEqual(lastWrite(), { of: "ask", communityId: SHIPS, answer: "The tall one" });
  assert.equal((await run("join", SHIPS)).outcome, "no-op");
  const sent = state.writes.length;
  await refused(1, /you cannot join the community Caves .*a moderator removed you/, "join", CAVES);
  await refused(2, /at most 280 characters, this one 281/, "join", SHIPS, "--answer", "x".repeat(281));
  assert.equal(state.writes.length, sent);
});

test("communities leave leaves one, and says so when the owner is not in it or is its only admin", async () => {
  assert.deepEqual((await run("leave", "Sky")).changed, [{ what: "you", before: "member", after: "not a member" }]);
  assert.deepEqual(lastWrite(), { of: "leave", communityId: SKY });
  assert.equal((await run("leave", SKY)).outcome, "no-op");
  assert.equal((await run("leave", SKY, "--dry-run")).outcome, "no-op");
  await refused(2, /this community asks nothing/, "join", SKY, "--answer", "Hello");
  await refused(1, /you cannot leave the community Trees .*its only admin/, "leave", "Trees");
});
