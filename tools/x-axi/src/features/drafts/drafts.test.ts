import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { openWorld, type TestWorld } from "../../../test/e2e/harness.ts";
import { ABOUT_POST, FAILED, NEXT, NEXT_AT, PLAIN, REPLY, THREAD, type DraftsState } from "./fake.ts";

let world: TestWorld;
let state: DraftsState;

before(async () => {
  world = await openWorld();
  state = world.stateOf<DraftsState>("drafts");
  await world.signIn();
});

after(async () => {
  assert.deepEqual(world.fake.unmatched.map((r) => `${r.method} ${r.path}`), []);
  assert.deepEqual(world.fake.problems, []);
  await world.close();
});

const run = async (...args: string[]): Promise<any> => {
  const result = await world.run(["drafts", ...args, "--json"], ZONE);
  assert.equal(result.code, 0, result.stdout);
  return result.json();
};
const refused = async (code: number, pattern: RegExp, ...args: string[]): Promise<string> => {
  const writes = state.writes.length;
  const result = await world.run(["drafts", ...args], ZONE);
  assert.equal(result.code, code, result.stdout);
  assert.match(result.stdout, pattern);
  assert.equal(state.writes.length, writes, "a refused command sends no write");
  return result.stdout;
};
const lastWrite = (): unknown => {
  const { of, sent } = state.writes.at(-1) as { of: string; sent: Record<string, unknown> };
  return { of, ...Object.fromEntries(Object.entries(sent).filter(([key]) => !key.startsWith("__relay"))) };
};
/** The computer stands in India, half an hour off the full hour, so that a time in UTC and one of the clock never look alike. */
const ZONE = { env: { TZ: "Asia/Kolkata" } };
/** As a person there writes a time for `--at`. */
const typed = (seconds: number): string => utc(seconds + 5.5 * 3600);
const utc = (seconds: number): string => new Date(seconds * 1000).toISOString().slice(0, 16).replace("T", " ");

test("drafts lists every draft with what it answers, quotes and holds", async () => {
  const answer = await run();
  assert.equal(answer.count, "3 drafts");
  assert.deepEqual(answer.drafts.map(({ saved: _, ...row }: any) => row), [
    { id: REPLY, text: "Ash & oak <both>, / I think", about: `answers @sample_writer (post ${ABOUT_POST}), 1 file` },
    { id: PLAIN, text: "Notes on moss", about: "-" },
    { id: THREAD, text: "One", about: `quotes post ${ABOUT_POST}, a thread of 3, this is the first` },
  ]);
});

