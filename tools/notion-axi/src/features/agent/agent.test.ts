import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { after, before, beforeEach, test } from "node:test";
import { openWorld, type TestWorld } from "../../../test/e2e/harness.ts";
import { AGENT, CHAT, SESSION, id, type Ai } from "./fake.ts";

let world: TestWorld;
let site: Ai;

before(async () => {
  world = await openWorld();
  await world.signIn();
  site = world.stateOf<Ai>("agent");
});
beforeEach(() => void (site.sent.length = 0));

after(async () => {
  await world.close();
  assert.deepEqual(world.fake.unmatched.map((one) => `${one.method} ${one.path}`), []);
  assert.deepEqual(world.fake.problems, []);
});

const run = async (code: number, ...args: string[]): Promise<any> => {
  const ran = await world.run(["agent", ...args, "--json"]);
  assert.equal(ran.code, code, ran.stdout);
  return ran.json();
};
const text = (value: unknown): string => JSON.stringify(value);
const PLAN = { status: 400, body: { object: "error", status: 400, code: "validation_error", message: "This endpoint requires a business plan" } };

test("ask Notion AI, in a new chat or an old one", async () => {
  const out = await run(0, "ask", "Ne", "zaman?", "--model", "beta", "--read-only", "--no-web");
  const shown = Object.fromEntries(out.changed.map((one: any) => [one.what, one.after]));
  assert.equal(shown.answer, "15 Mart <kesin>");
  assert.equal(shown.used, "search");
  const { body } = site.sent[0] as any;
  assert.deepEqual([body.createThread, body.transcript[0].value.model, body.transcript[0].value.useWebSearch, body.transcript[0].value.useReadOnlyMode, body.transcript[2].value], [true, "kiwi-pie", false, true, [["Ne zaman?"]]]);
  await run(0, "ask", "Daha kısa", "--chat", CHAT, "--about", id(8));
  const more = (site.sent[1] as any).body;
  assert.deepEqual([more.createThread, more.threadId, more.transcript[1].value.blockId], [false, CHAT, id(8)]);
  assert.match(text(await run(2, "ask", "x", "--model", "alpha 1 m i")), /no model/);
  assert.match(text(await run(2, "ask")), /there is no question/);
});

test("an answer without credit says so", async () => {
  const lines = (step: unknown): string => `${JSON.stringify({ id: "a", type: "config" })}\n${JSON.stringify(step)}\n`;
  for (const [step, words] of [[{ id: "b", type: "premium-feature-unavailable", feature: "ai_usage" }, /free AI allowance of the workspace is used up/], [{ id: "b", type: "premium-feature-unavailable", feature: "premium_credit_usage" }, /no Notion credits left/], [{ id: "b", type: "error", subType: "member-credit-limit" }, /credit limit set for you/], [{ id: "b", type: "error", message: "too busy" }, /did not answer: too busy/]] as const) {
    world.fake.override("ai-ask", { body: lines(step) }, 1);
    assert.match(text(await run(1, "ask", "x")), words);
  }
  // Nothing readable came back: the chat itself has the answer, and only when it answers this question.
  world.fake.override("ai-ask", { body: "\n" }, 1);
  assert.match(text((await run(0, "ask", "Ne zaman taşınıyoruz?", "--chat", CHAT)).changed), /15 Mart \| <kesin>/);
});

test("chats: list, find, read", async () => {
  const all = await run(0, "chats");
  assert.deepEqual(all.chats.map((one: any) => [one.title, one.unread]), [['Plan | <taşıma>, "3"', ""], ["Soru", "yes"]]);
  assert.match(text(await run(0, "chats", "taşınıyoruz")), /ne zaman <taşınıyoruz>/);
  assert.match((await run(0, "chats", "--shared")).chats, /^0 shared chats/);
  const one = await run(0, "chat", `https://app.notion.com/chat?t=${CHAT.replace(/-/g, "")}`);
  assert.deepEqual(one.messages.map((said: any) => said.who), ["you", "ai"]);
  assert.equal(one.messages[0].text, "Ne zaman taşınıyoruz?");
  assert.match(text(one.actions), /--full/);
  assert.equal((await run(0, "chat", CHAT, "--steps", "--last", "2", "--full")).messages[0].text, "Searched");
  assert.match(text(await run(2, "chat", "Plan")), /is not the id or link of a chat/);
});

