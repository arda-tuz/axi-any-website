import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { test } from "node:test";
import { bench, changed, ids } from "../../../test/e2e/bench.ts";
import { BO, FILM } from "../../../test/e2e/threads.ts";
import type { MessageState } from "./fake.ts";

const it = bench("messages");
const threads = (): Record<string, any> => it.world.stateOf<MessageState>("messages").threads;
const [WITH_ANN, WITH_BO, FROM_DEE] = ["2700000000000001", "2700000000000002", "2700000000000003"];

test("the conversations of each folder, the requests, a search and the number of unread ones", async () => {
  assert.deepEqual((await it.rows("list", "--all")).map((row: any) => [row.id, row.with, row.last, row.unread, row.muted]), [[WITH_ANN, "@herb_ann", "Look at this", "yes", "no"], [WITH_BO, "@bo_sails", `Watch it grow; https://www.threads.com/x; post ${FILM}`, "no", "yes"]]);
  assert.deepEqual(ids(await it.rows("requests")), [FROM_DEE]);
  assert.match(JSON.stringify(await it.ok("list", "--folder", "archived")), /0 conversations/);
  assert.deepEqual((await it.rows("search", "ann")).map((row: any) => [row.id, row.conversation]), [["@herb_ann", WITH_ANN]]);
  // Somebody without a conversation is found too.
  assert.deepEqual((await it.rows("search", "harbor")).map((row: any) => [row.id, row.conversation]), [["@harbor.news", "-"]]);
  assert.equal((await it.ok("count")).unread_conversations, 1);
});

test("a conversation is read to its first message, with reactions and answers", async () => {
  const all = await it.ok("read", "@herb_ann", "--all");
  assert.deepEqual(all.messages.map((row: any) => [row.by, row.text, row.reactions]), [["@herb_ann", "Look at this", "-"], ["@sample_reader", "Mint, please", "👍"], ["@herb_ann", "What shall I plant?", "-"]]);
  assert.deepEqual([all.with, all.conversation], ["@herb_ann", WITH_ANN]);
  assert.equal(threads()[WITH_ANN].unread, true, "reading marks nothing");
  assert.equal((await it.rows(WITH_ANN)).length, 2);
  await it.no("NOT_FOUND", "read", "2700000000000099");
});

test("a message is sent, to a person or into a conversation, answered and taken back", async () => {
  const sent = await it.ok("send", "@herb_ann", "--text", "deneme", "--answers", "mid.$a3");
  assert.match(sent.target, /@herb_ann/);
  // The number holds a sign that a shell would replace: the line can be run as it is printed.
  const undo = /`threads-axi (messages unsend .*)`/.exec(sent.help[0])?.[1] as string;
  assert.deepEqual(execFileSync("sh", ["-c", `printf '%s\\n' ${undo}`], { encoding: "utf8" }).trim().split("\n").slice(2), [WITH_ANN, threads()[WITH_ANN].messages[0].id]);
  assert.deepEqual([threads()[WITH_ANN].messages[0].content.text_body, threads()[WITH_ANN].messages[0].answers], ["deneme", "mid.$a3"]);
  const [row] = await it.rows("read", WITH_ANN);
  assert.match(row.note, /answers mid\.\$a3/);
  assert.deepEqual(changed(await it.ok("unsend", WITH_ANN, row.id)), { message: "gone" });
  assert.equal(threads()[WITH_ANN].messages.length, 3);
  // Nobody wrote with this person before: a new conversation.
  await it.ok("send", "@harbor.news", "--text", "Good morning");
  assert.equal(threads()["2700000000000009"].messages.length, 1);
  const { stumbles } = it.world.stateOf<MessageState>("messages").world;
  stumbles.add("messages-send");
  const made = await it.ok("send", "@harbor.news", "--text", "Good morning");
  assert.deepEqual([made.outcome, changed(made).id], ["applied", threads()["2700000000000009"].messages[0].id]);
  await it.no("VALIDATION_ERROR", "send", "@herb_ann");
  await it.no("NOT_FOUND", "unsend", WITH_ANN, "mid.none");
});

test("react, mute, mark as read, accept, delete", async () => {
  assert.deepEqual(changed(await it.ok("react", WITH_ANN, "mid.$a1", "--with", "🌱")), { "your reaction": "🌱" });
  assert.match((await it.ok("react", WITH_ANN, "mid.$a1", "--with", "🌱")).result, /no-op/);
  for (const word of ["abc", "1", "🌱🌱"]) assert.match((await it.no("VALIDATION_ERROR", "react", WITH_ANN, "mid.$a1", "--with", word)).error, /is no emoji/);
  assert.deepEqual(changed(await it.ok("unreact", WITH_ANN, "mid.$a1")), { "your reaction": "none" });
  assert.deepEqual(changed(await it.ok("mute", WITH_ANN)), { muted: "yes" });
  // The second conversation of the folder stands on its second page.
  assert.deepEqual(changed(await it.ok("unmute", WITH_BO)), { muted: "no" });
  assert.deepEqual(changed(await it.ok("mark-read", WITH_ANN)), { unread: "no" });
  assert.match((await it.ok("mark-read", WITH_ANN)).result, /no-op/);
  assert.deepEqual(changed(await it.ok("accept", FROM_DEE)), { folder: "inbox" });
  assert.deepEqual(changed(await it.ok("delete", WITH_BO)), { conversation: "gone" });
  assert.ok(!Object.values(threads()).some((one) => one.with === BO));
});
