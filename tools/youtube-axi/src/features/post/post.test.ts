import assert from "node:assert/strict";
import { test } from "node:test";
import { bench, changed } from "../../../test/e2e/bench.ts";
import { ANN, MINT, POST } from "../../../test/e2e/youtube.ts";

const it = bench("post");

test("a post whole: its words, its poll, its numbers, the own like", async () => {
  const { post, actions } = await it.ok("view", `https://www.youtube.com/post/${POST}`);
  assert.deepEqual([post.id, post.by, post.channel, post.when, post.likes, post.comments, post.you], [POST, "Ann Herb", "@herb_ann", "6 hours ago", "27", "1", "neither liked nor disliked"]);
  assert.match(post.text, /^Tea or coffee\?\nI ask/);
  // YouTube cuts the words of a long link; the whole address is what one can open.
  assert.match(post.text, /https:\/\/shop\.example\/products\/pot-and-lid$/);
  assert.deepEqual([post.poll, post.votes], [[{ choice: "Tea", share: "72%" }, { choice: "Coffee", share: "28%" }], "18 votes"]);
  assert.ok(actions.some((one: any) => one.command === `youtube-axi comments list ${POST}`));
  assert.match(JSON.stringify(await it.no("NOT_FOUND", "view", "UgkxNever0000000000000000000000000001")), /knows no post.*channel posts/);
  await it.no("VALIDATION_ERROR", "view", MINT);
  assert.equal(it.tube.channels[ANN].name, post.by);
});

test("like, dislike and take back, each with its own way back", async () => {
  for (const [path, state, stands] of [["like", "liked", "LIKE"], ["unlike", "neither", "INDIFFERENT"], ["dislike", "disliked", "DISLIKE"], ["unlike", "neither", "INDIFFERENT"]] as const) {
    assert.equal(changed(await it.ok(path, POST)).you, state);
    assert.equal(it.tube.postVote, stands);
  }
  assert.deepEqual(it.tube.writes.map((one) => one.sent.actions[0].split("|")[0]), ["LIKE", "UNLIKE", "DISLIKE", "UNDISLIKE"]);
  assert.equal((await it.ok("unlike", POST)).outcome, "no-op");
});
