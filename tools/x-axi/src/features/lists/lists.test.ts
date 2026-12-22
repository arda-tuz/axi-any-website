import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { openWorld, type TestWorld } from "../../../test/e2e/harness.ts";
import { afterOf } from "../../../test/e2e/timeline.ts";
import { HERBS, idOf, POSTS, SHIPS, SKY, TREES, type ListsState } from "./fake.ts";

let world: TestWorld;
let state: ListsState;

before(async () => {
  world = await openWorld();
  state = world.stateOf<ListsState>("lists");
  await world.signIn();
});

after(async () => {
  assert.deepEqual(world.fake.unmatched.map((r) => `${r.method} ${r.path}`), []);
  assert.deepEqual(world.fake.problems, []);
  await world.close();
});

const run = async (...args: string[]): Promise<any> => {
  const result = await world.run(["lists", ...args, "--json"]);
  assert.equal(result.code, 0, result.stdout);
  return result.json();
};
const refused = async (code: number, pattern: RegExp, ...args: string[]): Promise<void> => {
  const result = await world.run(["lists", ...args]);
  assert.equal(result.code, code, result.stdout);
  assert.match(result.stdout, pattern);
};
const ids = (rows: any[]): string[] => rows.map((row) => row.id);
const range = (from: number, to: number): string[] => Array.from({ length: to - from + 1 }, (_, i) => idOf(from + i));
const lastWrite = (): unknown => {
  const { of, sent } = state.writes.at(-1) as { of: string; sent: Record<string, unknown> };
  return { of, ...Object.fromEntries(Object.entries(sent).filter(([key]) => !key.startsWith("__relay"))) };
};

test("lists prints the own and followed lists, each once, without X's suggestions", async () => {
  state.tabs.push(`List:${SKY}`);
  const answer = await run();
  assert.deepEqual(answer.lists, [
    { id: SKY, name: "Sky", by: "@sky_office", visibility: "public", members: "1", followers: "2.2K", you: "following, pinned to Home" },
    { id: HERBS, name: "Herbs & spices", by: "@sample_reader", visibility: "private", members: "2", followers: "0", you: "your own" },
    { id: TREES, name: "Trees", by: "@sample_reader", visibility: "public", members: "0", followers: "0", you: "your own" },
  ]);
  state.tabs.pop();
});

test("lists find searches by words, or prints X's suggestions, and lists of names a person's lists", async () => {
  const found = await run("find", "s");
  assert.deepEqual(ids(found.lists), [SKY, SHIPS]);
  assert.deepEqual(ids((await run("find", "s", "--limit", "5", "--after", afterOf(await run("find", "s", "--limit", "1")))).lists), [SHIPS]);
  assert.match((await run("find", "zzz")).lists, /^0 lists for 'zzz'/);
  assert.deepEqual(ids((await run("find")).lists), [SHIPS]);
  assert.deepEqual(ids((await run("of", "@sky_office")).lists), [SKY, SHIPS]);
  assert.deepEqual(ids((await run("of", "@sky_office", "--with")).lists), [SKY]);
  assert.match((await run("of", "@herb_ann", "--with")).lists, /^0 lists with @herb_ann in it/);
  await refused(1, /there is no account @nobody_here/, "of", "@nobody_here");
});

