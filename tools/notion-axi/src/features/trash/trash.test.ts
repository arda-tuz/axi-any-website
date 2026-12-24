import assert from "node:assert/strict";
import { test } from "node:test";
import { bench, changed } from "../page/bench.ts";
import { bare, GARDEN, KEPT, ME, OLD, OLD_BASE, OLDER, PLAN, SPACE } from "../page/fake.ts";

/* eslint-disable @typescript-eslint/no-explicit-any */
const it = bench("trash");

test("what was deleted: kind, when, by whom, where it stood; two of one name are two rows", async () => {
  const { items, count } = await it.ok("trash");
  assert.deepEqual(items.map((row: any) => [row.id, row.title, row.type, row.deleted, row.by, row.was_in]), [
    [bare(KEPT), "Not yours", "page", "2026-05-20 12:44 UTC", "Ann Herb", "Garden"],
    [bare(OLD_BASE), "Old tasks", "database", "2026-05-20 12:43 UTC", "Ann Herb", "Garden"],
    [bare(OLDER), "Old plan", "page", "2026-05-20 12:42 UTC", "Ann Herb", "top level"],
    [bare(OLD), "Old plan", "page", "2026-05-20 12:41 UTC", "Ann Herb", "Garden"],
  ]);
  assert.match(items[0].note, /may not/);
  assert.match(count, /^4 of 4/);
});

test("the filters of the trash window", async () => {
  assert.deepEqual((await it.ok("trash", "old plan", "--in", GARDEN)).items.map((row: any) => row.id), [bare(OLD)]);
  assert.equal((await it.ok("trash", "--by", "Ann Herb")).items.length, 4);
  const { filters, sort } = it.world.fake.requests.filter((one) => one.fixture === "find").at(-1)?.body as any;
  assert.deepEqual([filters.editedBy, sort], [[ME], { field: "lastEdited", direction: "desc" }]);
  assert.match((await it.ok("trash", "nothing like it")).items, /^0 items in the trash that match/);
  const one = await it.ok("trash", "--limit", "1");
  assert.deepEqual([one.items.length, one.showing], [1, "the first 1: `--limit 4` shows more"]);
  await it.no("VALIDATION_ERROR", "trash", "--by", "Nobody");
});

test("restore one and several, a database too", async () => {
  assert.deepEqual((await it.ok("trash", "restore", OLD_BASE)).changed.map((row: any) => row.after), ["restored"]);
  assert.ok(it.shelf.of(OLD_BASE).alive);
  // Several go in one request; the ones whose parent is gone go to the private pages.
  await it.ok("trash", "restore", OLD, OLDER);
  assert.deepEqual([it.shelf.of(OLD).parent.id, it.shelf.of(OLDER).alive], [GARDEN, true]);
  Object.assign(it.shelf.of(OLD), { alive: false, deleted: 1 });
  Object.assign(it.shelf.of(OLDER), { alive: false, deleted: 1 });
  await it.ok("trash", "restore", OLD, OLDER, "--private");
  assert.deepEqual([it.shelf.of(OLD).parent.id, it.shelf.of(OLDER).alive], [SPACE, true]);
  for (const id of [OLD, OLDER, OLD_BASE]) Object.assign(it.shelf.of(id), { alive: false, deleted: 1 });
  // One that is not in the trash stays where it is, and what Notion said is passed on.
  assert.match((await it.ok("trash", "restore", PLAN)).note, /not deleted/);
});

test("delete for good, then empty the trash: what may not be deleted stays and is named", async () => {
  assert.match(Object.values(changed(await it.ok("trash", "purge", OLD))).join(), /gone for good/);
  assert.ok(!it.shelf.items.has(OLD));
  const dry = await it.ok("trash", "empty", "--dry-run");
  assert.match(dry.target, /'Old tasks'.*'Old plan'|'Old plan'.*'Old tasks'/);
  assert.ok(it.shelf.items.has(OLDER));
  const out = await it.ok("trash", "empty");
  assert.equal(changed(out).gone, "2");
  assert.match(JSON.stringify(out.help), /1 item stayed/);
  assert.deepEqual([it.shelf.items.has(OLDER), it.shelf.items.has(OLD_BASE), it.shelf.items.has(KEPT), it.shelf.items.has(PLAN)], [false, false, true, true]);
  await it.no("VALIDATION_ERROR", "trash", "empty");
});
