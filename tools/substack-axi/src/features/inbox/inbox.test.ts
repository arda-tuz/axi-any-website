import assert from "node:assert/strict";
import { test } from "node:test";
import { bench, ids } from "../../../test/e2e/bench.ts";
import type { InboxState } from "./fake.ts";

const it = bench("inbox");

test("the inbox and its tabs: what is new, and how far a post was read", async () => {
  // The page opens the inbox in its order Priority, which is not by time: the newest is second here.
  const first = await it.ok("list", "--all");
  assert.deepEqual(ids(first.posts), ["p-901", "p-902"]);
  assert.match(JSON.stringify(first.view), /not by time/);
  assert.match(first.other_order, /--sort recent/);
  assert.match(first.posts[0].you, /50\s?%/);
  assert.equal(first.posts[1].you, "new");
  const recent = await it.ok("list", "--sort", "recent", "--all");
  assert.deepEqual(ids(recent.posts), ["p-902", "p-901"]);
  assert.match(JSON.stringify(recent.view), /newest first/);
  await it.no("VALIDATION_ERROR", "list", "--tab", "seen", "--sort", "recent");
  assert.deepEqual(ids(await it.rows("list", "--tab", "archived")), ["p-903"]);
  assert.deepEqual(ids(await it.rows("list", "--tab", "seen")), ["p-901"]);
  assert.deepEqual(ids(await it.rows("list", "--tab", "media")), ["p-902"]);
  assert.match(JSON.stringify(await it.ok("list", "--tab", "paid")), /0 posts/);
});

test("saved things of one kind or all", async () => {
  assert.deepEqual(ids(await it.rows("saved")), ["c-701", "p-901"]);
  assert.deepEqual(ids(await it.rows("saved", "--only", "posts")), ["p-901"]);
  assert.match(JSON.stringify(await it.ok("saved", "--only", "links")), /0 saved/);
});

test("archive a post and put it back; twice is no second change", async () => {
  const { archived } = it.world.stateOf<InboxState>("inbox");
  assert.equal((await it.ok("archive", "p-901")).outcome, "applied");
  assert.deepEqual([...archived].sort(), [901, 903]);
  assert.equal((await it.ok("archive", "p-901")).outcome, "no-op");
  assert.equal((await it.ok("unarchive", "https://herbs.substack.com/p/mint")).outcome, "applied");
  assert.deepEqual([...archived], [903]);
  assert.equal(it.world.fake.sent("inbox-archive").length, 1);
});