test("lists read prints what a list is and its posts, and goes on below --limit without a gap or a repeat", async () => {
  const first = await run("read", "Sky", "--limit", "3");
  assert.deepEqual(first.list, { id: SKY, name: "Sky", url: `https://x.com/i/lists/${SKY}`, by: "@sky_office", visibility: "public", members: 1, followers: 2263, you_follow_it: "yes" });
  assert.deepEqual(ids(first.posts), range(1, 3));
  assert.match(first.posts[1].text, /characters in all\)$/);
  const rest = await run("read", `https://x.com/i/lists/${SKY}`, "--limit", "100", "--after", afterOf(first), "--full");
  assert.deepEqual(ids(rest.posts), range(4, POSTS));
  assert.match(rest.showing, /this is the end/);
  assert.match((await run("read", SKY, "--limit", "2", "--full")).posts[1].text, /Then rain\.$/);
  const herbs = await run("read", "herbs & spices");
  assert.equal(herbs.list.about, "Who grows <what>");
  assert.equal(herbs.list.by, "@sample_reader (you)");
  assert.match(herbs.posts, /^0 posts/);
  await refused(2, /was not printed for this list/, "read", SHIPS, "--after", afterOf(first));
  await refused(1, /there is no list 1000000000000000777, or it is a private one/, "read", "1000000000000000777");
  await refused(2, /no list is named 'Nothing'/, "read", "Nothing");
});

test("lists members and followers list the people, although X puts its end mark on every page", async () => {
  const first = await run("members", "Herbs & spices", "--limit", "1");
  assert.deepEqual(first.accounts, [{ user: "@herb_ann", name: "Ann", bio: "Grows & sells", verified: "no", you: "-" }]);
  assert.equal(first.x_counts, 2);
  assert.deepEqual((await run("members", HERBS, "--limit", "9", "--after", afterOf(first))).accounts.map((row: any) => row.user), ["@herb_bo"]);
  assert.equal((await run("members", HERBS, "--all")).read, "2 pages of X");
  assert.deepEqual((await run("followers", SKY)).accounts.map((row: any) => row.user), ["@sample_reader"]);
  assert.match((await run("members", TREES)).accounts, /^0 accounts are in it/);
  await refused(1, /there is no list/, "members", "1000000000000000777");
});

test("lists create makes a private list unless told otherwise, reads it back, and does not make a second one of the name", async () => {
  const made = await run("create", " Moss ", "--about", "Green");
  assert.equal(made.outcome, "applied");
  assert.deepEqual(lastWrite(), { of: "create", name: "Moss", description: "Green", isPrivate: true });
  const { id } = Object.fromEntries(made.changed.map((row: any) => [row.what, row.after]));
  assert.deepEqual(made.changed.map((row: any) => [row.what, row.after]), [["id", id], ["name", "Moss"], ["about", "Green"], ["visibility", "private"]]);
  assert.equal((await run("create", "Moss")).outcome, "no-op");
  assert.equal((await run("create", "Fern", "--public")).outcome, "applied");
  assert.deepEqual(lastWrite(), { of: "create", name: "Fern", description: null, isPrivate: false });
  const sent = state.writes.length;
  await refused(2, /1 to 25 characters, this one 26/, "create", "x".repeat(26));
  await refused(2, /at most 100 characters/, "create", "Ivy", "--about", "x".repeat(101));
  assert.match((await run("create", "Ivy", "--dry-run")).would_send.request, /ListCreate/);
  assert.equal(state.writes.length, sent);
  // X can answer with an id and make nothing: then the command does not say that the list exists.
  state.swallow = true;
  assert.equal((await run("create", "Ghost")).outcome, "unknown");
  state.swallow = false;
});

test("lists edit sends what stays together with what changes", async () => {
  const done = await run("edit", "Moss", "--name", "Moss & lichen");
  assert.deepEqual(done.changed, [{ what: "name", before: "Moss", after: "Moss & lichen" }]);
  const { listId, ...sent } = lastWrite() as Record<string, unknown>;
  assert.deepEqual(sent, { of: "update", name: "Moss & lichen", description: "Green", isPrivate: true });
  assert.deepEqual((await run("edit", String(listId), "--about", "", "--public")).changed, [{ what: "about", before: "Green", after: "-" }, { what: "visibility", before: "private", after: "public" }]);
  assert.equal((lastWrite() as any).description, null);
  assert.equal((await run("edit", String(listId), "--public")).outcome, "no-op");
  await refused(2, /nothing to change/, "edit", "Trees");
  await refused(2, /is not yours/, "edit", SKY, "--name", "Mine");
});

