import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { openTool, type Tool } from "../../../test/e2e/harness.ts";

let it: Tool;
before(async () => void (it = await openTool()));
after(() => it.close());

const LIST = "https://medium.com/@me/list/agents-0a1b2c3d4e5f";

test("the library opens its five tabs", async () => {
  for (const [command, path] of [["lists", "lists"], ["saved", "lists/saved"], ["highlights", "list/highlights"], ["history", "lists/reading-history"], ["responses", "stories/responses"]] as const) assert.equal((await it.hands("library", command)).page, `https://medium.com/me/${path}`);
  assert.equal((await it.hands("library", "list", "reading-list")).page, "https://medium.com/me/list/queue");
  assert.equal((await it.hands("library", "list", `${LIST}?source=x`)).page, LIST);
  assert.match(await it.no("library", "list", "Agents"), /not the link of a list[\s\S]*library lists/);
});

test("a list is made, changed and deleted", async () => {
  const made = await it.hands("library", "new-list", "--name", "Agents", "--about", "What I read", "--private");
  assert.match(made.answer.target, /private list 'Agents'/);
  assert.match(made.calls, /Agents[\s\S]*What I read[\s\S]*private[\s\S]*Create/);
  // Medium loads the page of the new list anew: its address is asked for in a call after a pause, not by the script that dies with the old page.
  assert.deepEqual(made.answer.batch.slice(-2).map((call: any) => call.input.action), ["wait", "javascript_exec"]);
  assert.match(made.answer.batch.at(-1).input.text, /\/list\/[\s\S]*made: /);
  assert.match(await it.no("library", "new-list", "--name", "x".repeat(61)), /61 characters/);
  const edit = await it.hands("library", "edit-list", LIST, "--name", "AI agents", "--public");
  assert.deepEqual([edit.answer.name, edit.answer.seen_by], ["AI agents", "everybody"]);
  assert.match(await it.no("library", "edit-list", LIST), /nothing to change/);
  assert.match((await it.world.run(["library", "edit-list", "--help"])).stdout, /usage: "?medium-axi library edit-list <list> \[flags\]/);
  // A list that has a description shows the box at once: the button or the box, whichever is there.
  assert.ok((await it.hands("library", "edit-list", LIST, "--about", "Herbs")).calls.includes("/^(Add a )?description$/i"));
  assert.match(await it.no("library", "edit-list", LIST, "--public", "--private"), /not both/);
  assert.match((await it.hands("library", "delete-list", LIST)).calls, /Delete list/);
  assert.match((await it.hands("library", "save-list", LIST)).calls, /Save list/);
  assert.match((await it.hands("library", "unsave-list", LIST)).calls, /Remove from Your library/);
});

test("a private list is told from a public one by its lock", async () => {
  const { calls, answer } = await it.hands("library", "lists");
  assert.match(calls, /svg\[viewBox=\\'0 0 8 11\\'\][\s\S]*Private/);
  assert.match(answer.rows, /Private, when it is/);
});

test("one story leaves the history, or all of them", async () => {
  const one = await it.hands("library", "forget", "@ann_reed/0a1b2c3d4e5f");
  assert.match(one.calls, /0a1b2c3d4e5f/);
  assert.match((await it.hands("library", "clear-history")).answer.target, /whole reading history/);
});
