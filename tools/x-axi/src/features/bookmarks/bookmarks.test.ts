import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { openWorld, type TestWorld } from "../../../test/e2e/harness.ts";
import { afterOf } from "../../../test/e2e/timeline.ts";
import { DEEP, idOf, type BookmarksState } from "./fake.ts";

let world: TestWorld;
let state: BookmarksState;

before(async () => {
  world = await openWorld();
  state = world.stateOf<BookmarksState>("bookmarks");
  await world.signIn();
});

after(async () => {
  assert.deepEqual(world.fake.unmatched.map((r) => `${r.method} ${r.path}`), []);
  assert.deepEqual(world.fake.problems, []);
  await world.close();
});

const run = async (...args: string[]): Promise<any> => {
  const result = await world.run(["bookmarks", ...args, "--json"]);
  assert.equal(result.code, 0, result.stdout);
  return result.json();
};
const refused = async (code: number, pattern: RegExp, ...args: string[]): Promise<void> => {
  const result = await world.run(["bookmarks", ...args]);
  assert.equal(result.code, code, result.stdout);
  assert.match(result.stdout, pattern);
};
const ids = (answer: any): string[] => answer.bookmarks.map((row: any) => row.id);
const span = (from: number, to: number): string[] => Array.from({ length: Math.abs(from - to) + 1 }, (_, i) => idOf(from > to ? from - i : from + i));
const lastWrites = (n: number): string[] => state.writes.slice(-n);