test("lists add and take-out change one person and read it back; X's refusal is an error", async () => {
  assert.deepEqual((await run("add", "Trees", "@herb_ann")).changed, [{ what: "in_the_list", before: "no", after: "yes" }]);
  assert.deepEqual(lastWrite(), { of: "add", listId: TREES, userId: "31" });
  assert.equal((await run("add", "Trees", "@herb_ann")).outcome, "no-op");
  assert.deepEqual((await run("take-out", "Trees", "@herb_ann")).changed, [{ what: "in_the_list", before: "yes", after: "no" }]);
  assert.equal((await run("take-out", TREES, "@herb_ann")).outcome, "no-op");
  await refused(1, /a list holds 5,000 accounts at most/, "add", "Trees", "@sky_office");
  await refused(2, /is not yours/, "add", SKY, "@herb_ann");
  await refused(1, /there is no account @nobody_here/, "add", "Trees", "@nobody_here");
});

test("lists delete names the list, deletes it at once, and reads back that it is gone", async () => {
  const sent = state.writes.length;
  await refused(2, /is not yours/, "delete", SKY);
  const planned = await run("delete", "Trees", "--dry-run");
  assert.match(planned.target, /^list Trees \(id 1000000000000000202, public, by @sample_reader\) with 0 members/);
  assert.match(planned.way_back, /^none: /);
  assert.match(planned.would_send.request, /listEditSlotDeleteMutation/);
  assert.equal(state.writes.length, sent);
  assert.deepEqual((await run("delete", "Trees")).changed, [{ what: "list", before: "Trees", after: "gone" }]);
  await refused(2, /no list is named 'Trees'/, "delete", "Trees");
});

test("lists follow and unfollow change a list of somebody else, not an own one", async () => {
  assert.deepEqual((await run("follow", SHIPS)).changed, [{ what: "following", before: "no", after: "yes" }]);
  assert.equal((await run("follow", SHIPS)).outcome, "no-op");
  assert.equal((await run("unfollow", "Ships")).outcome, "applied");
  assert.deepEqual(lastWrite(), { of: "unfollow", listId: SHIPS });
  await refused(2, /is your own/, "follow", HERBS);
});

test("lists pin, unpin and order change the tabs of Home and keep every other tab", async () => {
  assert.deepEqual((await run("pin", "Sky")).changed, [{ what: "pinned", before: "no", after: "yes" }, { what: "place", before: "-", after: "3" }]);
  assert.deepEqual(lastWrite(), { of: "pin", id: SKY, type: "List", strId: null });
  assert.equal((await run("pin", SKY)).outcome, "no-op");
  assert.equal((await run("pin", "sea")).outcome, "applied");
  assert.deepEqual(lastWrite(), { of: "pin", id: "0", type: "Tag", strId: "tag-Sea" });
  await refused(1, /no more tabs fit on Home/, "pin", "Harbour talk");
  assert.deepEqual(lastWrite(), { of: "pin", id: "88", type: "Community", strId: null });
  const moved = await run("order", "Sea", SKY);
  assert.deepEqual(moved.changed, [{ what: "tabs", before: "AI, Garden, Sky, Sea", after: "Sea, Sky, AI, Garden" }]);
  assert.deepEqual((lastWrite() as any).pinnedTimelineItems[1], { id: SKY, pinned_timeline_type: "List", str_id: null });
  assert.deepEqual(state.tabs, ["Tag:Sea", `List:${SKY}`, "Tag:AI", "Tag:Garden"]);
  assert.equal((await run("order", "sea")).outcome, "no-op");
  assert.equal((await run("unpin", "Sea")).outcome, "applied");
  assert.equal((await run("unpin", "Sky")).outcome, "applied");
  assert.deepEqual(state.tabs, ["Tag:AI", "Tag:Garden"]);
  await refused(2, /no pinned tab is named 'Sea'/, "unpin", "Sea");
  await refused(2, /named twice/, "order", "AI", "AI");
});
