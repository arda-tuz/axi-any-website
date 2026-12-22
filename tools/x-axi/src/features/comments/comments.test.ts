import assert from "node:assert/strict";
import { statSync } from "node:fs";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { openWorld, type TestWorld } from "../../../test/e2e/harness.ts";
import { afterOf } from "../../../test/e2e/timeline.ts";
import { DEEP, idOf, type CommentsState } from "./fake.ts";

let world: TestWorld;
let state: CommentsState;

before(async () => {
  world = await openWorld();
  state = world.stateOf<CommentsState>("comments");
  await world.signIn();
});

after(async () => {
  assert.deepEqual(world.fake.unmatched.map((r) => `${r.method} ${r.path}`), []);
  assert.deepEqual(world.fake.problems, []);
  await world.close();
});

const run = async (...args: string[]): Promise<any> => {
  const result = await world.run(["comments", ...args, "--json"]);
  assert.equal(result.code, 0, result.stdout);
  return result.json();
};
const refused = async (code: number, pattern: RegExp, ...args: string[]): Promise<void> => {
  const result = await world.run(["comments", ...args]);
  assert.equal(result.code, code, result.stdout);
  assert.match(result.stdout, pattern);
};
const tree = (answer: any): Array<[number, number]> => answer.comments.map((c: any) => [Number(BigInt(c.id) - BigInt(idOf(0))), c.level]);

