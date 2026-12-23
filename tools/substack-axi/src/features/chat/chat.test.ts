import assert from "node:assert/strict";
import { test } from "node:test";
import { bench, changed, ids } from "../../../test/e2e/bench.ts";
import { CHANNEL, CLOSED, MINE, OLD, OPEN, THEIRS, type ChatState } from "./fake.ts";

const it = bench("chat");
const state = (): ChatState => it.world.stateOf<ChatState>("chat");

test("a chat: its threads by pages, newest first, and what the reader may do there", async () => {
  const first = await it.ok("list", `ch-${CHANNEL}`);
  assert.deepEqual(ids(first.threads), [`cp-${OPEN}`, `cp-${CLOSED}`]);
  assert.equal(first.channel.members, "1.2K");
  assert.equal(first.channel.who_answers, "all subscribers");
  assert.equal(first.threads[1].for, "paid subscribers");
  assert.deepEqual(first.threads.map((row: any) => [row.replies, row.reactions]), [[2, "upvote 4"], [7, "0"]]);
  assert.deepEqual(ids(await it.rows("list", "herbs")), [`cp-${OPEN}`, `cp-${CLOSED}`]);
  assert.match(JSON.stringify((await it.no("NOT_FOUND", "list", "502")).help), /messages/);
  assert.deepEqual(ids(await it.rows("list", CHANNEL, "--all")), [OPEN, CLOSED, OLD].map((id) => `cp-${id}`));
  assert.equal((await it.no("NOT_FOUND", "list", "10000000-0000-4000-8000-00000000000f")).code, "NOT_FOUND");
});

test("a thread is read with its replies and what each answers; one for paying readers says why there are none", async () => {
  const thread = await it.ok("view", `cp-${OPEN}`);
  assert.equal(thread.thread.text, "What grows on your sill? https://files.example/sill.png");
  assert.equal(thread.replies[1].answers, `cr-${THEIRS}`);
  assert.equal(thread.replies[0].reactions, "upvote 2");
  assert.equal(thread.place.row, "1 of the 3 shown");
  const closed = JSON.stringify(await it.ok("view", `cp-${CLOSED}`));
  assert.match(closed, /pa(y|id)/i);
  assert.equal((await it.ok("view", `cp-${OPEN}`, "--replies", "0")).replies, "2, not printed: --replies 0");
});

test("the reactions: who gave which, and the names there are", async () => {
  const given = await it.ok("reactors", `cp-${OPEN}`);
  assert.match(given.count, /1 of 4/);
  assert.match(given.showing, /it counts 4/);
  assert.deepEqual(given.reactions ?? given.people, [{ id: "@herb_ann", name: "Ann Herb", reaction: "upvote", at: "2026-11-18 09:30" }]);
  const names = await it.rows("reactions", "--all");
  assert.equal(names[0].id, "thumbs_up");
  assert.equal(names.length, 53);
  assert.deepEqual(ids(await it.rows("reactions", "--search", "ant")), ["ant"]);
});

test("search finds threads and replies, each with the thread to open", async () => {
  const hits = await it.rows("search", `ch-${CHANNEL}`, "mint");
  assert.deepEqual(hits.map((hit) => [hit.kind, hit.thread]), [["reply", `cp-${OPEN}`], ["thread", `cp-${OLD}`]]);
  assert.match(JSON.stringify(await it.ok("search", CHANNEL, "zzz")), /0 hits/);
});

test("a reply is written with a quote and deleted again; another person's reply is not", async () => {
  const text = "Mint too\n\nand sage";
  const dry = await it.ok("reply", `cp-${OPEN}`, "--text", text, "--dry-run");
  assert.equal(state().replies.length, 2);
  assert.match(JSON.stringify(dry), /What grows on your sill/);
  const done = await it.ok("reply", `cp-${OPEN}`, "--text", text, "--to", `cr-${THEIRS}`);
  assert.equal(it.sent("chat-reply").body, text);
  assert.equal(it.sent("chat-reply").quote_id, THEIRS);
  const id = changed(done).reply;
  assert.equal(`cr-${state().replies.at(-1).comment.id}`, id);
  await it.ok("delete", `cp-${OPEN}`, id);
  assert.equal(state().replies.length, 2);
  await it.no("FORBIDDEN", "delete", `cp-${OPEN}`, `cr-${THEIRS}`);
  await it.no("NOT_FOUND", "delete", `cp-${OPEN}`, id);
  assert.ok(state().replies.some((one) => one.comment.id === MINE));
});

test("react and unreact change the reader's own reaction only", async () => {
  assert.equal((await it.ok("react", `cp-${OPEN}`)).outcome, "applied");
  assert.equal(it.sent("chat-react").reaction, "thumbs_up");
  assert.equal((await it.ok("react", `cp-${OPEN}`)).outcome, "no-op");
  assert.equal((await it.ok("unreact", `cp-${OPEN}`)).outcome, "applied");
  assert.equal(state().reactions.length, 1);
  await it.no("VALIDATION_ERROR", "react", `cp-${OPEN}`, "--with", "no_such_sign");
});

test("mute and pin of a chat, and back", async () => {
  for (const command of ["mute", "unmute", "pin", "unpin"]) assert.match((await it.ok(command, `ch-${CHANNEL}`)).outcome, /applied|accepted/);
  const { world } = state();
  assert.deepEqual(world.writes.slice(-4).map((one) => one.of), ["chat-mute", "chat-mute", "chat-pin", "chat-unpin"]);
});
