import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { openWorld, rpcError, type TestWorld } from "../../../test/e2e/harness.ts";
import { CLASS, EMPTY, ID, IDLE, ME, STUDENT_CLASS, type LivePost, type LiveState } from "./fake.ts";

/**
 * End-to-end tests of `pz-axi instr-live`: the CLI runs as a subprocess against the fake Piazza of
 * fake.ts, and the tests read what an agent reads and what the fake site received. parity.md names
 * them by title. The tests that change a session or a question come after those that read them.
 */
let world: TestWorld;
let site: LiveState;

const PAGE = "instr-live.class-page";
const PAGE_IDLE = "instr-live.class-page-idle";
const PAGE_STUDENT = "instr-live.class-page-student";
const PAGE_EMPTY = "instr-live.class-page-empty";
const FEED = "network.filter_feed";
const STATE = "instr-live.network.set_live_state";
const CREATE = "instr-live.content.create";
const CLOSE = "instr-live.content.upvote_close";
const CONVERT = "instr-live.content.convert_live_to_regular";
const MINE = [PAGE, PAGE_IDLE, PAGE_STUDENT, PAGE_EMPTY, FEED, STATE, CREATE, CLOSE, CONVERT];

before(async () => {
  world = await openWorld();
  // In the whole project's run other groups have fixtures of the same requests: these are this group's.
  for (const id of MINE) world.fake.select(id, 1_000_000);
  site = world.stateOf<LiveState>("instr-live");
  await world.signIn();
});

after(async () => {
  const unmatched = world.fake.unmatched.map((r) => `${r.method} ${r.path}`);
  const problems = [...world.fake.problems];
  await world.close();
  assert.deepEqual(unmatched, []);
  assert.deepEqual(problems, []);
});

type Dict = Record<string, any>;
const counts = (): Record<string, number> => Object.fromEntries(MINE.map((id) => [id, world.fake.sent(id).length]));
const delta = (start: Record<string, number>): Record<string, number> => Object.fromEntries(Object.entries(counts()).map(([id, n]) => [id, n - (start[id] ?? 0)]).filter(([, n]) => n !== 0));
const lastParams = (id: string): Dict => (world.fake.sent(id).at(-1)?.body as Dict).params;
const changed = (out: Dict): Record<string, Dict> => Object.fromEntries((out.changed as Dict[]).map((row) => [row.what, row]));
const postOf = (nr: number): LivePost => site.posts.find((one) => one.nr === nr) as LivePost;
/** One run in a class; the output as JSON. */
async function run(nid: string, ...args: string[]): Promise<{ code: number; out: Dict; stdout: string }> {
  const result = await world.run(["instr-live", ...args, "--class", nid, "--json"]);
  return { code: result.code, out: result.json() as Dict, stdout: result.stdout };
}

// ---------------------------------------------------------------------------------------------
// instr-live-qa

test("instr-live session shows the running session, Stop, the questions of every session by upvotes with their buttons, and the ended sessions, in 2 requests", async () => {
  const start = counts();
  const r = await run(CLASS, "session", "--fresh");
  assert.equal(r.code, 0, r.stdout);
  assert.deepEqual(delta(start), { [PAGE]: 1, [FEED]: 1 });
  assert.deepEqual(lastParams(FEED), { nid: CLASS, sort: "date_desc", live: 1 });
  assert.equal(r.out.page, `https://piazza.com/class/${CLASS}/live`);
  assert.equal(r.out.heading, "Live Q&A in progress");
  assert.equal(r.out.session, "running: l2, started 2026-12-03 10:00 UTC, set to stop 2026-12-10 10:00 UTC");
  assert.deepEqual(r.out.buttons, [{ button: "Stop Live Q&A", command: `pz-axi instr-live stop --class ${CLASS}` }]);
  assert.equal(r.out.count, "4 of 4 questions");
  // The running session first: open upvotes by their number, then the closed one; then the ended session.
  assert.deepEqual(
    r.out.questions.map((q: Dict) => [q.id, q.session, q.upvotes, q.upvoting, q.marks, q.by, q.buttons]),
    [
      ["@42", "l2 (running)", "4 upvotes", "open", "unread", "-", "Close upvotes, Move to class feed"],
      ["@41", "l2 (running)", "1 upvote", "open", "-", "-", "Close upvotes, Move to class feed"],
      ["@43", "l2 (running)", "7 upvotes", "Upvotes closed", "-", "-", "Move to class feed"],
      ["@44", "l0 (ended)", "2 upvotes", "open", "-", "Instr", "Move to class feed"],
    ],
  );
  assert.deepEqual(r.out.ended_sessions, [
    { session: "l1", started: "2026-12-02 09:00 UTC", was_set_to_stop: "2026-12-02 11:00 UTC", questions: 0 },
    { session: "l0", started: "2026-12-01 09:00 UTC", was_set_to_stop: "2026-12-01 10:00 UTC", questions: 1 },
  ]);
  // While the class page is kept, only the feed is asked.
  const again = counts();
  assert.equal((await run(CLASS, "session")).code, 0);
  assert.deepEqual(delta(again), { [FEED]: 1 });
});

