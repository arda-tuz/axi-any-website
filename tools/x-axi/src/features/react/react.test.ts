import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { openWorld, type TestWorld } from "../../../test/e2e/harness.ts";
import { afterOf, COUNTS } from "../../../test/e2e/timeline.ts";
import { likeId, type ReactState } from "./fake.ts";

let world: TestWorld;
let state: ReactState;

before(async () => {
  world = await openWorld();
  state = world.stateOf<ReactState>("react");
  await world.signIn();
});

after(async () => {
  assert.deepEqual(world.fake.unmatched.map((r) => `${r.method} ${r.path}`), []);
  assert.deepEqual(world.fake.problems, []);
  await world.close();
});

const run = async (...args: string[]): Promise<any> => {
  const result = await world.run(["react", ...args, "--json"]);
  assert.equal(result.code, 0, result.stdout);
  return result.json();
};

test("react like and unlike change the heart, read it back, and send nothing when it is so already", async () => {
  const link = `https://x.com/sample_writer/status/${state.id}`;
  const liked = await run("like", link);
  assert.equal(liked.outcome, "applied");
  assert.deepEqual(liked.changed, [{ what: "liked", before: "no", after: "yes" }]);
  assert.match(liked.target, /by @sample_writer: Which tree is this\?/);
  assert.equal((await run("like", state.id)).outcome, "no-op");
  assert.deepEqual((await run("unlike", state.id)).changed, [{ what: "liked", before: "yes", after: "no" }]);
  assert.equal((await run("unlike", state.id)).outcome, "no-op");
  assert.deepEqual(state.writes, [`react-like ${state.id}`, `react-unlike ${state.id}`]);
});

test("react like says so when the post is unknown, when X refuses, and with --dry-run what it would send", async () => {
  const sent = state.writes.length;
  const unknown = await world.run(["react", "like", "2000000000000000999"]);
  assert.equal(unknown.code, 1);
  assert.match(unknown.stdout, /code: NOT_FOUND/);
  world.fake.override("react-like", { status: 404, body: "" }, 1);
  const refused = await world.run(["react", "like", state.id]);
  assert.equal(refused.code, 1);
  assert.match(refused.stdout, /nothing was changed/);
  assert.match((await run("like", state.id, "--dry-run")).would_send.request, /^POST \/graphql\/[\w-]+\/FavoriteTweet$/);
  assert.equal((await world.run(["react", "like", "tree"])).code, 2);
  assert.equal(state.writes.length, sent);
});

test("react unrepost undoes a repost, waiting until X shows it", async () => {
  assert.equal((await run("unrepost", state.id)).outcome, "no-op");
  state.reposted = true;
  state.slow = 1;
  const undone = await run("unrepost", state.id);
  state.slow = 0;
  assert.deepEqual(undone.changed, [{ what: "reposted", before: "yes", after: "no" }]);
  assert.match(undone.help[0], /react repost/);
});

test("react repost does not pretend: it fails with the page and the steps, and checks the result afterwards", async () => {
  const answer = await world.run(["react", "repost", state.id, "--json"]);
  assert.equal(answer.code, 1);
  const { code, outcome, page, steps } = answer.json();
  assert.equal(code, "NEEDS_BROWSER");
  assert.equal(outcome, "needs-browser");
  assert.equal(page, `https://x.com/sample_writer/status/${state.id}`);
  assert.match(answer.json().batch.map((one: any) => one.input.text).join(), /='article:has[^]*C\(\/\\\. Repost\$\/,\$0\)/);
  assert.match(steps[2], /choose 'Repost' \(not 'Quote'\)/);
  assert.match(answer.json().read_back, /^x-axi react repost \d+$/);
  state.reposted = true;
  assert.match((await run("repost", state.id)).result, /reposted already/);
  state.reposted = false;
});

test("react likes lists the own likes, newest like first, and --after goes on without a gap or a repeat", async () => {
  const ids = (answer: any): string[] => answer.likes.map((row: any) => row.id);
  const range = (from: number, to: number): string[] => Array.from({ length: from - to + 1 }, (_, i) => likeId(from - i));
  const first = await run("likes", "--limit", "3");
  assert.deepEqual(first.likes[0], { id: likeId(25), by: "@sample_writer (Sample Writer)", at: "2026-01-06 10:00", text: "Liked 25", has: "-", replies: COUNTS.replies, reposts: COUNTS.reposts, quotes: COUNTS.quotes, likes: COUNTS.likes, views: COUNTS.views, you: "liked", context: "-" });
  assert.deepEqual(ids(first), range(25, 23));
  assert.deepEqual(ids(await run("likes", "--after", afterOf(first))), range(22, 6));
  const whole = await run("likes", "--all", "--fields", "text");
  assert.deepEqual(ids(whole), range(25, 1));
  assert.deepEqual(whole.likes.at(-1), { id: likeId(1), text: "Liked 1" });
  const refusal = await world.run(["react", "likes", "--after", "00000000.kabc-1"]);
  assert.equal(refusal.code, 2, refusal.stdout);
});
