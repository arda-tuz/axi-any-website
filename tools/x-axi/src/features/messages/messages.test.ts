import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { openWorld, type TestWorld } from "../../../test/e2e/harness.ts";
import { afterOf } from "../../../test/e2e/timeline.ts";
import type { MessagesState } from "./fake.ts";

const ME = "1000000000000000001";
let world: TestWorld;
let state: MessagesState;

before(async () => {
  world = await openWorld();
  state = world.stateOf<MessagesState>("messages");
  await world.signIn();
});

after(async () => {
  assert.deepEqual(world.fake.unmatched.map((r) => `${r.method} ${r.path}`), []);
  assert.deepEqual(world.fake.problems, []);
  await world.close();
});

const run = async (...args: string[]): Promise<any> => {
  const result = await world.run(["messages", ...args, "--json"]);
  assert.equal(result.code, 0, result.stdout);
  return result.json();
};
const fails = async (code: number, ...args: string[]): Promise<any> => {
  const result = await world.run(["messages", ...args, "--json"]);
  assert.equal(result.code, code, result.stdout);
  return result.json();
};

test("messages lists both stores as one, newest first, with who is unread, muted and encrypted", async () => {
  const answer = await run();
  assert.deepEqual(answer.conversations.map((c: any) => [c.id, c.with, c.unread, c.muted, c.encrypted, c.last_by, c.last]), [
    [`${ME}-20`, "@locked_friend", "yes", "no", "yes", "@locked_friend", "(encrypted)"],
    [`${ME}-21`, "@old_shop", "no", "yes", "partly", "you", "(encrypted)"],
    [`${ME}-22`, "@shy_person", "no", "no", "no", "@shy_person", "Bye"],
    ["g77", "group: @locked_friend, @shy_person", "no", "no", "yes", "@shy_person", "(encrypted)"],
  ]);
  assert.equal(answer.count, "4 conversations, 1 of 4 unread; 3 message requests besides");
  assert.deepEqual((await run("list", "--unread")).conversations.map((c: any) => c.id), [`${ME}-20`]);
});

test("messages requests lists who is not accepted yet, and says how many X does not show", async () => {
  const answer = await run("requests");
  assert.deepEqual(answer.requests.map((c: any) => [c.with, c.last]), [["@new_stranger", "Hello, may I ask something?"]]);
  assert.match(answer.count, /^3 requests, 1 not seen yet/);
  assert.match(answer.not_shown, /^2 of them/);
});

test("messages read prints the unencrypted messages, each once, and marks the encrypted ones", async () => {
  const answer = await run("read", "@old_shop");
  assert.deepEqual(answer.messages.map((m: any) => [m.by, m.text, m.has]), [
    ["you", "Where is it & when?", "photo https://ton.twitter.com/dm/1.jpg"],
    ["@old_shop", "Your parcel is here https://shop.example/a", "-"],
    ["you", "(encrypted)", "-"],
  ]);
  assert.match(answer.older, /`help` says how to go on/);
  assert.deepEqual((await run("read")).messages.map((m: any) => [m.with, m.text]), [["@old_shop", "Where is it & when?"], ["@shy_person", "Bye"], ["@old_shop", "Your parcel is here https://shop.example/a"]]);
  assert.equal((await run("read", `https://x.com/i/chat/${ME}-22`)).messages[0].text, "Bye");
});

test("messages read of an encrypted conversation says who wrote when and hands over to the browser", async () => {
  const answer = await fails(1, "read", `${ME}-20`);
  assert.equal(answer.outcome, "needs-browser");
  assert.equal(answer.page, `https://x.com/i/chat/${ME}-20`);
  assert.deepEqual(answer.messages.map((m: any) => [m.at, m.by, m.text]), [["2026-01-11 09:30", "you", "(encrypted)"], ["2026-01-12 09:30", "@locked_friend", "(encrypted)"]]);
  assert.match(answer.steps[0], /marks them as read/);
  assert.match(answer.steps[2], /only the owner enters it/);
});

test("messages reply sends nothing: it checks text and conversation and prints the steps", async () => {
  const answer = await fails(1, "reply", "@old_shop", "--text", "Thanks!");
  // Chat lives in shadow roots; one press, after the text is in the box; done only when the box is empty and "Sending" gone, and stays gone.
  assert.deepEqual(answer.batch.map((one: any) => one.name), ["navigate", "javascript_tool"]);
  assert.match(answer.batch[1].input.text, /shadowRoot[\s\S]*F\('Thanks!'[\s\S]*C\('Send',[\s\S]*'Thanks!'\)\)\.click\(\)[\s\S]*text still in the box[\s\S]*'still Sending',500\)[\s\S]*return 'done'/);
  assert.equal(answer.batch[1].input.text.split(".click()").length, 2);
  assert.match(answer.help[0], /last answer `done` means that the page shows the result/);
  assert.deepEqual([answer.outcome, answer.to, answer.text, answer.page], ["needs-browser", "@old_shop", "Thanks!", `https://x.com/i/chat/${ME}-21`]);
  const file = join(world.work, "message.txt");
  writeFileSync(file, "Two\nlines\n");
  assert.equal((await fails(1, "reply", `${ME}-21`, "--text-file", file)).text, "Two\nlines");
  assert.match((await fails(1, "reply", "@shy_person", "--text", "Hi")).error, /takes no messages/);
  assert.match((await fails(2, "reply", "@old_shop", "--text", "é".repeat(2049))).error, /4098 bytes; X takes 4096/);
  await fails(2, "reply", "@old_shop", "--text", " ");
  await fails(2, "reply", "@old_shop");
  assert.ok(world.fake.requests.every((r) => r.method === "GET"));
});

