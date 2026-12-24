import assert from "node:assert/strict";
import { test } from "node:test";
import { bench, changed } from "../page/bench.ts";
import { bare, EMPTY, idOf, PLAN, TASKS } from "../page/fake.ts";
import { T1, T2, T3, type Past } from "./fake.ts";

/* eslint-disable @typescript-eslint/no-explicit-any */
const it = bench("history");
const past = (): Past => it.shelf as Past;
const iso = (ms: number): string => new Date(ms).toISOString();

test("what changed, before and after, and through what", async () => {
  const day = await it.ok("history", PLAN);
  assert.equal(day.count, "2 changes");
  const [first, second] = day.changes;
  assert.deepEqual([first.time, first.what, first.by, first.before], ["2026-05-20T12:30:05.123Z", "block updated", "Ann Herb, Ann Herb through MCP", "Mint needs 2 litres"]);
  assert.match(first.after, /^Mint needs < 3 litres & light .*\(\d+ chars\)$/);
  assert.deepEqual([second.title, second.by, second.before, second.after], ["Plan", "Robot", 'title: Pla; Tags: ["a"]', "title: Plan"]);
  const all = await it.ok("history", PLAN, "--since", "2026-05-01", "--until", "2026-05-20 13:00", "--full");
  assert.deepEqual([all.count, all.from, all.to], ["3 changes", "2026-05-01 00:00 UTC", "2026-05-20 13:00 UTC"]);
  assert.ok(!all.changes[0].after.includes("chars)"));
  assert.equal((await it.ok("history", PLAN, "--source", "mcp", "--by", "me")).changes.length, 1);
  assert.match((await it.ok("history", EMPTY)).changes, /^0 changes/);
  await it.no("VALIDATION_ERROR", "history", PLAN, "--since", "yesterday");
});

test("the versions with their names, and those below", async () => {
  const first = await it.ok("history", "times", PLAN);
  assert.deepEqual(first.versions, [{ time: iso(T3), by: "Ann Herb", blocks: 2 }, { time: iso(T2), by: "Robot", blocks: 1 }]);
  assert.match(JSON.stringify(first), /--after t2/);
  assert.deepEqual((await it.ok("history", "times", PLAN, "--after", "t2")).versions, [{ time: iso(T1), by: "Ann Herb", blocks: 1, name: "Sent to print" }]);
  assert.match((await it.ok("history", "times", PLAN, "--limit", "1")).showing, /the newest 1: `--limit 2` shows 1 more, and there are older ones/);
  assert.deepEqual((await it.ok("history", "times", PLAN, "--named")).versions, [{ time: iso(T1), name: "Sent to print" }]);
  assert.match((await it.ok("history", "times", EMPTY)).versions, /^0 versions/);
});

test("a page and a database as they were", async () => {
  const then = await it.ok("history", "show", PLAN, "--at", "2026-05-20 12:25");
  assert.deepEqual([then.view, then.content, then.properties], ["page 'Plan', as it was at 2026-05-20T12:25:00Z", "# Then\n\nMint needs 2 litres\n\n# More\n\nEnd", { Status: "Open" }]);
  assert.equal((await it.ok("history", "show", PLAN, "--at", "2026-05-20T15:25:00+03:00", "--section", "More")).content, "# More\n\nEnd");
  // A second given is that whole second: the change in it belongs to it.
  assert.equal((await it.ok("history", "show", PLAN, "--at", "2026-05-20T12:30:05Z")).content, "Mint needs < 3 litres");
  assert.equal((await it.ok("history", "show", PLAN, "--at", "2026-05-01")).content, "(the page was empty)");
  const base = await it.ok("history", "show", TASKS, "--at", "2026-05-20");
  assert.deepEqual(base.rows, [{ id: bare(idOf(51)), Name: "Row 51", Tags: "x, y", Ok: "yes", Due: "2026-05-01" }]);
  assert.deepEqual([base.sources[0].properties.Tags, base.total_rows], ["multi_select: x, y", 2]);
  assert.match(base.more, /--after r2/);
  assert.equal((await it.ok("history", "show", TASKS, "--at", "2026-05-20", "--after", "r2")).rows[0].Ok, "no");
  await it.no("VALIDATION_ERROR", "history", "show", PLAN);
});