test("chats: rename, archive, mark, delete, end a link", async () => {
  await run(0, "rename", CHAT, "Yeni <ad>", "--icon", "none");
  assert.deepEqual((site.sent[0] as any).body[0].args, { data: { title: "Yeni <ad>", user_set_title: true } });
  await run(0, "archive", CHAT, id(2));
  assert.equal((site.sent[1] as any).body.length, 2);
  await run(0, "archive", CHAT, "--undo");
  assert.equal((site.sent[2] as any).body[0].args.archived_at, null);
  await run(0, "seen", CHAT);
  await run(0, "seen", CHAT, "--undo");
  await run(0, "seen", "--all");
  await run(0, "unshare", CHAT);
  assert.deepEqual(site.sent.slice(3).map((one) => one.to), ["ai-seen", "ai-unseen", "ai-all-seen", "ai-unshare"]);
  await run(0, "forget", CHAT);
  assert.equal((site.sent[7] as any).body[0].args.alive, false);
  assert.match(text(await run(2, "seen")), /name a chat, or --all/);
});

test("credits, models and templates", async () => {
  assert.match((await run(0, "credits")).can_ask, /^no: the free allowance is used up/);
  const models = await run(0, "models");
  assert.deepEqual([models.models.length, models.need_a_higher_plan], [3, "Gamma 3"]);
  assert.equal((await run(0, "templates")).templates.length, 4);
});

test("agents: list, show, change, delete, make", async () => {
  assert.equal((await run(0, "list", "triage", "--sort", "run")).agents[0].state, "active");
  world.fake.override("rest-agents", PLAN, 1);
  const none = await run(0, "list", "other");
  assert.match(none.agents, /^0 agents/);
  assert.match(none.plan, /Business/);
  const one = await run(0, "show", "Triage | <bot>", "--since", "2026-12-01");
  assert.deepEqual([one.runs, one.credits_used, one.credit_limit], [12, 34, "100"]);
  assert.match(text(await run(1, "show", "Nobody")), /no agent 'Nobody'/);
  await run(0, "set", AGENT, "--off", "--limit", "100");
  assert.deepEqual(site.sent.map((sent) => sent.body), [{ status: "disabled" }, { credit_limit: 100 }]);
  const many = await run(0, "set", AGENT, id(7), "--on", "--limit", "none");
  assert.equal(many.changed[0].after, "task-7");
  assert.equal((site.sent[2] as any).body.operations.length, 4);
  assert.equal((await run(0, "task", "task-7")).state, "running");
  await run(0, "delete", AGENT);
  await run(0, "create", "morning-brief");
  await run(0, "create", "--copy", AGENT);
  assert.deepEqual(site.sent.slice(3).map((sent) => sent.to), ["rest-agent-delete", "ai-from-template", "ai-duplicate"]);
  assert.match(text(await run(2, "set", AGENT)), /say what to change/);
});

test("sessions: send, answer, read, stop", async () => {
  const path = join(world.work, "Rapor.pdf");
  writeFileSync(path, "%PDF");
  const out = await run(0, "run", AGENT, "İşleri", "ayır", "--attach", path, "--meta", "from=cli", "--context", "short");
  assert.match(text(out.changed), /3 iş \| <bitti>/);
  const body = (site.sent[0] as any).body;
  assert.deepEqual([body.message, body.metadata, body.prompt_context, body.attachments[0].name], ["İşleri ayır", { from: "cli" }, "short", "Rapor.pdf"]);
  await run(0, "reply", SESSION, "--approve", "a1", "--reject", "a2", "--wait", "0");
  assert.deepEqual((site.sent[1] as any).body.actions, [{ action_id: "a1", option_id: "approve" }, { action_id: "a2", option_id: "reject" }]);
  assert.equal((await run(0, "sessions", "--state", "completed", "--agent", AGENT, "--since", "2026-12-01")).sessions.length, 1);
  assert.equal((await run(0, "session", SESSION)).messages.length, 2);
  await run(0, "stop", SESSION);
  world.fake.override("rest-sessions", PLAN, 1);
  assert.match(text(await run(1, "sessions", "x")), /requires a business plan/);
  assert.match(text(await run(2, "reply", SESSION)), /give a message, or --approve/);
});