test("messages read goes down below the last messages with --limit and --after, without a gap or a repeat, and messages list looks further down", async () => {
  const chat = `${ME}:21`;
  // The old store's message 400 lies below Chat's oldest event 401: it counts only when Chat has been read down to it.
  const first = await run("read", "@old_shop", "--limit", "2");
  assert.deepEqual(first.messages.map((m: any) => m.text), ["Your parcel is here https://shop.example/a", "(encrypted)"]);
  assert.deepEqual(state.asked, []);
  const second = await run("read", "@old_shop", "--limit", "2", "--after", afterOf(first));
  assert.deepEqual(second.messages.map((m: any) => m.text), ["It is on its way", "Where is it & when?"]);
  assert.deepEqual(state.asked, [`${chat} 401`]);
  const third = await run("read", "@old_shop", "--limit", "2", "--after", afterOf(second));
  assert.deepEqual(third.messages.map((m: any) => m.text), ["One moss, please", "We packed it"]);
  const last = await run("read", "@old_shop", "--limit", "9", "--after", afterOf(third));
  assert.match(last.messages, /^0 older messages/);
  assert.equal(last.older, undefined);
  state.asked = [];
  const whole = await run("read", `${ME}-21`, "--limit", "50");
  assert.deepEqual(whole.messages.map((m: any) => [m.at.slice(5, 10), m.by]), [["01-04", "you"], ["01-05", "@old_shop"], ["01-06", "@old_shop"], ["01-07", "you"], ["01-08", "@old_shop"], ["01-09", "you"]]);
  assert.deepEqual(state.asked, [`${chat} 401`, `${chat} 380`, `${chat} 300`]);
  assert.match((await fails(2, "read", "@shy_person", "--after", afterOf(first))).error, /was not printed for this list/);
  assert.match((await fails(2, "read", "--limit", "5")).error, /need a conversation/);
  state.long = true;
  state.asked = [];
  const short = await run();
  assert.equal(short.conversations.length, 4);
  assert.match(short.not_all, /messages list --limit 44/);
  const long = await run("list", "--limit", "44");
  assert.deepEqual([long.conversations.map((c: any) => c.with).slice(3), long.not_all], [["group: @locked_friend, @shy_person", "@far_friend"], undefined]);
  assert.deepEqual(state.asked, ["c2 s1"]);
  // A person further down is found as well.
  assert.equal((await fails(1, "read", "@far_friend")).messages.length, 1);
  state.long = false;
});

test("messages organise, accept and refuse send nothing: they find the conversation, see what is so already, and print the steps", async () => {
  const mute = await fails(1, "organise", "@locked_friend", "mute");
  assert.deepEqual([mute.outcome, mute.with, mute.page], ["needs-browser", "@locked_friend", "https://x.com/i/chat"]);
  assert.ok(mute.steps.some((step: string) => step.includes("'Mute conversation'")));
  assert.ok(mute.steps.some((step: string) => /Do not click it: that opens the conversation and marks it as read/.test(step)));
  assert.equal((await run("organise", "@old_shop", "mute")).outcome, "no-op");
  assert.ok((await fails(1, "organise", "@old_shop", "unmute")).steps.some((step: string) => step.includes("'Unmute conversation'")));
  assert.equal((await run("organise", "@old_shop", "unarchive")).outcome, "no-op");
  assert.ok((await fails(1, "organise", "g77", "pin")).steps.some((step: string) => step.includes("'Pin conversation'")));
  assert.match((await fails(2, "organise", "g77", "hide")).error, /not one of mute, unmute, archive/);
  assert.match((await fails(2, "organise", "@new_stranger", "mute")).error, /message request/);
  const accept = await fails(1, "accept", "@new_stranger");
  assert.deepEqual([accept.outcome, accept.from, accept.page, accept.messages[0].text], ["needs-browser", "@new_stranger", "https://x.com/i/chat/requests", "Hello, may I ask something?"]);
  assert.ok(accept.steps.some((step: string) => step.includes("press 'Accept'")));
  assert.ok((await fails(1, "refuse", "@new_stranger")).steps.some((step: string) => step.includes("press 'Delete'")));
  assert.match((await fails(2, "accept", "@old_shop")).error, /accepted already/);
  assert.ok(world.fake.requests.every((r) => r.method === "GET"));
});

test("messages says when there is nothing, no such conversation, or a form it does not know", async () => {
  assert.equal((await fails(1, "read", "@nobody_here")).code, "NOT_FOUND");
  assert.equal((await fails(1, "read", `${ME}-99`)).code, "NOT_FOUND");
  state.empty = true;
  assert.equal((await run()).conversations, "0 conversations");
  assert.equal((await run("requests")).requests, "0 message requests");
  assert.equal((await run("read")).messages, "0 messages that are not encrypted");
  state.empty = false;
  state.broken = true;
  assert.equal((await fails(1)).code, "X_CHANGED");
  state.broken = false;
});
