import assert from "node:assert/strict";
import { test } from "node:test";
import { bare, bench, idOf } from "../search/fake.ts";
import type { ActivityWorld } from "./fake.ts";

const it = bench<ActivityWorld>("activity");
type Row = Record<string, string>;
const rows = async (...args: string[]): Promise<Row[]> => (await it.ok(...args)).activity as Row[];

test("what changed: when, who, what, where, with the text that is there now; neighbours are one row", async () => {
  const list = await rows("--since", "2026-05-18");
  assert.deepEqual(list.map((row) => [row.when, row.who, row.what, row.page, row.text, row.changes]), [
    ["2026-05-20 12:00", "Ann Herb", "block changed", "Mint", "Water it twice | Sun and shade", 2],
    ["2026-05-19 12:00", "Sample Reader", "comment created", "Garden", "Is it ready?", 1],
    ["2026-05-18 12:00", "Sample Reader", "page locked", "Garden", "", 1],
  ]);
  assert.equal(list[0]?.page_id, bare(idOf(2)));
  assert.equal((await rows("--since", "2026-05-18", "--each")).length, 4);
});

test("on one page, by one person, of one kind, in a time", async () => {
  assert.deepEqual((await rows(idOf(2))).map((row) => row.text), ["Water it twice | Sun and shade"]);
  assert.equal(it.sent("activity-log").navigableBlock.id, idOf(2));
  assert.deepEqual((await rows("--by", "me", "--type", "locked,comment", "--since", "2026-05-01")).map((row) => row.what), ["comment created", "page locked"]);
  assert.deepEqual((await rows("--since", "2026-05-18", "--until", "2026-05-18")).map((row) => row.what), ["page locked"]);
  assert.match((await it.ok("--since", "today")).activity as string, /^0 rows/);
  await it.no("VALIDATION_ERROR", "--since", "someday");
});

test("a page of the log that comes short is not the last one", async () => {
  const all = await rows("--all", "--each");
  assert.equal(all.length, 64);
  const first = await it.ok("--each", "--limit", "6");
  const after = /--after (\S+)`/.exec(JSON.stringify(first.help))?.[1] as string;
  assert.equal((await rows("--each", "--limit", "2", "--after", after))[0]?.text, "Line 3");
});

test("the changes of followed pages, which stay unread", async () => {
  assert.deepEqual((await rows("--following", "--each")).map((row) => row.text), ["Water it twice", "Sun and shade"]);
  assert.equal(it.world.fake.sent("transact").length, 0);
});