test("instr-live session of a class without a session offers the five durations and says that there are no questions and no ended sessions", async () => {
  const r = await run(EMPTY, "session");
  assert.equal(r.code, 0, r.stdout);
  assert.match(r.out.view, /as its TA/);
  assert.equal(r.out.heading, "Host Live Q&A");
  assert.equal(r.out.session, "none running");
  assert.deepEqual(r.out.buttons.map((b: Dict) => b.button), ["Start Live Q&A, 1 hour", "Start Live Q&A, 2 hours", "Start Live Q&A, 3 hours", "Start Live Q&A, 1 day", "Start Live Q&A, 7 days"]);
  assert.equal(r.out.buttons[3].command, `pz-axi instr-live start --hours 24 --class ${EMPTY}`);
  assert.equal(r.out.questions, `0 questions in the Live Q&A sessions of class ${EMPTY}`);
  assert.equal(r.out.ended_sessions, "0 sessions ended in this class");
  assert.equal("count" in r.out, false);
});

test("instr-live session, start and stop refuse a class where the account is a student, and send no change", async () => {
  const start = counts();
  for (const args of [["session"], ["start"], ["stop"], ["close-upvotes", "41"], ["to-feed", "41"]]) {
    const r = await run(STUDENT_CLASS, ...args);
    assert.equal(r.code, 1, r.stdout);
    assert.equal(r.out.code, "FORBIDDEN");
    assert.match(r.out.error, /is an instructor's: the account is a student of class kilclass00003$/);
    assert.match(r.out.help[0], /class-extra live --class kilclass00003/);
  }
  const sent = delta(start);
  assert.equal(sent[STATE] ?? 0, 0);
  assert.equal(sent[CLOSE] ?? 0, 0);
  assert.equal(sent[CONVERT] ?? 0, 0);
  const unknown = await run("kilclass00009", "session");
  assert.equal(unknown.code, 1, unknown.stdout);
});

test("instr-live start starts a session of the chosen hours in 2 requests, and with one running it is a no-op", async () => {
  const start = counts();
  const r = await run(IDLE, "start", "--hours", "24");
  assert.equal(r.code, 0, r.stdout);
  assert.deepEqual(delta(start), { [PAGE_IDLE]: 1, [STATE]: 1 });
  assert.deepEqual(lastParams(STATE), { nid: IDLE, new_state: true, hours: 24 });
  assert.equal(r.out.result, `started a Live Q&A session of 1 day in class ${IDLE}`);
  assert.equal(r.out.outcome, "applied");
  const rows = changed(r.out);
  assert.deepEqual(rows.live_qa, { what: "live_qa", before: "not running", after: "in progress" });
  assert.deepEqual(rows.session, { what: "session", before: "-", after: "l1" });
  assert.match(rows.set_to_stop?.after, /^\d{4}-\d{2}-\d{2} \d{2}:\d{2} UTC$/);
  assert.match(r.out.help.join("\n"), new RegExp(`instr-live stop --class ${IDLE}`));
  const sent = counts();
  const again = await run(IDLE, "start");
  assert.equal(again.code, 0, again.stdout);
  assert.equal(again.out.outcome, "no-op");
  assert.match(again.out.result, /^a Live Q&A session already runs in class kilclass00002 \(l1, started .*, set to stop .*\), and the page offers only Stop \(no-op\)$/);
  assert.deepEqual(delta(sent), { [PAGE_IDLE]: 1 });
});

test("instr-live stop stops the running session in 2 requests, and with none running it is a no-op", async () => {
  const start = counts();
  const r = await run(IDLE, "stop");
  assert.equal(r.code, 0, r.stdout);
  assert.deepEqual(delta(start), { [PAGE_IDLE]: 1, [STATE]: 1 });
  assert.deepEqual(lastParams(STATE), { nid: IDLE, new_state: false });
  assert.equal(r.out.result, `stopped the Live Q&A session l1 of class ${IDLE}`);
  assert.deepEqual(changed(r.out).live_qa, { what: "live_qa", before: "in progress", after: "not running" });
  assert.equal(site.live[IDLE]?.current, undefined);
  const again = await run(IDLE, "stop");
  assert.equal(again.code, 0, again.stdout);
  assert.equal(again.out.result, `no Live Q&A session runs in class ${IDLE} (no-op)`);
});

test("instr-live start and stop take only the page's durations, --dry-run sends nothing, and the first session of a class starts from an empty list", async () => {
  const start = counts();
  const wrong = await run(EMPTY, "start", "--hours", "5");
  assert.equal(wrong.code, 2, wrong.stdout);
  const dry = await run(EMPTY, "start", "--dry-run");
  assert.equal(dry.code, 0, dry.stdout);
  assert.deepEqual(dry.out.would_send.body, { method: "network.set_live_state", params: { nid: EMPTY, new_state: true, hours: 1 } });
  assert.equal(dry.out.effect, `start a Live Q&A session of 1 hour in class ${EMPTY}`);
  const dryStop = await run(EMPTY, "stop", "--dry-run");
  assert.deepEqual(dryStop.out.would_send.body.params, { nid: EMPTY, new_state: false });
  assert.deepEqual(delta(start), {});
  const first = await run(EMPTY, "start");
  assert.equal(changed(first.out).session?.after, "l0");
  assert.equal(lastParams(STATE).hours, 1);
  assert.equal((await run(EMPTY, "stop")).code, 0);
});

// ---------------------------------------------------------------------------------------------
// instr-live-question

test("instr-live ask posts a question into the running session in 2 requests, as the page's New Post sends it", async () => {
  const start = counts();
  const r = await run(CLASS, "ask", "--summary", "Sample new live question", "--body", "What is **n** here?", "--folders", "hw1,other");
  assert.equal(r.code, 0, r.stdout);
  assert.deepEqual(delta(start), { [PAGE]: 1, [CREATE]: 1 });
  const { client_time, ...sent } = lastParams(CREATE);
  assert.match(client_time, /^\d{1,2}\/\d{1,2}\/\d{4}, \d{1,2}:\d{2}:\d{2} [AP]M$/);
  assert.deepEqual(sent, { nid: CLASS, type: "question", subject: "Sample new live question", content: "<md>What is **n** here?</md>", editor: "md", anonymous: "no", status: "active", config: { live: "l2" }, folders: ["hw1", "other"] });
  assert.equal(r.out.result, `posted a new question into the Live Q&A session l2 of class ${CLASS}`);
  const rows = changed(r.out);
  const nr = String(rows.post?.after).slice(1);
  assert.equal(rows.post_to?.after, "Live Q&A session l2");
  assert.equal(rows.details?.after, "What is **n** here?");
  assert.equal(rows.folders?.after, "hw1, other");
  assert.equal(rows.url?.after, `https://piazza.com/class/${CLASS}/post/${nr}`);
  // The help names the new post.
  assert.match(r.out.help.join("\n"), new RegExp(`instr-live close-upvotes ${nr} --class ${CLASS}`));
  const listed = await run(CLASS, "session");
  assert.ok(listed.out.questions.some((q: Dict) => q.id === `@${nr}` && q.session === "l2 (running)" && q.by === "Instr"));
});

test("instr-live ask takes a note, a body file and the plain editor; a student posts too, with a choice of name", async () => {
  const file = join(world.work, "body.txt");
  writeFileSync(file, "Plain details.");
  const note = await run(CLASS, "ask", "--type", "note", "--summary", "Sample live note", "--body-file", file, "--editor", "plain", "--folders", "hw2");
  assert.equal(note.code, 0, note.stdout);
  assert.equal(lastParams(CREATE).type, "note");
  assert.equal(lastParams(CREATE).content, "Plain details.");
  assert.equal(lastParams(CREATE).editor, "plain");
  const student = await run(STUDENT_CLASS, "ask", "--summary", "Sample student question", "--folders", "hw1", "--anonymous", "stud");
  assert.equal(student.code, 0, student.stdout);
  assert.equal(lastParams(CREATE).anonymous, "stud");
  assert.deepEqual(lastParams(CREATE).config, { live: "l0" });
  assert.equal(changed(student.out).details?.after, "(empty)");
  const instructor = await run(CLASS, "ask", "--summary", "Sample", "--folders", "hw1", "--anonymous", "full");
  assert.equal(instructor.code, 2, instructor.stdout);
  assert.match(instructor.out.error, /instructor's New Post has no "Show my name as"/);
});

test("instr-live ask refuses a class where no session runs, a missing summary or folder and a folder the class does not have, and sends no post", async () => {
  const start = counts();
  const idle = await run(IDLE, "ask", "--summary", "Sample", "--folders", "hw1");
  assert.equal(idle.code, 1, idle.stdout);
  assert.equal(idle.out.code, "FORBIDDEN");
  assert.equal(idle.out.error, `no Live Q&A session runs in class ${IDLE}: New Post offers "Live Q&A session" only while one does`);
  assert.equal(idle.out.retry, "yes: once a session runs");
  assert.match(idle.out.help[0], /instr-live start --hours/);
  const noSummary = await run(CLASS, "ask", "--folders", "hw1");
  assert.equal(noSummary.code, 2, noSummary.stdout);
  assert.match(noSummary.out.error, /Please enter a brief summary of your post\./);
  const long = await run(CLASS, "ask", "--summary", "x".repeat(101), "--folders", "hw1");
  assert.match(long.out.error, /^the summary has 101 characters\. Please enter a summary with no more than 100 characters\.$/);
  const noFolder = await run(CLASS, "ask", "--summary", "Sample");
  assert.equal(noFolder.code, 2, noFolder.stdout);
  assert.match(noFolder.out.error, /Please select at least one folder for your post\./);
  const unknown = await run(CLASS, "ask", "--summary", "Sample", "--folders", "hw1,hw9");
  assert.equal(unknown.out.code, "NOT_FOUND");
  assert.equal(unknown.out.error, `class ${CLASS} has no folder 'hw9'`);
  assert.equal(unknown.out.help[0], "Its folders: hw1, hw2, other");
  assert.equal(delta(start)[CREATE] ?? 0, 0);
});

test("instr-live ask sends no folders in a class that has them off, and --dry-run reads the class page alone", async () => {
  assert.equal((await run(EMPTY, "start")).code, 0);
  const r = await run(EMPTY, "ask", "--summary", "Sample question without folders");
  assert.equal(r.code, 0, r.stdout);
  assert.equal("folders" in lastParams(CREATE), false);
  assert.equal(changed(r.out).folders?.after, "(none)");
  assert.equal((await run(EMPTY, "stop")).code, 0);
  const start = counts();
  const dry = await run(CLASS, "ask", "--summary", "Sample", "--folders", "hw1", "--dry-run");
  assert.equal(dry.code, 0, dry.stdout);
  assert.deepEqual(dry.out.would_send.body.params.config, { live: "<id of the running session, read when sent>" });
  assert.deepEqual(delta(start), { "instr-live.class-page": 1 });
});

// ---------------------------------------------------------------------------------------------
// instr-live-close-upvotes

test("instr-live close-upvotes closes a question of the running session in 4 requests, reads it back, keeps it unread, and a repeat is a no-op", async () => {
  const start = counts();
  const r = await run(CLASS, "close-upvotes", "42");
  assert.equal(r.code, 0, r.stdout);
  assert.deepEqual(delta(start), { [PAGE]: 1, [FEED]: 2, [CLOSE]: 1 });
  assert.deepEqual(lastParams(CLOSE), { cid: ID(42) });
  assert.equal(r.out.result, "closed the upvotes of @42");
  assert.equal(r.out.target, `@42 "Sample popular question" in class ${CLASS} (TEST 601)`);
  assert.deepEqual(r.out.changed, [{ what: "upvoting", before: "open", after: "closed: Upvotes closed" }]);
  assert.equal(postOf(42).unread, true);
  const again = await run(CLASS, "close-upvotes", `https://piazza.com/class/${CLASS}?cid=42`);
  assert.equal(again.out.result, "the upvotes of @42 are closed already (Upvotes closed) (no-op)");
  assert.equal(world.fake.sent(CLOSE).length, 1);
});

test("instr-live close-upvotes refuses a question of an ended session and a post that is not live; --dry-run sends nothing", async () => {
  const sent = world.fake.sent(CLOSE).length;
  const ended = await run(CLASS, "close-upvotes", "@44");
  assert.equal(ended.code, 1, ended.stdout);
  assert.equal(ended.out.code, "FORBIDDEN");
  assert.equal(ended.out.error, "@44 belongs to the Live Q&A session l0, which ended (l2 is running): the page offers Close upvotes only during the question's own session, and nobody can upvote it now");
  assert.match(ended.out.help[0], /instr-live to-feed 44/);
  const plain = await run(CLASS, "close-upvotes", "45");
  assert.equal(plain.out.code, "NOT_FOUND");
  assert.match(plain.out.error, /^@45 is not in the Live Q&A feed of class kilclass00001/);
  assert.equal(world.fake.sent(CLOSE).length, sent);
  const start = counts();
  const dry = await run(CLASS, "close-upvotes", "41", "--dry-run");
  assert.equal(dry.out.would_send.body.params.cid, "<id of @41, read when sent>");
  assert.deepEqual(delta(start), {});
});

// ---------------------------------------------------------------------------------------------
// instr-live-to-feed

test("instr-live to-feed moves a question of the running session, and one of an ended session, to the class feed in 4 requests", async () => {
  const start = counts();
  const r = await run(CLASS, "to-feed", "41");
  assert.equal(r.code, 0, r.stdout);
  assert.deepEqual(delta(start), { [PAGE]: 1, [FEED]: 2, [CONVERT]: 1 });
  assert.deepEqual(lastParams(CONVERT), { cid: ID(41) });
  assert.equal(r.out.result, "moved @41 to the class feed");
  assert.deepEqual(r.out.changed, [{ what: "listed_in", before: "the Live Q&A session l2 (running)", after: "the class feed" }]);
  const ended = await run(CLASS, "to-feed", ID(44));
  assert.equal(ended.code, 0, ended.stdout);
  assert.deepEqual(ended.out.changed, [{ what: "listed_in", before: "the Live Q&A feed, session l0 (ended)", after: "the class feed" }]);
  const left = await run(CLASS, "session");
  assert.equal(left.out.questions.some((q: Dict) => q.id === "@41" || q.id === "@44"), false);
});

test("instr-live to-feed says when a post is not in the Live Q&A feed, reports the site's refusal, and --dry-run sends nothing", async () => {
  const moved = await run(CLASS, "to-feed", "41");
  assert.equal(moved.code, 1, moved.stdout);
  assert.equal(moved.out.code, "NOT_FOUND");
  assert.equal(moved.out.error, `@41 is not in the Live Q&A feed of class ${CLASS}: it was never a live question, or it is in the class feed already`);
  const start = counts();
  const dry = await run(CLASS, "to-feed", "@43", "--dry-run");
  assert.equal(dry.out.effect, "move @43 from the Live Q&A feed to the class feed (it cannot be moved back)");
  assert.equal(dry.out.would_send.body.method, "content.convert_live_to_regular");
  assert.deepEqual(delta(start), {});
  world.fake.override(CONVERT, rpcError("The post you are looking for cannot be found"), 1);
  const refused = await run(CLASS, "to-feed", "43");
  assert.equal(refused.code, 1, refused.stdout);
  assert.equal(refused.out.code, "NOT_FOUND");
  assert.equal(postOf(43).live, "l2");
  assert.equal(postOf(43).uid === ME, false);
});
