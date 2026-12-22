import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { openWorld, type TestWorld } from "../../../test/e2e/harness.ts";
import { afterOf } from "../../../test/e2e/timeline.ts";
import type { NotificationsState } from "./fake.ts";

let world: TestWorld;
let state: NotificationsState;

before(async () => {
  world = await openWorld();
  state = world.stateOf<NotificationsState>("notifications");
  await world.signIn();
});

after(async () => {
  assert.deepEqual(world.fake.unmatched.map((r) => `${r.method} ${r.path}`), []);
  assert.deepEqual(world.fake.problems, []);
  await world.close();
});

const run = async (...args: string[]): Promise<any> => {
  const result = await world.run(["notifications", ...args, "--json"]);
  assert.equal(result.code, 0, result.stdout);
  return result.json();
};

test("notifications lists who did what, newest first, marks the new ones, and leaves the bell alone", async () => {
  const first = await run("--limit", "4");
  assert.deepEqual(first.notifications.map((n: any) => [n.kind, n.new, n.by, n.posts]), [
    ["users followed you", "yes", "@ann_sample, @bo_sample", "-"],
    ["user mentioned you", "yes", "@sample_writer", "2000000000000000801"],
    ["new posts of a bell", "no", "-", "-"],
    ["users liked your post", "no", "@cem_sample", "2000000000000000802"],
  ]);
  assert.equal(first.notifications[0].text, "Ann & 7 others followed you");
  assert.equal(first.notifications[0].link, "https://x.com/sample_reader/followers");
  assert.equal(first.notifications[3].text, "Cem liked your post: My garden");
  assert.equal(first.notifications[3].at, "2026-01-05 09:55");
  assert.equal(first.unread_on_the_bell, 9);
  assert.deepEqual((await run("--after", afterOf(first))).notifications.map((n: any) => n.by), ["@dia_sample"]);
  assert.equal(state.unread, 9);
  assert.deepEqual(state.seen, []);
});

test("notifications --new keeps the new ones only, and an empty list says so", async () => {
  const fresh = await run("--new");
  assert.equal(fresh.notifications.length, 2);
  assert.doesNotMatch(JSON.stringify(fresh.help), /--after/);
  state.empty = true;
  assert.match((await run()).notifications, /0 notifications in the tab All/);
  state.empty = false;
});

test("notifications does not guess what is new when X does not say it", async () => {
  state.silent = true;
  const unsure = await run("--limit", "3");
  assert.deepEqual(unsure.notifications.map((n: any) => n.new), ["-", "-", "-"]);
  assert.equal(unsure.new_in_these_rows, "X did not say");
  const refused = await world.run(["notifications", "--new"]);
  assert.equal(refused.code, 1);
  assert.match(refused.stdout, /X did not say which notifications are new/);
  state.silent = false;
});

test("notifications --limit cuts inside a page and goes on with the next row; a cursor of another list is refused", async () => {
  const one = await run("--limit", "1");
  assert.deepEqual((await run("--limit", "2", "--after", afterOf(one))).notifications.map((n: any) => n.at), ["2026-01-05 09:59", "2026-01-05 09:56"]);
  for (const args of [["--after", "garbage"], ["mentions", "--after", afterOf(one)], ["posts", "--after", afterOf(one)]]) {
    const refused = await world.run(["notifications", ...args]);
    assert.equal(refused.code, 2, refused.stdout);
    assert.match(refused.stdout, /was not printed for this list/);
  }
});

test("notifications posts reads the posts behind 'New post notifications', and the row says so", async () => {
  const all = await run();
  assert.equal(all.notifications[2].link, "https://x.com/notifications/device_follow");
  assert.match(all.help.join("\n"), /x-axi notifications posts/);
  const answer = await run("posts");
  assert.deepEqual(answer.posts.map((p: any) => [p.id, p.text]), [["2000000000000000811", "A frog moved in"], ["2000000000000000810", "The pond is full"]]);
  assert.deepEqual((await run("posts", "--limit", "1", "--after", afterOf(await run("posts", "--limit", "1")))).posts.map((p: any) => p.text), ["The pond is full"]);
  assert.deepEqual(state.seen, []);
});

test("notifications mentions prints them as posts", async () => {
  const answer = await run("mentions");
  assert.deepEqual(answer.notifications.map((n: any) => [n.id, n.text, n.new]), [["2000000000000000801", "@sample_reader is this a pond?", "yes"]]);
});

test("notifications count says how many are unread, and an X that refuses is an error", async () => {
  const counts = await run("count");
  assert.deepEqual([counts.unread_notifications, counts.unread_chats], [9, 2]);
  assert.match(counts.about_chats, /x-axi messages/);
  world.fake.override("notifications-badge", { status: 429, headers: { "x-rate-limit-reset": String(Math.floor(Date.now() / 1000) + 60) }, body: "Rate limit exceeded" }, 1);
  const limited = await world.run(["notifications", "count"]);
  assert.equal(limited.code, 1);
  assert.match(limited.stdout, /code: RATE_LIMITED/);
});

test("notifications seen clears the bell up to the newest one; a dry run and a second run send nothing", async () => {
  assert.equal((await run("seen", "--dry-run")).would_send.operation, "notifications-seen");
  assert.deepEqual(state.seen, []);
  const done = await run("seen");
  assert.deepEqual(done.changed, [{ what: "unread", before: "9", after: "0" }]);
  assert.match(done.way_back, /^none: X no longer says which notifications were new/);
  assert.deepEqual(state.seen, ["TOP"]);
  assert.equal((await run("seen")).outcome, "no-op");
  assert.match((await run("--new")).notifications, /0 new notifications/);
});
