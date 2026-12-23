import assert from "node:assert/strict";
import { test } from "node:test";
import { bench, changed } from "../../../test/e2e/bench.ts";

const it = bench("tags");

test("a tag is made, put on projects, taken off, changed and deleted; projects stay", async () => {
  await it.ok("create", "Work", "--colour", "green");
  assert.equal((await it.ok("create", "Work")).outcome, "no-op");
  assert.deepEqual(changed(await it.ok("add", "work", "Sample thesis", "Group report")), { "Sample thesis": "has it", "Group report": "has it" });
  await it.ok("remove", "Work", "Group report");
  assert.deepEqual((await it.ok("list")).tags, [{ name: "Thesis", projects: 1, colour: "green" }, { name: "Work", projects: 1, colour: "green" }]);
  await it.ok("edit", "Work", "--name", "Job", "--colour", "#123456");
  assert.equal(it.site.tags.at(-1).color, "#123456");
  await it.ok("delete", "Job");
  assert.equal(it.site.tags.length, 1);
  assert.ok(it.site.named("Sample thesis"));
  assert.match(JSON.stringify(await it.no("NOT_FOUND", "delete", "Thesi")), /Thesis/);
  await it.no("VALIDATION_ERROR", "create", "X", "--colour", "mud");
});
