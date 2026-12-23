import assert from "node:assert/strict";
import { test } from "node:test";
import { bench, changed } from "../../../test/e2e/bench.ts";

const it = bench("review");
const intro = "chapters/intro.tex";

test("comments stand with their words and lines, open and resolved ones apart, one with the text around it", async () => {
  const { comments } = await it.ok("list", "Sample thesis");
  assert.deepEqual({ ...comments[0], id: "", at: "" }, { id: "", place: `${intro}:2`, on: "we begin", by: "Ada Example <ada@example.org>", said: "Is this the right place?", answers: 1, at: "" });
  assert.equal(comments.length, 1);
  assert.equal((await it.ok("list", "Sample thesis", "--resolved")).comments[0].place, "main.tex:7");
  assert.equal((await it.ok("list", "Sample thesis", "--every")).comments.length, 2);
  const one = await it.ok("view", "Sample thesis", comments[0].id);
  assert.deepEqual(one.messages.map((each: { said: string }) => each.said), ["Is this the right place?", "I think so"]);
  assert.ok(one.lines_around.some((each: { text: string }) => each.text.includes("ğüş")));
});

test("a comment is put on words, answered, changed, resolved, opened again and deleted", async () => {
  const doc = it.site.at(it.thesis, intro);
  const { comment, place } = changed(await it.ok("add", "Sample thesis", intro, "--on", "ğüş – ∑", "--text", "deneme"));
  assert.equal(place, `${intro}:2`);
  const mark = doc.comments.find((one) => one.op.t === comment);
  assert.equal((doc.text as string).slice(mark.op.p, mark.op.p + mark.op.c.length), "ğüş – ∑");
  await it.ok("reply", "Sample thesis", comment, "--text", "an answer");
  await it.ok("edit", "Sample thesis", comment, "--text", "a better answer");
  const messages = it.thesis.threads[comment]?.messages ?? [];
  assert.deepEqual(messages.map((one) => one.content), ["deneme", "a better answer"]);
  await it.ok("unsay", "Sample thesis", comment, messages[1].id);
  assert.deepEqual(changed(await it.ok("resolve", "Sample thesis", comment)), { state: "resolved" });
  assert.equal((await it.ok("resolve", "Sample thesis", comment)).outcome, "no-op");
  await it.ok("reopen", "Sample thesis", comment);
  await it.ok("delete", "Sample thesis", comment);
  assert.equal(it.thesis.threads[comment], undefined);
  await it.no("VALIDATION_ERROR", "add", "Sample thesis", intro, "--on", "we", "--text", "which?");
  await it.no("NOT_FOUND", "add", "Sample thesis", intro, "--on", "not in it", "--text", "x");
});

test("tracked changes are accepted into the text or rejected out of it", async () => {
  const report = it.site.named("Group report");
  const doc = it.site.at(report, "main.tex");
  const { changes } = await it.ok("changes", "Group report");
  assert.deepEqual(changes.map((one: { kind: string; place: string }) => [one.kind, one.place]), [["insert", "main.tex:3"], ["delete", "main.tex:3"]]);
  const before = doc.text as string;
  await it.ok("reject", "Group report", changes[1].id);
  assert.match(doc.text as string, /Together, 2 are much more than 1/);
  await it.ok("accept", "Group report", changes[0].id);
  assert.equal(doc.changes.length, 0);
  assert.ok(before.includes("Together, "));
  assert.match(JSON.stringify(await it.no("NOT_FOUND", "accept", "Group report", "all")), /no tracked changes/);
});

test("tracking is switched where the plan of the owner has it, and refused where not", async () => {
  await it.ok("track", "Group report", "on");
  assert.equal(it.site.named("Group report").tracking, true);
  await it.no("FORBIDDEN", "track", "Sample thesis", "on");
});