test("put a page and a database back, and wait until it is done", async () => {
  const page = await it.ok("history", "restore", PLAN, "--at", "2026-05-20 12:25", "--databases");
  assert.equal(changed(page).restore, "complete");
  assert.match(page.help[0], /Undo: .*history restore/);
  const sent = it.sent("history-restore");
  assert.deepEqual([sent.block.id, sent.restoreToTimestampMs, sent.restoreOptions.restoreInlineCollections], [PLAN, Date.UTC(2026, 4, 20, 12, 25), true]);
  await it.ok("history", "restore", TASKS, "--at", "2026-05-20 12:25", "--parts", "values,titles");
  assert.deepEqual(it.sent("history-restore").restoreOptions.collection, { restoreSchema: false, restoreRowPropertyValues: true, restoreRowTitles: true });
  assert.deepEqual((await it.ok("history", "restore", PLAN, "--at", "2026-05-20 12:25", "--diff")).changed, [{ what: "restore", before: "not asked for", after: "complete" }]);
  // One that Notion could not finish is not called done.
  const bad = await it.ok("history", "restore", EMPTY, "--at", "2026-05-20 12:25");
  assert.equal(bad.outcome, "unknown");
  const count = it.shelf.writes.length;
  assert.match((await it.ok("history", "restore", PLAN, "--at", "3d", "--dry-run")).target, /page 'Plan'/);
  assert.equal(it.shelf.writes.length, count);
  await it.no("VALIDATION_ERROR", "history", "restore", PLAN, "--at", "3d", "--parts", "values");
  assert.match((await it.no("VALIDATION_ERROR", "history", "restore", PLAN, "--at", "2020-01-01")).error, /there is no version of 2020-01-01/);
});

test("a version gets a name, another one, and loses it", async () => {
  // The name hangs on the last change up to that time.
  await it.ok("history", "name", PLAN, "For <Ann>", "--at", "2026-05-20 12:25");
  assert.equal(past().names.get(T2), "For <Ann>");
  assert.equal(changed(await it.ok("history", "name", PLAN, "For Bo", "--at", "2026-05-20 12:25")).name, "For Bo");
  assert.equal((await it.ok("history", "name", PLAN, "For Bo", "--at", "2026-05-20 12:25")).outcome, "no-op");
  await it.ok("history", "name", PLAN, "--off");
  assert.deepEqual([...past().names.keys()], [T1]);
  await it.no("NOT_FOUND", "history", "name", EMPTY, "x");
  await it.no("VALIDATION_ERROR", "history", "name", PLAN);
});

test("the copies Notion keeps, over two answers", async () => {
  const all = await it.ok("history", "snapshots", PLAN);
  assert.deepEqual(all.snapshots.map((row: any) => [row.time, row.by ?? ""]), [[iso(T3), ""], [iso(T2), "Ann Herb"], [iso(T1), ""]]);
  assert.deepEqual((await it.ok("history", "snapshots", PLAN, "--before", "2026-05-20")).snapshots.map((row: any) => row.time), [iso(T1)]);
  assert.match(JSON.stringify(await it.ok("history", "snapshots", PLAN, "--limit", "1")), /--before 2026-05-20T12:30:05.123Z/);
  assert.match((await it.ok("history", "snapshots", EMPTY)).snapshots, /^0 snapshots/);
});

test("the activity of a page", async () => {
  const log = await it.ok("history", "activity", PLAN);
  assert.deepEqual(log.activity, [
    { id: bare(idOf(91)), what: "block-edited", from: "2026-05-20 12:20 UTC", to: "2026-05-20 12:21 UTC", by: "Ann Herb, Robot", edits: "2 block-created, 1 block-changed" },
    { id: bare(idOf(92)), what: "page-locked", from: "2026-05-19 09:00 UTC", to: "2026-05-19 09:01 UTC", by: "Ann Herb", edits: "1 page-locked" },
  ]);
  const one = await it.ok("history", "activity", PLAN, "--limit", "1");
  assert.match(JSON.stringify(one), new RegExp(`--after ${idOf(91)}`));
  assert.equal((await it.ok("history", "activity", PLAN, "--after", idOf(91))).activity[0].what, "page-locked");
  assert.match((await it.ok("history", "activity", EMPTY)).activity, /^0 entries/);
});
