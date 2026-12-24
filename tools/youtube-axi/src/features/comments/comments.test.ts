import assert from "node:assert/strict";
import { test } from "node:test";
import { bench, cells, changed, ids } from "../../../test/e2e/bench.ts";
import { ANSWER, FIRST, GONE, MINT, MYANSWER, OWN, POST, SAGE, SECOND } from "../../../test/e2e/youtube.ts";

const it = bench("comments");

test("the comments of a video as YouTube ranks them, by time, and with the replies below each", async () => {
  const top = await it.ok("list", MINT, "--limit", "9");
  assert.deepEqual(cells(top.comments, "id", "level", "by", "text", "when", "likes", "replies", "you", "note"), [
    [FIRST, 1, "@bo_sails", "Mine died. Why & how?", "2 weeks ago", "14", 2, "-", "pinned, heart from the creator"],
    [SECOND, 1, "@herb_ann", "Seeds are in the shop", "3 weeks ago (edited)", "1900", 0, "liked", "wrote the video"],
    [OWN, 1, "@sample_viewer", "I like mint", "1 day ago", "0", 0, "yours", "-"],
  ]);
  assert.equal(top.youtube_counts, "5 comments, replies among them");
  assert.deepEqual(ids(await it.rows("list", MINT, "--order", "newest", "--limit", "9")), [OWN, FIRST, SECOND]);
  assert.deepEqual(cells(await it.rows("list", MINT, "--replies", "--limit", "4"), "id", "level"), [[FIRST, 1], [ANSWER, 2], [MYANSWER, 2], [SECOND, 1]]);
  assert.match((await it.ok("list", SAGE)).comments, /^0 comments/);
  // YouTube says nothing at all of a video that does not exist: that is not "0 comments".
  await it.no("NOT_FOUND", "list", GONE);
  it.tube.videos[SAGE].closed = true;
  assert.equal((await it.ok("list", SAGE)).youtube_says, "Comments are turned off.");
});

test("one comment whole, one reply, and the replies alone; by address too", async () => {
  const { comment, actions } = await it.ok("view", MINT, FIRST);
  assert.deepEqual([comment.text, comment.replies], ["Mine died.\nWhy & how?", 2]);
  assert.ok(actions.some((one: any) => one.command === `youtube-axi comments like ${MINT} ${FIRST}`));
  assert.equal((await it.ok("view", MINT, MYANSWER)).comment.answers_to, FIRST);
  assert.equal((await it.ok("view", `https://www.youtube.com/watch?v=${MINT}&lc=${SECOND}`)).comment.you, "liked");
  assert.deepEqual(ids(await it.rows("replies", MINT, FIRST)), [ANSWER, MYANSWER]);
  await it.no("NOT_FOUND", "view", MINT, "Ugxnever00000000000000000");
  await it.no("VALIDATION_ERROR", "view", MINT);
});

test("the comments of a post are read and written the same way", async () => {
  const [one] = await it.rows("list", POST);
  assert.equal(one?.text, "A fine post");
  assert.deepEqual(ids(await it.rows("list", `https://www.youtube.com/post/${POST}`, "--order", "newest")), [one?.id]);
  const made = changed(await it.ok("add", POST, "--text", "deneme"));
  assert.equal(it.tube.comments[made.id]?.video, POST);
  await it.ok("delete", POST, made.id);
  assert.equal(it.tube.comments[made.id], undefined);
});

test("write, change, answer, change the answer, delete", async () => {
  const made = await it.ok("add", MINT, "--text", "deneme\nwith two lines");
  const { id, text } = changed(made);
  assert.equal(text, "deneme\nwith two lines");
  assert.match(JSON.stringify(made.help), new RegExp(`comments delete ${MINT} ${id}`));
  assert.equal(changed(await it.ok("edit", MINT, id, "--text", "deneme 2")).text, "deneme 2");
  assert.equal((await it.ok("edit", MINT, id, "--text", "deneme 2")).outcome, "no-op");
  const answer = changed(await it.ok("reply", MINT, id, "--text", "deneme 3"));
  assert.ok(answer.id.startsWith(`${id}.`));
  // YouTube shows a new reply some seconds late: the tool knows that it wrote it, and waits for it instead of denying it.
  it.tube.late = 1;
  assert.match((await it.ok("replies", MINT, id)).not_in_it_yet, new RegExp(answer.id));
  it.tube.late = 2;
  assert.equal(changed(await it.ok("edit", MINT, answer.id, "--text", "deneme 4")).text, "deneme 4");
  assert.equal(it.sent("reply-edit").replyText, "deneme 4");
  assert.equal(changed(await it.ok("delete", MINT, id)).exists, "no");
  assert.deepEqual([it.tube.comments[id], it.tube.comments[answer.id]], [undefined, undefined]);
  assert.ok(!("not_in_it_yet" in (await it.ok("list", MINT, "--limit", "9"))));
  // Signs of formatting are drawn, not lost: the change is what was asked for.
  const bold = await it.ok("add", MINT, "--text", "a *bold* deneme");
  assert.deepEqual([bold.outcome, changed(bold).text], ["applied", "a *bold* deneme"]);
  assert.match(JSON.stringify(bold.help), /comments delete/);
  assert.equal((await it.ok("edit", MINT, changed(bold).id, "--text", "an _odd_ deneme")).outcome, "applied");
  await it.ok("delete", MINT, changed(bold).id);
});

test("a vote on a comment and its way back, whichever it was", async () => {
  for (const [path, state] of [["like", "liked"], ["unlike", "neither"], ["dislike", "disliked"], ["unlike", "neither"]] as const) {
    assert.equal(changed(await it.ok(path, MINT, FIRST)).you, state);
    assert.equal(it.tube.comments[FIRST]?.vote ?? "neither", state);
  }
  // YouTube has a command of its own for each of the two ways back.
  assert.deepEqual(it.tube.writes.filter((one) => one.of === "comment-act").slice(-4).map((one) => one.sent.actions[0].split("|")[0]), ["like", "unlike", "dislike", "undislike"]);
  assert.equal((await it.ok("unlike", MINT, FIRST)).outcome, "no-op");
  // The way back is to the state before, whichever it was.
  await it.ok("dislike", MINT, FIRST);
  assert.match(JSON.stringify((await it.ok("like", MINT, FIRST)).help), /comments dislike/);
});

test("what is not the owner's, and what YouTube refuses", async () => {
  await it.no("FORBIDDEN", "edit", MINT, FIRST, "--text", "x");
  await it.no("FORBIDDEN", "delete", MINT, SECOND);
  assert.match(JSON.stringify(await it.no("YOUTUBE_ERROR", "add", MINT, "--text", "refuse me")), /Comment failed to post.*"outcome": ?"not applied"/);
  await it.no("VALIDATION_ERROR", "add", MINT, "--text", "  ");
});
