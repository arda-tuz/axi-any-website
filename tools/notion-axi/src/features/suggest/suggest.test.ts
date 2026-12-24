import assert from "node:assert/strict";
import { test } from "node:test";
import { bench } from "../block/fake.ts";

const it = bench("suggest");
const short = (id: unknown): string => String(id).replace(/-/g, "");
const open = async (): Promise<any[]> => {
  const { suggestions } = await it.ok("list", it.desk.page);
  return typeof suggestions === "string" ? [] : suggestions;
};

test("the suggested edits of a page: the text before and after, who and why", async () => {
  const [one] = await open();
  assert.deepEqual([one.who, one.was, one.becomes, one.comments], ["Sample Reader", "deneme quote", "deneme **citation**", "Sample Reader: deneme shorter"]);
  const shown = await it.ok("show", one.id);
  assert.deepEqual([shown.state, shown.changes[0].was, shown.changes[0].becomes, shown.comments], ["open", "deneme quote", "deneme **citation**", ["deneme shorter"]]);
  assert.match((await it.ok("list", short(it.desk.block("deneme heading").id))).suggestions, /^0 suggestions/);
  await it.no("NOT_FOUND", "show", "0e0e0000-0000-4000-8000-000000000000");
  await it.no("VALIDATION_ERROR", "show", "words");
});

test("accept one: the new words stand there, the old ones are gone, and it leaves the page", async () => {
  const [one] = await open();
  await it.both("accept", one.id);
  assert.equal(it.desk.block("deneme citation").type, "quote");
  assert.deepEqual(await open(), []);
  assert.equal((await it.ok("accept", one.id)).outcome, "no-op");
  assert.equal((await it.ok("show", one.id)).state, "accepted");
});

test("suggest other words, words beside them, and taking words out; reject leaves the text as it was", async () => {
  const made = await it.both("add", it.desk.page, "--old", "the bank", "--new", "the **post**", "--comment", "deneme why");
  assert.deepEqual([made.was, made.becomes], ["deneme call the bank", "deneme call the **post**"]);
  const beside = await it.both("add", it.desk.page, "--old", "buy milk", "--insert", "after", "--new", " today");
  assert.equal(beside.becomes, "deneme buy milk today");
  const less = await it.both("add", it.desk.page, "--old", "buy bread");
  assert.equal(less.becomes, "deneme ");
  assert.equal((await open()).length, 3);
  await it.both("reject", String(made.suggestion), String(beside.suggestion));
  assert.deepEqual(it.desk.block("deneme call the bank").properties.title.flatMap((piece: unknown[]) => piece.slice(1)), []);
  const accepted = await it.both("accept", String(less.suggestion));
  assert.ok(Object.values(accepted).includes("deneme "), JSON.stringify(accepted));
  assert.equal(it.desk.block("deneme ").type, "to_do");
  assert.equal((await it.ok("show", String(made.suggestion))).state, "rejected");
});

test("two suggestions in one text do not touch each other, and marks of the text stay", async () => {
  const one = await it.changed("add", it.desk.page, "--old", ", a < b & c", "--new", ", a > b");
  const two = await it.changed("add", it.desk.page, "--old", "long tail", "--new", "short tail");
  assert.match(String(two.was), /\[-, `a < b & c`-\]\{\+, a > b\+\}.*long tail/);
  await it.changed("accept", String(two.suggestion));
  await it.changed("reject", String(one.suggestion));
  const text = it.desk.all("block").find((block) => JSON.stringify(block.properties ?? {}).includes("short tail"))?.properties.title;
  assert.deepEqual(text.find((piece: unknown[]) => String(piece[0]).endsWith("a < b & c")), ["a < b & c", [["c"]]]);
  assert.doesNotMatch(JSON.stringify(text), /\[\["s[ir]"/);
});

test("a block that is suggested as a whole comes or goes with the decision", async () => {
  const discussion = "0e0e1111-0000-4000-8000-000000000001";
  const block = it.desk.block("deneme twice");
  it.desk.put("comment", { id: "0e0e1111-0000-4000-8000-000000000002", parent_id: discussion, parent_table: "discussion", text: [[""]], alive: true, created_by_id: it.desk.user, created_time: 1767298900000 });
  it.desk.put("discussion", { id: discussion, type: "suggestion", parent_id: block.id, parent_table: "block", resolved: false, comments: ["0e0e1111-0000-4000-8000-000000000002"], context: { rejected: false, modifiedBlockIds: [block.id] } });
  block.format = { ...block.format, suggestions: [{ id: "0e0e1111-0000-4000-8000-000000000003", discussionId: discussion, type: "remove" }] };
  assert.equal((await open()).find((one) => one.id === short(discussion)).becomes, "(the block goes)");
  await it.both("accept", discussion);
  assert.equal(it.desk.get("block", block.id)?.alive, false);
});

test("words that are not there, or there twice, are named", async () => {
  assert.match(await it.no("NOT_FOUND", "add", it.desk.page, "--old", "nowhere at all", "--new", "x"), /nowhere at all/);
  assert.match(await it.no("VALIDATION_ERROR", "add", it.desk.page, "--old", "deneme", "--new", "x"), /more than once/);
  assert.equal((await it.both("add", it.desk.page, "--property", "title", "--old", "fixture", "--new", "page")).becomes, "deneme page");
});