test("drafts save saves nothing itself: it checks the text and prints the page and the steps", async () => {
  const single = await refused(1, /not saved: X takes a draft from its own page only/, "save", "--text", "Fern & <moss>");
  assert.match(single, /outcome: needs-browser/);
  // A text in the address would count as untouched, and X would close the window without asking to save it.
  assert.match(single, /page: "https:\/\/x\.com\/compose\/post"/);
  assert.match(single, /axi\.fill\('Fern & <moss>'[\s\S]*axi\('Save','\[role=alertdialog\],\[role=dialog\]','Save post\?'\)/);
  assert.match(single, /Save post\?.*Press 'Save'/);

  const file = join(mkdtempSync(join(tmpdir(), "x-axi-drafts-")), "thread.txt");
  writeFileSync(file, "One\n---\nTwo\nlines\n---\nThree\n");
  const thread = (await world.run(["drafts", "save", "--text-file", file, "--answers", `https://x.com/sample_writer/status/${ABOUT_POST}`, "--quotes", ABOUT_POST, "--json"], ZONE)).json();
  assert.deepEqual(thread.texts, [{ n: 1, text: "One" }, { n: 2, text: "Two\nlines" }, { n: 3, text: "Three" }]);
  assert.equal(thread.page, `https://x.com/compose/post?in_reply_to=${ABOUT_POST}&quote_tweet_id=${ABOUT_POST}`);
  assert.match(thread.about, /^answers post 2000000000000000801 by @sample_writer: Which tree is this\?, quotes post/);
  assert.equal(thread.steps.filter((step: string) => step.includes("Add another post")).length, 2);

  await refused(2, /give the text/, "save");
  await refused(2, /in one way/, "save", "--text", "a", "--post", "b");
  await refused(2, /post 2 of the thread is empty/, "save", "--post", "a", "--post", " ");
  await refused(1, /X shows no post 2000000000000000999/, "save", "--text", "a", "--answers", "2000000000000000999");
});

test("drafts edit changes the text and keeps the rest; a thread wants all of its texts", async () => {
  const edited = await run("edit", REPLY, "--text", "Oak, I think");
  assert.equal(edited.outcome, "applied");
  assert.deepEqual(lastWrite(), { of: "drafts-put", draft_tweet_id: REPLY, post_tweet_request: { status: "Oak, I think", media_ids: ["71"], possibly_sensitive: false, auto_populate_reply_metadata: true, in_reply_to_status_id: ABOUT_POST, exclude_reply_user_ids: ["31"] } });
  const writes = state.writes.length;
  assert.equal((await run("edit", REPLY, "--text", "Oak, I think")).outcome, "no-op");
  assert.equal(state.writes.length, writes);

  await refused(2, /a thread of 3 posts: give all of them/, "edit", THREAD, "--text", "Only one");
  assert.equal((await run("edit", THREAD, "--post", "One", "--post", "Second", "--post", "Third")).outcome, "accepted", "X never tells the later texts back");
  assert.equal((await run("edit", THREAD, "--post", "1", "--post", "Second")).outcome, "applied");
  assert.deepEqual(lastWrite(), { of: "drafts-put", draft_tweet_id: THREAD, post_tweet_request: { status: "1", attachment_url: `https://x.com/i/status/${ABOUT_POST}`, thread_tweets: [{ status: "Second" }] } });
  await refused(1, /there is no draft 1000000000000000999/, "edit", "1000000000000000999", "--text", "a");
});

test("drafts delete deletes one draft at once, prints its text, and leaves every other", async () => {
  const before = state.drafts.map(({ id }) => id);
  const gone = await run("delete", PLAIN);
  assert.equal(gone.outcome, "applied");
  assert.match(gone.target, /^draft 1000000000000000302: Notes on moss/);
  assert.match(gone.way_back, /^none: /);
  assert.deepEqual(lastWrite(), { of: "drafts-delete", draft_tweet_ids: [PLAIN] });
  assert.deepEqual(state.drafts.map(({ id }) => id), before.filter((id) => id !== PLAIN));
});

test("drafts scheduled prints the time of this computer and of UTC, and says when X failed", async () => {
  const answer = await run("scheduled");
  assert.deepEqual(answer.scheduled, [
    { id: NEXT, at: typed(NEXT_AT), utc: utc(NEXT_AT), state: "scheduled", text: "Open on Sunday", about: "-" },
    { id: FAILED, at: typed(NEXT_AT - 60 * 86_400), utc: utc(NEXT_AT - 60 * 86_400), state: "failed", text: "Too late", about: "-" },
  ]);
});

test("drafts schedule sends the minute that was asked for, and reschedule and unschedule change just that one", async () => {
  const at = NEXT_AT + 86_400;
  const made = await run("schedule", "--at", typed(at), "--text", "Closed on Monday", "--answers", ABOUT_POST);
  assert.equal(made.outcome, "applied");
  assert.match(made.way_back, /drafts unschedule <id>`; not proven over HTTP/);
  const request = { status: "Closed on Monday", auto_populate_reply_metadata: true, in_reply_to_status_id: ABOUT_POST, exclude_reply_user_ids: [] };
  assert.deepEqual(lastWrite(), { of: "drafts-schedule", post_tweet_request: request, execute_at: at });
  const id = state.scheduled.at(-1)?.id as string;

  assert.equal((await run("reschedule", id, "--at", typed(at + 3600))).outcome, "applied");
  assert.deepEqual(lastWrite(), { of: "drafts-reschedule", scheduled_tweet_id: id, post_tweet_request: request, execute_at: at + 3600 });
  assert.equal((await run("reschedule", id, "--text", "Closed")).outcome, "applied");
  assert.deepEqual(lastWrite(), { of: "drafts-reschedule", scheduled_tweet_id: id, post_tweet_request: { ...request, status: "Closed" }, execute_at: at + 3600 });
  await refused(2, /is past: give a new one with --at/, "reschedule", FAILED, "--text", "a");

  assert.equal((await run("unschedule", id)).outcome, "applied");
  assert.deepEqual((await run("scheduled")).scheduled.map((row: any) => row.id), [NEXT, FAILED]);
});

test("a change of drafts that X refuses is not called done: the answer holds the steps for a browser", async () => {
  const no = { status: 200, body: { errors: [{ message: "BadRequest: You have reached your daily limit for sending Tweets and messages. Please try again later. (344)", code: 344 }], data: {} } };
  const at = typed(NEXT_AT + 86_400);
  world.fake.override("drafts-schedule", no, 1);
  const refusal = await world.run(["drafts", "schedule", "--at", at, "--text", "Closed"], ZONE);
  assert.equal(refusal.code, 1, refusal.stdout);
  assert.match(refusal.stdout, /nothing changed: X refused drafts-schedule/);
  assert.match(refusal.stdout, /outcome: needs-browser/);
  assert.ok(refusal.stdout.includes(`choose ${at} (Asia/`), refusal.stdout);
  world.fake.override("drafts-delete", no, 1);
  assert.match((await world.run(["drafts", "delete", REPLY], ZONE)).stdout, /compose\/post\/unsent\/drafts/);
  world.fake.override("drafts-put", no, 1);
  assert.match((await world.run(["drafts", "edit", REPLY, "--text", "Beech"], ZONE)).stdout, /Replace its text by `text` above/);
  state.swallow = true;
  assert.equal((await run("schedule", "--at", at, "--text", "Never kept")).outcome, "unknown");
});

test("drafts schedule refuses a time that X refuses, before anything is sent", async () => {
  await refused(2, /say when/, "schedule", "--text", "a");
  await refused(2, /is no time/, "schedule", "--text", "a", "--at", "tomorrow");
  await refused(2, /does not exist/, "schedule", "--text", "a", "--at", "2027-02-30 10:00");
  await refused(2, /is past; it is /, "schedule", "--text", "a", "--at", "2020-01-05 09:30");
  await refused(2, /at most 18 months ahead/, "schedule", "--text", "a", "--at", typed(NEXT_AT + 600 * 86_400));
});