test("bookmarks reads the newest N in the order of saving, with the time of saving, and goes on with --after", async () => {
  const first = await run("--limit", "5");
  assert.deepEqual(ids(first), span(130, 126));
  assert.match(first.view, /newest bookmark first \(the order of saving/);
  assert.equal(first.bookmarks[0].saved, "2026-02-01 14:10");
  assert.equal(first.bookmarks[0].at, "2026-01-01 00:02");
  assert.equal(first.bookmarks[2].text, "(X does not show this post: deleted, protected or withheld)");
  assert.equal(state.asked.at(-1)?.count, 5);
  assert.deepEqual(ids(await run("--limit", "3", "--after", afterOf(first))), span(125, 123));
  await refused(2, /was not printed for this list/, "--after", "garbage");
  await refused(2, /was not printed for this list/, "--folder", "Both", "--after", afterOf(first));
  await refused(2, /was not printed for this list/, "search", "robot", "--after", afterOf(first));
  assert.equal(ids(await run()).length, 20);
});

test("bookmarks --full prints every word, also of a post that a quoted post quotes, which X sends cut", async () => {
  const asked = world.fake.sent("posts-whole").length;
  const row = (await run("--folder", "Tools & Parts", "--full", "--limit", "20")).bookmarks.find((b: any) => b.id === idOf(90));
  assert.ok(row.attached.includes(`quotes @deep_writer (Sample Writer) ${idOf(902)}: "${DEEP.replace("https://t.co/deeplink01", "https://garden.example/deep")}"`), row.attached);
  assert.equal(world.fake.sent("posts-whole").length, asked + 1);
  // X refuses that request: then the text says that it is cut, and where all of it is.
  world.fake.override("posts-whole", { status: 429, body: "Rate limit exceeded" }, 1);
  const cut = (await run("--folder", "Tools & Parts", "--full", "--limit", "20")).bookmarks.find((b: any) => b.id === idOf(90));
  assert.match(cut.attached, new RegExp(`\\[X cuts long texts here, this one after \\d+ characters: run \`x-axi post ${idOf(902)}\` for all of it\\]`));
});

test("bookmarks --all reads to the end and says so; --oldest N gives the last ones, the oldest first", async () => {
  const all = await run("--all", "--fields", "saved,text");
  assert.equal(all.count, "130 of 130 bookmarks");
  assert.match(all.showing, /whole list/);
  assert.deepEqual(Object.keys(all.bookmarks[0]), ["id", "saved", "text"]);
  const oldest = await run("--oldest", "--limit", "3");
  assert.deepEqual(ids(oldest), span(1, 3));
  assert.equal(oldest.count, "3 of 130 bookmarks");
  assert.match(oldest.view, /the oldest, the one saved first on top/);
  assert.match(oldest.showing, /127 newer above/);
  await refused(2, /--oldest counts from the end/, "--oldest", "--all");
});

test("bookmarks --folder reads a folder by a loose name, cuts a page exactly, and goes on inside it", async () => {
  const first = await run("--folder", "tools & parts", "--limit", "3");
  assert.deepEqual(ids(first), span(100, 98));
  assert.match(first.showing, /more below/);
  const cursor = afterOf(first);
  assert.deepEqual(ids(await run("--folder", "Tools & Parts", "--limit", "20", "--after", cursor)), span(97, 78));
  assert.deepEqual(ids(await run("--folder", "gardening")), [idOf(3)]);
  assert.deepEqual(ids(await run("--folder", "Tools & Parts", "--oldest", "--limit", "2")), [idOf(76), idOf(77)]);
  assert.match((await run("--folder", "Empty one")).bookmarks, /0 bookmarks in the folder Empty one/);
  await refused(2, /no folder is named 'Cooking'[\s\S]*bookmarks folders/, "--folder", "Cooking");
});

test("a long read that meets X's limit keeps what it has and the way on; --oldest does not guess", async () => {
  state.pagesLeft = 1;
  const part = await run("--folder", "Tools & Parts", "--all");
  assert.equal(part.bookmarks.length, 20);
  assert.match(part.stopped_early, /allows no more/);
  assert.match(part.help[0], /--all --after \w{8}\.pat20`/);
  state.pagesLeft = 1;
  await refused(1, /code: RATE_LIMITED/, "--folder", "Tools & Parts", "--oldest");
  state.pagesLeft = Number.POSITIVE_INFINITY;
});

test("bookmarks --with-folders names the folders of each row", async () => {
  state.saved.unshift(...state.saved.splice(state.saved.indexOf(idOf(4)), 1), ...state.saved.splice(state.saved.indexOf(idOf(3)), 1));
  const answer = await run("--limit", "3", "--with-folders", "--fields", "by");
  assert.deepEqual(answer.bookmarks.map((row: any) => row.folders), ["Both", "🌿 GARDENİNG, Both", "-"]);
  await refused(2, /at most 40 rows/, "--with-folders", "--all");
});

test("bookmarks search finds words, newest post first, and says when nothing matches", async () => {
  const found = await run("search", "robot", "--limit", "2");
  assert.deepEqual(ids(found), [idOf(130), idOf(120)]);
  assert.equal(state.asked.at(-1)?.rawQuery, "robot");
  const none = await run("search", "zeppelin");
  assert.match(none.bookmarks, /0 bookmarks match 'zeppelin'/);
  await refused(2, /what to look for/, "search", " ");
});

test("bookmarks folders lists every folder, past X's 20 per answer, and --post says which hold a post", async () => {
  const extra = Array.from({ length: 20 }, (_, i) => ({ id: String(2000000000000002000n + BigInt(i)), name: `Extra ${i}`, posts: [] }));
  state.folders.push(...extra);
  const all = await run("folders");
  assert.equal(all.count, "24 of 24 folders");
  assert.equal(all.folders[0].name, "Tools & Parts");
  assert.match(all.folders[0].created, /^2025-12-14/);
  const one = await run("folders", "--post", `https://x.com/sample_writer/status/${idOf(3)}`);
  assert.equal(one.in_folders, "🌿 GARDENİNG, Both");
  assert.equal(one.bookmarked, "yes");
  assert.equal(one.folders.length, 24);
  state.folders = state.folders.filter((f) => !f.name.startsWith("Extra"));
  const kept = state.folders;
  state.folders = [];
  assert.match((await run("folders")).folders, /0 folders/);
  state.folders = kept;
  await refused(1, /code: NOT_FOUND/, "folders", "--post", "1000000000000000099");
});

test("bookmarks add bookmarks a post and puts it straight into a folder; doing it again sends nothing", async () => {
  const id = idOf(500);
  const dry = await run("add", id, "--folder", "Empty one", "--dry-run");
  assert.deepEqual(dry.would_send.map((r: any) => [r.step, r.operation]), [["1. bookmark the post", "bookmarks-add"], ["2. put it into Empty one", "bookmarks-put"]]);
  assert.deepEqual(state.writes, []);
  const done = await run("add", id, "--folder", "empty ONE");
  assert.equal(done.outcome, "applied");
  assert.deepEqual(done.changed, [{ what: "bookmarked", before: "no", after: "yes" }, { what: "folders", before: "-", after: "Empty one" }]);
  assert.deepEqual(lastWrites(2), [`add ${id}`, `put ${id} Empty one`]);
  assert.equal((await run("add", id, "--folder", "Empty one", "--diff")).outcome, "no-op");
  assert.match((await run("add", id, "--folder", "Empty one", "--dry-run")).result, /in the folder Empty one already; bookmarked: yes, folders: Empty one \(no-op\)/);
  // Bookmarked already: only the folder is missing.
  await run("add", id, "--folder", "Both");
  assert.deepEqual(state.writes.length, 3);
  assert.equal((await run("add", idOf(501))).outcome, "applied");
  await refused(1, /code: NOT_FOUND/, "add", "1000000000000000099");
  await refused(2, /no folder is named/, "add", idOf(502), "--folder", "Nowhere");
  assert.equal(state.writes.length, 4);
});

test("bookmarks add says what was done when the second step is refused, and when X shows the change late", async () => {
  const id = idOf(510);
  world.fake.override("bookmarks-put", { status: 404, body: "" }, 1);
  const half = await world.run(["bookmarks", "add", id, "--folder", "Empty one"]);
  assert.equal(half.code, 1);
  assert.match(half.stdout, /1 of 2 steps were done[\s\S]*outcome: partial/);
  assert.match(half.stdout, /done\[1\]: bookmark the post[\s\S]*not_done\[1\]: put it into Empty one[\s\S]*bookmarked: "?yes/);
  state.lag = 1;
  const late = await run("add", id, "--folder", "Empty one");
  assert.equal(late.outcome, "applied");
  assert.equal(lastWrites(1)[0], `put ${id} Empty one`);
});

test("bookmarks move puts a post into the new folder before it leaves the old one, and asks which when there are several", async () => {
  const id = idOf(520);
  await run("add", id, "--folder", "Empty one");
  const moved = await run("move", id, "--to", "Tools & Parts");
  assert.deepEqual(moved.changed, [{ what: "folders", before: "Empty one", after: "Tools & Parts" }]);
  assert.deepEqual(lastWrites(2), [`put ${id} Tools & Parts`, `take ${id} Empty one`]);
  assert.equal((await run("move", id, "--to", "Tools & Parts")).outcome, "no-op");
  assert.equal((await run("move", id, "--from", "Empty one", "--to", "Tools & Parts")).outcome, "no-op");
  await run("add", id, "--folder", "Both");
  await refused(2, /several folders \(Tools & Parts, Both\)/, "move", id, "--to", "Empty one");
  assert.deepEqual((await run("move", id, "--from", "both", "--to", "Empty one")).changed[0].after, "Tools & Parts, Empty one");
  await refused(2, /--to <folder>/, "move", id);
});

test("bookmarks remove --folder keeps the bookmark; without it the bookmark goes, out of its folders too", async () => {
  const id = idOf(530);
  await run("add", id, "--folder", "Empty one");
  assert.deepEqual((await run("remove", id, "--folder", "Empty one")).changed, [{ what: "folders", before: "Empty one", after: "-" }]);
  assert.equal(state.saved.includes(id), true);
  await run("add", id, "--folder", "Both");
  const gone = await run("remove", id);
  assert.deepEqual(gone.changed, [{ what: "bookmarked", before: "yes", after: "no" }, { what: "folders", before: "Both", after: "-" }]);
  assert.match(gone.help[0], /add \d+ --folder "Both"/);
  assert.equal((await run("remove", id)).outcome, "no-op");
  // X no longer shows the post: its bookmark can still go, but nothing tells whether it did.
  const unseen = await run("remove", idOf(128));
  assert.equal(unseen.outcome, "unknown");
  assert.match(unseen.target, /does not show this post/);
});

test("bookmarks create-folder, rename-folder and delete-folder change the folder list and read it back", async () => {
  const made = await run("create-folder", "deneme");
  assert.equal(made.outcome, "applied");
  assert.equal(made.changed[0].after, "deneme");
  assert.equal((await run("create-folder", "deneme")).outcome, "no-op");
  assert.deepEqual((await run("rename-folder", "Deneme", "deneme 2")).changed, [{ what: "name", before: "deneme", after: "deneme 2" }]);
  assert.equal((await run("rename-folder", "deneme 2", "deneme 2")).outcome, "no-op");
  // Two folders of one name could not be told apart, and a folder that is deleted does not come back.
  await refused(2, /another folder is named Both already/, "rename-folder", "deneme 2", "Both");
  await refused(2, /no folder is named exactly 'DENEME 2'; there is deneme 2/, "delete-folder", "DENEME 2");
  const planned = await run("delete-folder", "deneme 2", "--dry-run");
  assert.match(planned.effect, /stay in All Bookmarks/);
  assert.match(planned.way_back, /^none: X forgets which posts were in the folder/);
  const deleted = await run("delete-folder", "deneme 2");
  assert.deepEqual(deleted.changed, [{ what: "folder", before: "deneme 2", after: "-" }]);
  assert.deepEqual(lastWrites(3), ["create deneme", "rename deneme 2", "delete deneme 2"]);
  await refused(2, /at most 25/, "create-folder", "a name that is much longer than that");
  await refused(2, /no folder is named/, "delete-folder", "deneme 2");
});

test("a folder is read under the id it had last time, and under its new one when X says so", async () => {
  await run("create-folder", "deneme again");
  await run("add", idOf(3), "--folder", "deneme again");
  assert.deepEqual(ids(await run("--folder", "deneme again")), [idOf(3)]);
  world.fake.clear();
  assert.deepEqual(ids(await run("--folder", "deneme again")), [idOf(3)]);
  assert.equal(world.fake.requests.length, 2, "the names and the folder, together");
  // The same name, another folder: what was kept must never show.
  await run("delete-folder", "deneme again");
  await run("create-folder", "deneme again");
  assert.match((await run("--folder", "deneme again")).bookmarks, /0 bookmarks in the folder deneme again/);
  await run("delete-folder", "deneme again");
  await refused(2, /no folder is named/, "--folder", "deneme again");
});

test("bookmarks sync copies everything once, then reads only what is new, and notices what moved or went", async () => {
  const out = join(world.work, "copy");
  const rows = (): any[] => readFileSync(join(out, "bookmarks.jsonl"), "utf8").trim().split("\n").map((line) => JSON.parse(line));
  const pages = (): number => world.fake.sent("bookmarks-list").length;
  const first = await run("sync", "--out", out);
  assert.match(first.result, new RegExp(`^${rows().length} new, 0 removed, 0 in other folders than before; ${rows().length} bookmarks in the copy$`));
  assert.deepEqual(rows().slice(0, state.saved.length).map((row) => row.id), state.saved);
  assert.equal(first.not_finished, undefined);
  const deep = rows().find((row) => row.id === idOf(90));
  assert.deepEqual(deep.folders, ["Tools & Parts"]);
  assert.ok(deep.attached.includes("The very last word, see https://garden.example/deep"));
  assert.match(readFileSync(join(out, "bookmarks.md"), "utf8"), /^# \d+ bookmarks on X, the last one saved first/);
  // Nothing happened: one page, and the folder of the last time is the default.
  let asked = pages();
  assert.match((await run("sync")).result, /^0 new, 0 removed, 0 in other/);
  assert.equal(pages(), asked + 1);
  await run("add", idOf(601), "--folder", "Both");
  await run("add", idOf(602));
  await run("remove", idOf(126));
  await run("add", idOf(95), "--folder", "Empty one");
  asked = pages();
  const second = await run("sync");
  assert.equal(pages(), asked + 1);
  assert.match(second.result, /^2 new, 1 removed, 1 in other folders/);
  assert.deepEqual(second.new.map((row: any) => [row.id, row.folders]), [[idOf(602), "-"], [idOf(601), "Both"]]);
  assert.deepEqual([second.removed[0].id, second.moved[0].id, second.moved[0].folders], [idOf(126), idOf(95), "Tools & Parts, Empty one"]);
  assert.match(readFileSync(join(out, "removed.jsonl"), "utf8"), new RegExp(idOf(126)));
  // Far down the list only a whole read finds what went.
  await run("remove", idOf(20));
  assert.match((await run("sync")).result, /^0 new, 0 removed/);
  assert.match((await run("sync", "--whole")).result, /^0 new, 1 removed/);
  assert.deepEqual(rows().slice(0, state.saved.length).map((row) => row.id), state.saved);
});

test("bookmarks sync goes on where X stopped it, and copies one folder alone", async () => {
  const out = join(world.work, "slow");
  state.pagesLeft = 1;
  const first = await run("sync", "--folder", "Tools & Parts", "--out", out);
  state.pagesLeft = Number.POSITIVE_INFINITY;
  assert.match(first.not_finished[0], /Tools & Parts.*limit starts again at \d\d:\d\d UTC, in \d+ min/);
  assert.equal(first.new.length, 20);
  const second = await run("sync", "--folder", "Tools & Parts", "--out", out);
  assert.equal(second.not_finished, undefined);
  const all = state.folders.find((folder) => folder.name === "Tools & Parts")?.posts.length ?? 0;
  assert.match(second.result, new RegExp(`^${all - 20} new, 0 removed, 0 in other folders than before; ${all} bookmarks`));
  assert.ok(existsSync(join(out, "bookmarks.md")));
  assert.match((await run("sync", "--folder", "Tools & Parts", "--out", out)).result, /^0 new, 0 removed/);

  // A folder that was cut short: what turns up in it later was there all along, and is no move.
  const both = join(world.work, "both");
  state.pagesLeft = 1;
  const cut = await run("sync", "--out", both);
  state.pagesLeft = Number.POSITIVE_INFINITY;
  assert.match(cut.not_finished.join(), /`folders: null` in the copy, which means not known yet/);
  const copied = (): any[] => readFileSync(join(both, "bookmarks.jsonl"), "utf8").trim().split("\n").map((line) => JSON.parse(line));
  assert.ok(copied().some((row) => row.folders === null) && !copied().some((row) => row.folders?.length === 0), "in no folder and not known yet are two things");
  assert.match(readFileSync(join(both, "bookmarks.md"), "utf8"), /Not read to the end yet: the folders .*\n[\s\S]*folder not known yet/);
  const rest = await run("sync", "--out", both);
  assert.equal(rest.moved, undefined);
  assert.match(rest.result, /0 in other folders than before, \d+ whose folder is known only now; /);
});

test("bookmarks sync asks again after an answer without a list, and keeps everything else when a folder goes on failing", async () => {
  const out = join(world.work, "hollow");
  const rows = (): any[] => readFileSync(join(out, "bookmarks.jsonl"), "utf8").trim().split("\n").map((line) => JSON.parse(line));
  state.hollow = 1;
  const passing = await run("sync", "--out", out);
  assert.equal(passing.not_finished, undefined);
  assert.ok(rows().every((row) => Array.isArray(row.folders)));

  // Three times nothing for one folder: exit 1, but what was read of the others is in the copy.
  const lost = join(world.work, "lost");
  state.hollow = 3;
  const failed = await world.run(["bookmarks", "sync", "--folder", "Both", "--out", lost, "--json"]);
  state.hollow = 0;
  assert.equal(failed.code, 1, failed.stdout);
  assert.match(failed.json().not_finished.join(), /folder Both \(0 known\): X changed/);
  assert.match((await run("sync", "--out", lost)).result, /^\d+ new, 0 removed/);
});

test("bookmarks sync asks no other folder once X refuses one", async () => {
  const own = state.folders;
  state.folders = [...own, ...Array.from({ length: 8 }, (_, i) => ({ id: String(2000000000000005000n + BigInt(i)), name: `More ${i}`, posts: [] }))];
  state.pagesLeft = 0;
  const before = world.fake.sent("bookmarks-folder").length;
  const cut = await run("sync", "--out", join(world.work, "refused"));
  state.pagesLeft = Number.POSITIVE_INFINITY;
  // Four are asked at the same time; none after them.
  assert.ok(world.fake.sent("bookmarks-folder").length - before <= 4);
  for (const folder of state.folders) assert.ok(cut.not_finished.join().includes(folder.name), folder.name);
  assert.ok(cut.new.length > 0, "the list of all bookmarks is there all the same");
  state.folders = own;
});
