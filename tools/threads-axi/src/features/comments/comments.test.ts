import assert from "node:assert/strict";
import { test } from "node:test";
import { bench, ids } from "../../../test/e2e/bench.ts";
import { COVERED, FILM, FIRST, LATER, PINNED, POEM, POEM2, UNDER, worldOf } from "../../../test/e2e/threads.ts";

const it = bench("comments");

test("the replies to the end, each with what it answers, a covered one marked, a pinned one first", async () => {
  const all = await it.ok("list", POEM, "--all");
  assert.deepEqual(all.replies.map((row: any) => [row.id, row.level, row.answers]), [[PINNED, 1, "post"], [FIRST, 1, "post"], [UNDER, 2, FIRST], [COVERED, 1, "post"], [LATER, 1, "post"]]);
  assert.match(all.replies[0].note, /pinned by the author/);
  assert.match(all.replies[3].note, /hidden behind a cover/);
  assert.equal(all.threads_counts, "4 direct replies");
  const first = await it.ok(POEM);
  assert.equal(first.replies.length, 4);
  const next = /--after (\S+?)[`"]/.exec(JSON.stringify(first))?.[1] as string;
  assert.deepEqual(ids(await it.rows("list", POEM, "--after", next)), [LATER]);
  const recent = await it.ok("list", POEM, "--order", "recent", "--limit", "2", "--fields", "text");
  assert.deepEqual(recent.replies, [{ id: PINNED, text: "Seeds are in the shop" }, { id: LATER, text: "I like mint" }]);
  assert.match(recent.page, /sort_order=recent/);
  // Two answers to one post: the second answers the same post, not the one above it, and what stands below it answers it.
  const { posts } = worldOf(it.world.fake);
  Object.assign(posts, { DRepl000021: { ...posts[UNDER], text: "Too much sun", at: posts[UNDER].at + 60 }, DRepl000022: { ...posts[UNDER], text: "Or wind", at: posts[UNDER].at + 120, answers: "DRepl000021" } });
  const talk = (rows: any[]): unknown[] => rows.map((row) => [row.id, row.level, row.answers]);
  const deep = [[FIRST, 1, "post"], [UNDER, 2, FIRST], ["DRepl000021", 2, FIRST], ["DRepl000022", 3, "DRepl000021"]];
  assert.deepEqual(talk((await it.ok("list", POEM)).replies).slice(1, 5), deep);
  assert.deepEqual(talk((await it.ok("list", POEM, "--order", "recent", "--all")).replies).slice(-4), deep);
  // The author's own next posts stand on the page between the post and the replies.
  assert.deepEqual(ids(all.author_goes_on), [POEM2]);
  assert.match(all.showing, /this is the whole list/);
  posts[POEM].direct_reply_count = 40;
  assert.match((await it.ok("list", POEM, "--all")).showing, /^all 7 Threads gives here, 4 of them direct replies; it counts 40$/);
  // Threads counts three there and names none.
  assert.match(JSON.stringify(await it.ok("list", FILM)), /0 replies that Threads shows you here/);
});
