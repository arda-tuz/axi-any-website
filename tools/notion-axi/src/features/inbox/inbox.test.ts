import assert from "node:assert/strict";
import { test } from "node:test";
import { bare, bench, idOf } from "../search/fake.ts";
import type { InboxWorld } from "./fake.ts";

const it = bench<InboxWorld>("inbox");
const id = (n: number): string => bare(idOf(n));
const note = (n: number) => it.state.notes.find((one) => one.id === idOf(n));
const rows = async (...args: string[]) => (await it.ok(...args)).notifications as Array<Record<string, string>>;

test("the inbox: unread ones on top, who and where in words, the text, and one the page has no words for", async () => {
  const before = structuredClone(it.state.notes);
  const list = await rows();
  assert.equal(list.length, 20);
  assert.deepEqual(list.slice(0, 3).map((row) => [row.state, row.id]), [["unread", id(10)], ["unread", id(14)], ["", id(13)]]);
  assert.equal(list[0]?.what, "Ann Herb commented in 'Garden'");
  assert.equal(list[0]?.page, id(1));
  assert.ok((list[0]?.text?.length ?? 0) <= 160);
  assert.equal(list[2]?.what, "access requested");
  assert.deepEqual((await rows("--unread")).map((row) => row.id), [id(10), id(14)]);
  assert.deepEqual((await rows("--archived")).map((row) => row.id), [id(15)]);
  assert.deepEqual((await rows("--comments", "--unread")).map((row) => row.id), [id(10)]);
  assert.deepEqual((await rows("--type", "import-completed", "--fields", "text")), [{ text: "garden.csv was imported", id: id(14) }]);
  assert.match((await it.ok("--mentions")).notifications as string, /^0 notifications/);
  const view = await it.ok("view", idOf(10));
  assert.match(view.text, /long long.*table\?$/);
  assert.deepEqual(view.more.map((one: { who: string; text: string }) => [one.who, one.text]), [["Ann Herb", "Is the mint ready?"], ["Ann Herb", "It needs water"]]);
  await it.no("NOT_FOUND", "view", idOf(999));
  // Reading leaves every one as it was.
  assert.deepEqual(it.state.notes, before);
  assert.equal(it.world.fake.sent("transact").length, 0);
});

test("the rows below the first ones", async () => {
  const first = await it.ok("--limit", "10");
  const after = /--after (\S+)`/.exec(JSON.stringify(first.help))?.[1] as string;
  const rest = await rows("--limit", "50", "--after", after);
  assert.equal(new Set([...first.notifications, ...rest].map((row) => row.id)).size, 28);
});

test("read, unread, archive and back, with what a group holds", async () => {
  const read = await it.ok("read", idOf(10));
  assert.equal(read.outcome, "applied");
  assert.deepEqual([note(10)?.read, note(11)?.read], [true, true]);
  assert.equal((await it.ok("read", idOf(10))).outcome, "no-op");
  await it.ok("unread", idOf(10));
  assert.deepEqual([note(10)?.read, note(10)?.visited], [false, false]);
  await it.ok("archive", idOf(14), idOf(13));
  assert.ok(note(14)?.archived_at && note(13)?.archived_at && note(14)?.read);
  await it.ok("unarchive", idOf(14));
  assert.equal(note(14)?.archived_at, null);
  await it.no("NOT_FOUND", "read", idOf(999));
  await it.no("VALIDATION_ERROR", "read");
});

test("all at once: the unread ones of the inbox, those of followed pages apart", async () => {
  assert.match(await it.text("read", "--all", "--dry-run"), /nothing was sent/);
  assert.equal(note(10)?.read, false);
  await it.ok("read", "--all");
  assert.ok(it.state.notes.filter((one) => one.channel === "mentions").every((one) => one.read));
  assert.equal(note(16)?.read, false);
  await it.ok("read", "--all", "--following");
  assert.equal(note(16)?.read, true);
  assert.equal((await it.ok("read", "--all")).outcome, "no-op");
  await it.ok("archive", "--all");
  assert.match((await it.ok()).notifications as string, /^0 notifications/);
});

test("the home view has the number of unread ones and the newest", async () => {
  Object.assign(note(14) as object, { read: false, archived_at: null });
  const home = (await it.world.run(["--json"])).json() as { unread_notifications: number; newest_unread: string };
  assert.deepEqual([home.unread_notifications, home.newest_unread], [1, "garden.csv was imported"]);
});
