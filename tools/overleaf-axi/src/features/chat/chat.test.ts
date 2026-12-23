import assert from "node:assert/strict";
import { test } from "node:test";
import { bench, changed } from "../../../test/e2e/bench.ts";
import { ADA } from "../../../test/e2e/overleaf.ts";

const it = bench("chat");
const said = (answer: { messages: Array<{ said: string }> }): string[] => answer.messages.map((one) => one.said);

test("the chat is read newest first, exactly as many as asked for, and to its end", async () => {
  assert.deepEqual(said(await it.ok("list", "Sample thesis")), ["Good", "Yes, on Monday", "Shall we start?"]);
  assert.deepEqual(said(await it.ok("list", "Sample thesis", "--limit", "2")), ["Good", "Yes, on Monday"]);
  assert.deepEqual(said(await it.ok("list", "Sample thesis", "--limit", "1", "--offset", "2")), ["Shall we start?"]);
  for (let i = 0; i < 60; i += 1) it.site.named("Group report").chat.unshift(it.site.message(`note ${i}`, ADA));
  assert.equal((await it.ok("list", "Group report", "--all")).messages.length, 60);
  assert.match(JSON.stringify(await it.ok("list", "Lecture notes")), /0 messages/);
});

test("a message is written, changed and deleted, also one far down", async () => {
  const { id } = changed(await it.ok("send", "Sample thesis", "deneme"));
  assert.equal(it.thesis.chat[0].content, "deneme");
  await it.ok("edit", "Sample thesis", id, "deneme 2");
  assert.equal(it.thesis.chat[0].content, "deneme 2");
  await it.ok("delete", "Sample thesis", id);
  assert.equal(it.thesis.chat.length, 3);
  await it.no("VALIDATION_ERROR", "send", "Sample thesis", " ");
  const old = it.site.named("Group report").chat.at(-1).id;
  await it.ok("edit", "Group report", old, "the first");
  assert.equal(it.site.named("Group report").chat.at(-1).content, "the first");
  await it.no("NOT_FOUND", "delete", "Sample thesis", "ffffffffffffffffffffffff");
});