test("comments prints the first comments with their replies, whole, without advertising, and says how many X counts", async () => {
  // Without --limit: the page that X makes. With it: so many rows, over as many pages as that takes.
  const page = await run(idOf(1));
  assert.deepEqual(tree(page), [[10, 1], [11, 2], [20, 1], [25, 1]]);
  assert.deepEqual(tree(await run(idOf(1), "--after", afterOf(page))), [[30, 1], [31, 1]]);
  const answer = await run(idOf(1), "--limit", "20");
  assert.deepEqual(tree(answer), [[10, 1], [11, 2], [20, 1], [25, 1], [30, 1], [31, 1], [40, 1]]);
  const [first, second] = answer.comments;
  assert.equal(first.text, "Beans | and\n- peas\n\n| a | b |");
  assert.equal(first.by, "@first (The first)");
  assert.equal(first.answers, "post");
  assert.equal(second.answers, idOf(10));
  assert.match(answer.comments[3].text, /X does not show this post: You're unable to view this Post/);
  assert.match(answer.x_counts, /^9 replies to post \d+, 1 of them the author's own next post/);
  assert.match(answer.printed, /^6 of these 8 so far; in this output 1 behind "Show probable spam"$/);
  assert.match(answer.replies_not_printed, new RegExp(`2 comments have more replies: ${idOf(10)}, ${idOf(11)}`));
});

test("comments pages: --limit N prints exactly N rows, nested ones too, and --after goes on with the next: none is lost or printed twice", async () => {
  for (const limit of [1, 2, 3]) {
    const seen: Array<[number, number]> = [];
    let answer = await run(idOf(1), "--limit", String(limit));
    for (let calls = 0; calls < 9; calls++) {
      const rows = tree(answer);
      seen.push(...rows);
      if (!/--after/.test(answer.help?.[0])) break;
      assert.equal(rows.length, limit);
      answer = await run(idOf(1), "--limit", String(limit), "--after", afterOf(answer));
    }
    // A reply keeps its level when the comment above it was printed by the run before.
    assert.deepEqual(seen, [[10, 1], [11, 2], [20, 1], [25, 1], [30, 1], [31, 1], [40, 1]]);
    assert.match(answer.printed, /^6 of these 8/);
    assert.match(answer.end, /reached; X shows no more: 2 that it counts/);
  }
});

test("comments prints every word of a post three quotes deep, which X sends cut", async () => {
  const row = (await run(idOf(1), "--limit", "20")).comments.find((c: any) => c.id === idOf(31));
  assert.ok(row.attached.includes(`"${DEEP.replace("https://t.co/deeplink02", "https://garden.example/figs")}"`), row.attached);
});

test("comments refuses a cursor that is not its own: an invented one, one of another post, one of another order", async () => {
  const good = afterOf(await run(idOf(1), "--limit", "1"));
  const asked = state.asked.length;
  for (const args of [[idOf(1), "--after", "two"], [idOf(10), "--after", good], [idOf(1), "--sort", "recent", "--after", good], ["download", idOf(1), "--after", "m.0.0.0.0.xtwo"]]) await refused(2, /was not printed for this list[\s\S]*without --after/, ...args);
  assert.equal(state.asked.length, asked);
});

test("comments --all reads every reply to the last level, the probable spam and what the author hid, each marked", async () => {
  const answer = await run(idOf(1), "--all");
  assert.deepEqual(tree(answer), [[10, 1], [11, 2], [12, 3], [13, 2], [14, 3], [20, 1], [25, 1], [30, 1], [31, 1], [40, 1], [50, 1]]);
  assert.deepEqual(answer.comments.slice(-3).map((c: any) => c.shown_as), ["-", "probable spam", "hidden by the author"]);
  assert.match(answer.printed, /1 behind "Show probable spam", 1 hidden by the author of the post/);
  assert.equal(answer.replies_not_printed, undefined);
  assert.match(answer.end, /^reached/);
});

test("comments of a comment are its replies; a post without comments and an unknown post say so", async () => {
  assert.deepEqual(tree(await run(idOf(10))), [[11, 1], [12, 2], [13, 1]]);
  const none = await run(idOf(30));
  assert.match(none.comments, /^0 comments of post/);
  assert.equal(none.post_quotes, undefined);
  assert.equal((await run(idOf(31))).post_quotes, `post ${idOf(32)} by @second: On figs`);
  assert.equal(none.end, "reached");
  await refused(1, /code: NOT_FOUND/, idOf(999));
  await refused(1, /code: NOT_FOUND/, idOf(999), "--hidden-by-author");
  await refused(2, /is not a post/, "tree");
});

test("comments --sort asks X for the order, --fields and --translations choose the columns", async () => {
  await run(idOf(1), "--sort", "recent");
  assert.equal(state.asked.at(-1)?.sort, "Recency");
  await run(idOf(1), "--sort", "liked");
  assert.equal(state.asked.at(-1)?.sort, "Likes");
  const answer = await run(idOf(1), "--translations", "--fields", "text,translation");
  assert.deepEqual(answer.comments[2], { id: idOf(20), level: 1, text: "Roses", translation: "Roses, in translation" });
  await refused(2, /sort/, idOf(1), "--sort", "oldest");
});

test("comments --hidden-by-author lists only what the author hid", async () => {
  assert.deepEqual(tree(await run(idOf(1), "--hidden-by-author")), [[50, 1]]);
  assert.match((await run(idOf(30), "--hidden-by-author")).comments, /^0 comments hidden by the author/);
  await refused(2, /list of its own/, idOf(1), "--hidden-by-author", "--all");
});

test("comments --all that meets X's limit keeps what it has, names what is missing, and the way on", async () => {
  state.pagesLeft = 2;
  const part = await run(idOf(1), "--all");
  state.pagesLeft = Number.POSITIVE_INFINITY;
  assert.deepEqual(tree(part), [[10, 1], [11, 2], [12, 3], [20, 1], [25, 1]]);
  assert.match(part.stopped_early, /allows no more/);
  assert.match(part.replies_not_printed, new RegExp(idOf(10)));
  assert.deepEqual(tree(await run(idOf(1), "--all", "--after", afterOf(part))), [[30, 1], [31, 1], [40, 1], [50, 1]]);
  state.pagesLeft = 0;
  await refused(1, /code: RATE_LIMITED/, idOf(1), "--all");
  state.pagesLeft = Number.POSITIVE_INFINITY;
});

test("comments download saves the attachments of the comments it reads, once", async () => {
  const out = join(world.work, "media");
  const first = await run("download", idOf(1), "--all", "--out", out);
  assert.deepEqual(first.files.map((f: any) => [f.comment, f.status, f.by]), [[idOf(10), "downloaded", "@first (The first)"], [idOf(14), "downloaded", "@third (The third)"]]);
  for (const file of first.files) assert.equal(statSync(file.path).size, file.bytes);
  assert.deepEqual((await run("download", idOf(1), "--all", "--out", out)).files.map((f: any) => f.status), ["exists", "exists"]);
  assert.match((await run("download", idOf(30), "--out", out)).files, /^0 attachments/);
  world.fake.override("comments-picture", { status: 404, body: "" }, 1);
  const failed = await world.run(["comments", "download", idOf(1), "--out", join(world.work, "failed"), "--json"]);
  assert.equal(failed.code, 1);
  assert.match(failed.json().result, /1 failed/);
});
