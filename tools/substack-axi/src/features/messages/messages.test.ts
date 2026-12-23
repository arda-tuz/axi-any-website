import assert from "node:assert/strict";
import { test } from "node:test";
import { bench, ids } from "../../../test/e2e/bench.ts";
import { ASKED, at, CHANNEL, SPAM, TALK, type MessagesState } from "./fake.ts";

const it = bench("messages");
const state = (): MessagesState => it.world.stateOf<MessagesState>("messages");

test("conversations and chats in one list, with what is unread, pinned and muted", async () => {
  const rows = await it.rows("list", "--all");
  assert.deepEqual(ids(rows), [`dm-${TALK}`, `ch-${CHANNEL}`]);
  assert.deepEqual([rows[0].unread, rows[0].state], [2, "pinned, muted"]);
  assert.deepEqual(ids(await it.rows("list", "--search", "herb_ann")), [`dm-${TALK}`]);
  assert.deepEqual(ids(await it.rows("list", "--tab", "people")), [`dm-${TALK}`]);
  assert.deepEqual(ids(await it.rows("list", "--tab", "unread")), [`dm-${TALK}`]);
  assert.deepEqual((await it.rows("requests")).map((row) => [row.id, row.kind]), [[`dm-${ASKED}`, "request"], [`dm-${SPAM}`, "taken for spam"]]);
});

test("a conversation by id or by the person, newest message first, to its beginning", async () => {
  const rows = await it.rows("view", `dm-${TALK}`, "--all");
  assert.deepEqual(ids(rows), [at(3), at(2), at(1)]);
  assert.equal(rows[0].text, "Yes, on Monday https://files.example/map.png");
  assert.equal(rows[1].reactions, "upvote 1");
  assert.deepEqual(ids(await it.rows("view", "@herb_ann")), [at(3), at(2)]);
  await it.no("NOT_FOUND", "view", "@bo_sails");
  await it.no("NOT_FOUND", "view", "dm-40000000-0000-4000-8000-00000000000f");
});

test("what only the page may do is handed over with the input checked and nothing sent", async () => {
  const send = await it.no("NEEDS_BROWSER", "send", "@herb_ann", "--text", "Until Monday");
  assert.equal(send.text, "Until Monday");
  assert.match(JSON.stringify(send.batch), /Until Monday/);
  for (const args of [["edit", TALK, at(2), "--text", "Shall we?"], ["react", TALK, at(3)], ["seen", TALK], ["unseen", TALK], ["mute", TALK], ["mute", TALK, "--for", "8h"], ["accept", ASKED], ["refuse", ASKED]]) {
    const answer = await it.no("NEEDS_BROWSER", ...args);
    assert.ok(answer.steps.length && answer.read_back, JSON.stringify(answer));
  }
  await it.no("FORBIDDEN", "send", "@cem_quiet", "--text", "Hello");
  await it.no("FORBIDDEN", "edit", TALK, at(3), "--text", "Not mine");
  await it.no("VALIDATION_ERROR", "send", "@sample_reader", "--text", "Hello me");
  await it.no("VALIDATION_ERROR", "react", TALK, at(3), "--with", "no_such_sign");
  assert.deepEqual(state().world.writes, []);
});

test("what a program may do: unpin, unmute, take a reaction back, delete an own message, leave", async () => {
  await it.ok("unpin", TALK);
  assert.equal(state().pinned, false);
  assert.equal((await it.ok("unpin", TALK)).outcome, "no-op");
  await it.no("NEEDS_BROWSER", "pin", TALK);
  await it.ok("unmute", TALK);
  await it.ok("unreact", TALK, at(2), "--with", "upvote");
  assert.deepEqual(it.sent("messages-unreact"), { reaction: "upvote" });
  await it.no("FORBIDDEN", "delete", TALK, at(3));
  await it.ok("delete", TALK, at(2));
  assert.deepEqual([...state().deleted], [at(2)]);
  await it.ok("leave", TALK);
  assert.equal(state().left, true);
});
