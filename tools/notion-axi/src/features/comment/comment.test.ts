import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { bench } from "./../block/fake.ts";

const it = bench("comment");
const short = (id: unknown): string => String(id).replace(/-/g, "");
const threads = async (...words: string[]): Promise<any[]> => {
  const { threads: found } = await it.ok("list", it.desk.page, ...words);
  return typeof found === "string" ? [] : found;
};
const said = async (text: string): Promise<any> => (await threads("--all")).flatMap((one) => one.comments.map((comment: any) => ({ ...comment, thread: one.id, on: one.on }))).find((one) => one.text === text);

test("the open threads of a page: what they stand on, who said what, reactions and files; the resolved ones on request", async () => {
  it.requests();
  const open = await threads();
  assert.deepEqual(open.map((one) => one.on), ['"something can be quoted"', "block: deneme buy milk"]);
  assert.deepEqual(open[0].comments.map((one: any) => [one.who, one.text]), [["Sample Reader", "deneme **which** part?"], ["Sample Reader", "deneme the tail"]]);
  assert.equal(open[0].comments[0].reactions, "👍 1");
  assert.match(open[0].comments[1].files, /^deneme\.csv \(0e0e[0-9a-f]{28}\)$/);
  assert.match(open[0].comments[0].when, /^20\d\d-\d\d-\d\d \d\d:\d\d UTC$/);
  assert.equal(it.requests().filter((one) => /subtree|records|users/.test(one)).length, 1);
  const done = await threads("--resolved");
  assert.deepEqual(done.map((one) => [one.on, one.comments.map((comment: any) => comment.text)]), [["the page", ["deneme page comment <b>", "deneme done"]]]);
  assert.deepEqual((await threads("--all")).map((one) => one.state), ["resolved", "open", "open"]);
  assert.match(await it.text("list", it.desk.page), /1 suggested edit besides.*suggest/);
  assert.match((await it.ok("list", short(it.desk.block("deneme heading").id))).threads, /^0 open threads/);
  await it.no("NOT_FOUND", "list", "0e0e0000-0000-4000-8000-000000000000");
});

test("comment on a page, a block and some words, and reply, in one request each", async () => {
  it.requests();
  const made = await it.changed("add", it.desk.page, "--text", "deneme **hello** <page>");
  assert.equal(made.text, "deneme hello <page>");
  assert.deepEqual(it.requests().filter((one) => /comment/.test(one)), ["rest-comment-create"]);
  assert.equal((await said("deneme **hello** <page>")).on, "the page");
  await it.both("add", short(it.desk.block("deneme quote")?.id ?? it.desk.block("deneme callout").id), "--text", "deneme on a block");
  await it.both("add", it.desk.page, "--on", "deneme paragraph", "--text", "deneme on words");
  assert.equal((await said("deneme on words")).on, '"deneme paragraph"');
  const thread = (await said("deneme on words")).thread;
  await it.both("add", "--reply", thread, "--text", "deneme answer");
  assert.equal((await said("deneme answer")).thread, thread);
  await it.no("VALIDATION_ERROR", "add", it.desk.page);
  await it.no("VALIDATION_ERROR", "add", "--text", "deneme nowhere");
  assert.match(await it.no("NOT_FOUND", "add", it.desk.page, "--on", "words that are not there", "--text", "x"), /Could not find/);
  await it.no("NOT_FOUND", "add", "--reply", "0e0e0000-0000-4000-8000-000000000000", "--text", "x");
});

test("a comment with a file", async () => {
  const path = join(tmpdir(), `deneme-${process.pid}.txt`);
  writeFileSync(path, "deneme bytes");
  const made = await it.both("add", it.desk.page, "--text", "deneme with a file", "--attach", path);
  assert.match(String(made.files), /12 B/);
  assert.match((await said("deneme with a file")).files, /deneme-\d+\.txt/);
  await it.no("IO_ERROR", "add", it.desk.page, "--text", "x", "--attach", "/no/such/file");
});

test("edit, react to and delete a comment", async () => {
  const { id } = await said("deneme two litres");
  assert.deepEqual(await it.both("edit", id, "--text", "deneme *three* litres"), { text: "deneme three litres" });
  assert.deepEqual(await it.both("react", id, "🎉"), { "your reactions": "🎉", "🎉": "1" });
  assert.equal((await it.ok("react", id, "🎉")).outcome, "no-op");
  assert.equal((await said("deneme *three* litres")).reactions, "🎉 1");
  assert.deepEqual(await it.both("react", id, "🎉", "--remove"), { "your reactions": "none", "🎉": "0" });
  await it.both("react", id, "🎉");
  assert.deepEqual(await it.both("delete", id), { [id]: "deleted" });
  assert.equal(await said("deneme *three* litres"), undefined);
  // Gone already is what was asked for; an id that never was is not.
  assert.match((await it.ok("delete", id)).note, /reads as asked for/);
  await it.no("NOT_FOUND", "delete", "0e0e0000-0000-4000-8000-000000000000");
  await it.no("NOT_FOUND", "edit", id, "--text", "x");
});

test("resolve threads and open them again", async () => {
  const [first] = await threads();
  assert.deepEqual(await it.both("resolve", first.id), { [first.id]: "resolved" });
  assert.ok(!(await threads()).some((one) => one.id === first.id));
  assert.equal((await it.ok("resolve", first.id)).outcome, "no-op");
  assert.deepEqual(await it.both("reopen", first.id), { [first.id]: "open" });
  assert.ok((await threads()).some((one) => one.id === first.id));
  await it.no("NOT_FOUND", "resolve", "0e0e0000-0000-4000-8000-000000000000");
});
