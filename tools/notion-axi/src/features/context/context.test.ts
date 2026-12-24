import assert from "node:assert/strict";
import { test } from "node:test";
import { bare, bench, idOf, ME } from "../search/fake.ts";
import type { ContextWorld } from "./fake.ts";

const it = bench<ContextWorld>("context");

test("what Notion knows for a task, small: ids for addresses, texts cut", async () => {
  const answer = await it.ok("Plan the garden", "--hints", "mint", "--snippet", "40");
  assert.deepEqual(it.sent("mcp-context").params.arguments, { intent: "Plan the garden", context: "mint" });
  assert.deepEqual(answer.instructions, [{ source: "user", content: "Write short sentences.", id: bare(idOf(1)) }]);
  assert.equal(answer.skills[0].id, bare(idOf(2)));
  assert.deepEqual([answer.related_pages[0].id, answer.related_pages[0].text.length <= 40], [bare(idOf(4)), true]);
  assert.match(answer.more_skills, /next-1/);
  // The brief is not waited for, but the way to it is there.
  assert.match(JSON.stringify(answer.help), /context --task task-7 --wait/);
  assert.equal(it.world.fake.sent("mcp-task").length, 0);
});

test("the brief from the background, waited for or asked for by its id", async () => {
  assert.match(JSON.stringify((await it.ok("Plan the garden", "--wait")).brief), /river plan is open/);
  it.state.waits = 1;
  assert.match(JSON.stringify(await it.ok("--task", "task-7")), /Still running/);
  assert.match(JSON.stringify(await it.ok("--task", "task-7")), /river plan is open/);
});

test("nothing known, nothing said, and who this is", async () => {
  const none = await it.ok("about nothing", "--wait");
  assert.deepEqual([none.instructions, none.skills, none.related_pages], ["none", "none", "0 related pages"]);
  await it.no("VALIDATION_ERROR");
  const self = await it.ok("--self");
  assert.equal(self.user, `Sample Reader <reader@example.com> ${bare(ME)}`);
  assert.deepEqual(self.tools, { plan_required: "create-comment", available_with_limit: "query_data_sources" });
});
