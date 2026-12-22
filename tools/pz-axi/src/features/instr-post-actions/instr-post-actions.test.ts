import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { openWorld, rpcError, type TestWorld } from "../../../test/e2e/harness.ts";
import { CLASS, GROUP, ID, LONE, ME, OLD, OTHER, PLAIN, STUDENT, STUDENT_CLASS, YEAR, type ActionsState } from "./fake.ts";

/**
 * End-to-end tests of `pz-axi instr-post-actions`: the CLI runs as a subprocess against the fake
 * Piazza of fake.ts, and the tests read what an agent reads and what the fake site received.
 * parity.md names them by title. Tests that change a post use a post no other test reads after them.
 */
let world: TestWorld;
let site: ActionsState;

const PAGE = "instr-post-actions.class-page";
const PAGE_PLAIN = "instr-post-actions.class-page-plain";
const PAGE_STUDENT = "instr-post-actions.class-page-student";
const PAGE_OTHER = "instr-post-actions.class-page-other";
const PAGE_LONE = "instr-post-actions.class-page-lone";
const GET = "content.get";
const MARK_UNREAD = "content.mark_unread";
const PIN = "instr-post-actions.content.pin";
const UNPIN = "instr-post-actions.content.unpin";
const UPDATE = "instr-post-actions.content.update";
const TIMER = "instr-post-actions.content.update_timer";
const LOCK = "instr-post-actions.content.set_config";
const DELETE = "instr-post-actions.content.delete";
const BAN = "instr-post-actions.content.ban_user_from_network";
const CLONE = "instr-post-actions.network.clone_single_content";
const RESET = "instr-post-actions.content.delete_student_answer";
const ENDORSE = "instr-post-actions.content.add_feedback";
const UNENDORSE = "instr-post-actions.content.remove_feedback";
/** The feed: the read state of a post, and the student feed. */
const FEED = "instr-post-actions.network.get_my_feed";
const USERS = "instr-post-actions.network.get_users";
const MINE = [PAGE, PAGE_PLAIN, PAGE_STUDENT, PAGE_OTHER, PAGE_LONE, GET, MARK_UNREAD, PIN, UNPIN, UPDATE, TIMER, LOCK, DELETE, BAN, CLONE, RESET, ENDORSE, UNENDORSE, FEED, USERS];

before(async () => {
  world = await openWorld();
  // In the whole project's run other groups have fixtures of the same requests: these are this group's.
  for (const id of MINE) world.fake.select(id, 1_000_000);
  site = world.stateOf<ActionsState>("instr-post-actions");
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
const withClass = (args: string[]): string[] => ["instr-post-actions", ...args, ...(args.includes("--class") ? [] : ["--class", CLASS])];
/** Every run asks the site again (`--fresh`): the class page is then always read once, as on a cold start. */
const run = (...args: string[]) => world.run([...withClass(args), "--fresh"]);
/** A run that may use the class page the tool kept (10 minutes, until a write). */
const runCached = (...args: string[]) => world.run(withClass(args));
/** The output with TOON's escaped quotes read as quotes. */
const said = (result: { stdout: string }): string => result.stdout.replace(/\\"/g, '"');
const sentBody = (dry: { json: () => Dict }): Dict => dry.json().would_send.body.params;
const postOf = (nr: number): Dict => site.posts.find((one) => one.nr === nr) as Dict;
/** The post's own menu: every action but the last one, which reads the post. */
const postItems = (out: Dict): string[] => out.actions.slice(0, -1).map((row: Dict) => row.action);

// ---------------------------------------------------------------------------------------------
// instr-post-actions-menu, instr-feed-item-menu

test("instr-post-actions menu lists the Post Actions of a student's question with its answers' menus and the ban console, keeping it read", async () => {
  const start = counts();
  const result = await run("menu", "31", "--json");
  assert.equal(result.code, 0, result.stdout);
  // The class page and the two lists at the same time, the post, the contributors' names.
  assert.deepEqual(delta(start), { [PAGE]: 1, [FEED]: 1, [GET]: 1, [USERS]: 1 });
  const out = result.json();
  assert.equal(out.view, 'the instructor\'s menus of @31 "Sample student question" in class kpaclass00001, as its professor');
  assert.equal(out.read_state, "read");
  assert.deepEqual(postItems(out), [
    "Convert Question to Note",
    "Mark as Duplicate",
    "Add to Reading List",
    "Open User Ban Console (the entries: ban_console)",
    "Archive (hide from your feed)",
    "Delete (from everyone's feed)",
    "Pin (to top of everyone's feed)",
    "Copy to Another Class… > TEST 502 [Fall 2026]",
    "Copy to Another Class… > TEST 504 [Spring 2027]",
    "Mark as Unread",
  ]);
  const command = Object.fromEntries(out.actions.map((row: Dict) => [row.action, row.command]));
  assert.equal(command["Convert Question to Note"], "pz-axi post-write convert 31 --to note --class kpaclass00001");
  assert.equal(command["Add to Reading List"], "pz-axi instr-post-actions reading-list 31 --class kpaclass00001");
  assert.equal(command["Pin (to top of everyone's feed)"], "pz-axi instr-post-actions pin 31 --class kpaclass00001");
  assert.equal(command["Copy to Another Class… > TEST 504 [Spring 2027]"], `pz-axi instr-post-actions copy 31 --to ${OTHER} --class kpaclass00001`);
  assert.equal(command["Mark as Unread"], "pz-axi post-read mark-unread 31 --class kpaclass00001");
  // The students' answer's menu: Reset Students' Answer, the console on its last version.
  assert.deepEqual(out.answer_menus.map((row: Dict) => [row.answer, row.item]), [
    ["Students' Answer", "Flag as Inappropriate"],
    ["Students' Answer", "Reset Students' Answer"],
    ["Students' Answer", "Open User Ban Console"],
  ]);
  assert.match(out.answer_menus[2].command, /instr-post-actions ban 31 --entry 2 --days <1\|7\|14\|indefinitely>/);
  // The console's entries, in the page's words.
  assert.deepEqual(out.ban_console.map((row: Dict) => [row.entry, row.contributor, row.action, row.when]), [
    [0, "Sample Student", "asked a question (visibility: all)", "2026-12-01 09:00 UTC"],
    [1, "Sample Student", "started off the students' response", "2026-12-01 09:00 UTC"],
    [2, "Sample Student", "enhanced the students' response", "2026-12-02 10:30 UTC"],
    [3, "Sample Student", "asked a follow-up question", "2026-12-02 10:30 UTC"],
  ]);
  assert.match(out.ban_console[0].ban, /instr-post-actions ban 31 --entry 0 --days/);
  assert.match(out.help.join("\n"), /"Set timer": `pz-axi instr-post-actions timer 31 --class kpaclass00001`/);
  // Nothing was marked: the post was read already.
  assert.equal(site.unread.has(ID(31)), false);
});

test("instr-post-actions menu of an unread pinned note on the reading list keeps it unread and offers Unpin, Unarchive and Mark as Read", async () => {
  const start = counts();
  const result = await run("menu", "@32", "--json");
  assert.equal(result.code, 0, result.stdout);
  // The unread mark is put back before and after the read; the history is hidden, so no names are asked.
  assert.deepEqual(delta(start), { [PAGE]: 1, [FEED]: 1, [MARK_UNREAD]: 2, [GET]: 1 });
  const out = result.json();
  assert.equal(out.read_state, "unread (the tool marked it unread again after reading it)");
  assert.equal(site.unread.has(ID(32)), true);
  assert.deepEqual(postItems(out), [
    "Convert Note to Question",
    "Add to Reading List",
    "Unarchive (Show in your feed)",
    "Delete (from everyone's feed)",
    "Unpin (from top of everyone's feed)",
    "Copy to Another Class… > TEST 502 [Fall 2026]",
    "Copy to Another Class… > TEST 504 [Spring 2027]",
    "Mark as Read",
  ]);
  assert.equal(out.answer_menus, "none: the post has no answer");
  assert.equal(out.ban_console, "not offered: the post's history is hidden, so the page draws no User Ban Console");
  // A poll has no Convert, no Mark as Duplicate and no reading list.
  const poll = (await run("menu", "34", "--json")).json();
  assert.deepEqual(postItems(poll).slice(0, 2), ["Open User Ban Console (the entries: ban_console)", "Archive (hide from your feed)"]);
  // The instructors' answer's menu: Edit, and the ban console's entry of the answer.
  const answered = (await run("menu", "33", "--json")).json();
  assert.deepEqual(answered.answer_menus.map((row: Dict) => [row.answer, row.item]), [
    ["Instructors' Answer", "Flag as Inappropriate"],
    ["Instructors' Answer", "Edit"],
    ["Instructors' Answer", "Open User Ban Console"],
  ]);
  assert.equal(answered.answer_menus[1].command, "pz-axi discussion answer 33 --instructors --body <text> --class kpaclass00001");
  assert.equal(answered.ban_console[0].ban, "Cannot ban instructor");
  assert.equal(answered.ban_console[3].action, "asked a follow-up question");
  assert.doesNotMatch(answered.help.join("\n"), /Set timer/);
});

test("instr-post-actions menu shows the feed item's menu: Copy @N, Stop Following or Follow, and Copy to Another Class... for the active classes the account teaches", async () => {
  // The class page read a moment ago is kept: no write came in between.
  const start = counts();
  const out = (await runCached("menu", "31", "--json")).json();
  assert.deepEqual(delta(start), { [FEED]: 1, [GET]: 1 }, "the names of the menu before are kept");
  assert.deepEqual(out.feed_item_menu.map((row: Dict) => row.item), [
    'Copy "@31"',
    "Archive (hide from your feed)",
    "Delete (from everyone's feed)",
    "Pin (to top of everyone's feed)",
    "Stop Following",
    "Copy to Another Class… > TEST 502 [Fall 2026]",
    "Copy to Another Class… > TEST 504 [Spring 2027]",
    "Mark as Unread",
  ]);
  assert.equal(out.feed_item_menu[0].command, '- (the page copies "@31" to the clipboard; nothing is sent)');
  assert.equal(out.feed_item_menu[4].command, "pz-axi post-marks unfollow 31 --class kpaclass00001");
  // From another class the menu offers the other two active classes the account teaches, never an inactive one.
  const plain = (await run("menu", "41", "--class", PLAIN, "--json")).json();
  const copies = plain.feed_item_menu.map((row: Dict) => row.item).filter((item: string) => item.startsWith("Copy to"));
  assert.deepEqual(copies, ["Copy to Another Class… > TEST 501 [Fall 2026]", "Copy to Another Class… > TEST 504 [Spring 2027]"]);
  assert.equal(plain.feed_item_menu[4].item, "Follow");
  // The class has the reading list off: no "Add to Reading List".
  assert.ok(!postItems(plain).includes("Add to Reading List"));
  assert.ok(!JSON.stringify(plain).includes(OLD));
});

test("instr-post-actions menu refuses a student's class, a post marked updated without --mark-read, and a deleted post", async () => {
  // The role is known from the class page: the post is not read.
  const before = counts();
  const student = await run("menu", "41", "--class", STUDENT_CLASS);
  assert.equal(student.code, 1, student.stdout);
  assert.match(said(student), /The instructor's post menus is an instructor's: the account is a student of class kpaclass00003/);
  assert.deepEqual(delta(before), { [PAGE_STUDENT]: 1, [FEED]: 1 });
  const start = counts();
  const updated = await run("menu", "35");
  assert.equal(updated.code, 1, updated.stdout);
  assert.match(said(updated), /@35 is marked updated .*nothing was sent/);
  assert.match(updated.stdout, /--mark-read/);
  assert.deepEqual(delta(start), { [PAGE]: 1, [FEED]: 1 });
  assert.equal(site.updated.has(ID(35)), true);
  const deleted = await run("menu", "36");
  assert.equal(deleted.code, 1, deleted.stdout);
  assert.match(deleted.stdout, /@36 of class kpaclass00001 was deleted/);
  const missing = await run("menu", "99");
  assert.equal(missing.code, 1, missing.stdout);
  assert.match(missing.stdout, /cannot be found/);
});

// ---------------------------------------------------------------------------------------------
// instr-pin

test("instr-post-actions pin and unpin put a post at the top of everyone's feed and back, a no-op the second time", async () => {
  const dry = counts();
  const preview = await run("pin", "34", "--dry-run", "--json");
  assert.equal(preview.code, 0, preview.stdout);
  // The feed names the post: a wrong number shows before anything is sent.
  assert.deepEqual(delta(dry), { [FEED]: 1 });
  assert.match((preview.json() as { target: string }).target, /^@34 "[^"]+" in class kpaclass00001 \(TEST 501\)$/);
  assert.deepEqual(sentBody(preview), { cid: "<id of @34, read when sent>" });
  const start = counts();
  const result = await run("pin", "34", "--json");
  assert.equal(result.code, 0, result.stdout);
  assert.deepEqual(delta(start), { [PAGE]: 1, [FEED]: 1, [GET]: 1, [PIN]: 1 });
  assert.deepEqual(lastParams(PIN), { cid: ID(34) });
  const row = changed(result.json()).pinned;
  assert.equal(row?.before, "no");
  assert.equal(row?.after, "yes: at the top of everyone's feed");
  assert.equal(postOf(34).is_pinned, true);
  const again = counts();
  const noop = await run("pin", "34");
  assert.equal(noop.code, 0, noop.stdout);
  assert.match(noop.stdout, /@34 is already pinned/);
  assert.deepEqual(delta(again), { [PAGE]: 1, [FEED]: 1, [GET]: 1 });
  const undo = await run("unpin", "34", "--json");
  assert.equal(undo.code, 0, undo.stdout);
  assert.equal(changed(undo.json()).pinned?.after, "no");
  assert.deepEqual(lastParams(UNPIN), { cid: ID(34) });
  assert.equal(postOf(34).is_pinned, false);
  assert.match(undo.stdout, /instr-post-actions pin 34 --class kpaclass00001/);
});

test("instr-post-actions pin asks the site about a student's own post and shows its answer, and refuses somebody else's post and a deleted one", async () => {
  const student = await run("pin", "52", "--class", STUDENT_CLASS);
  assert.equal(student.code, 1, student.stdout);
  assert.match(said(student), /Pinning somebody else's post is an instructor's/);
  assert.equal(world.fake.sent(PIN).filter((r) => (r.body as Dict).params.cid === ID(52)).length, 0);
  // The site's refusal is the answer the user sees, in its own words.
  world.fake.override(PIN, rpcError("Only instructors can pin <posts> & notes"), 1);
  const refused = await run("pin", "51", "--class", STUDENT_CLASS);
  assert.equal(refused.code, 1, refused.stdout);
  assert.match(said(refused), /Only instructors can pin <posts> & notes/);
  assert.deepEqual(lastParams(PIN), { cid: ID(51) });
  // And when it takes it, the post is pinned.
  const taken = await run("pin", "51", "--class", STUDENT_CLASS, "--json");
  assert.equal(taken.code, 0, taken.stdout);
  assert.equal(changed(taken.json()).pinned?.after, "yes: at the top of everyone's feed");
  assert.equal((await run("unpin", "51", "--class", STUDENT_CLASS)).code, 0);
  const deleted = await run("pin", "36");
  assert.equal(deleted.code, 1, deleted.stdout);
  assert.match(deleted.stdout, /was deleted/);
  assert.equal(world.fake.sent(PIN).filter((r) => (r.body as Dict).params.cid === ID(36)).length, 0);
});

// ---------------------------------------------------------------------------------------------
// instr-reading-list-add

test("instr-post-actions reading-list adds a question to the reading list with its text, folders and audience as they are, and --remove takes it off", async () => {
  const start = counts();
  const result = await run("reading-list", "33", "--until", `${YEAR}-01-15 09:30`, "--read-to-post", "--json");
  assert.equal(result.code, 0, result.stdout);
  assert.deepEqual(delta(start), { [PAGE]: 1, [FEED]: 1, [GET]: 1, [UPDATE]: 1 });
  assert.deepEqual(lastParams(UPDATE), {
    cid: ID(33),
    type: "question",
    subject: "Sample answered question",
    content: "<md>Which test applies?</md>",
    anonymous: "no",
    editor: "md",
    revision: 1,
    must_read: true,
    config: {},
    folders: ["hw1"],
    visibility: "all",
    must_read_to_post: true,
    must_read_expire: Date.parse(`${YEAR}-01-15T09:30:00Z`),
  });
  const rows = changed(result.json());
  assert.equal(rows.reading_list?.before, "no");
  assert.equal(rows.reading_list?.after, `yes ("Added to reading list (required)"), removed at ${YEAR}-01-15 09:30 UTC`);
  assert.equal(rows.required_to_post?.after, "yes: students must read it before they can post");
  assert.match(result.stdout, /@33 is read \(saving an edit marks a post read, as on the page\)/);
  // The same options again: nothing is sent.
  const again = counts();
  const noop = await run("reading-list", "33", "--until", `${YEAR}-01-15 09:30`, "--read-to-post");
  assert.equal(noop.code, 0, noop.stdout);
  assert.match(noop.stdout, /@33 is already on the reading list with these options/);
  assert.deepEqual(delta(again), { [PAGE]: 1, [FEED]: 1, [GET]: 1 });
  // Off again: the edit without the reading list.
  const off = await run("reading-list", "33", "--remove", "--json");
  assert.equal(off.code, 0, off.stdout);
  assert.equal(lastParams(UPDATE).must_read, false);
  assert.equal(lastParams(UPDATE).must_read_reset, undefined);
  assert.equal(lastParams(UPDATE).revision, 2);
  assert.equal(changed(off.json()).reading_list?.after, "no");
  assert.equal((postOf(33).config as Dict).must_read, undefined);
});

test("instr-post-actions reading-list keeps a private post private and a group post in its group", async () => {
  const privateOne = await run("reading-list", "37", "--json");
  assert.equal(privateOne.code, 0, privateOne.stdout);
  // The recipients as they are, with the account added (the page's edit does so), removed manually.
  assert.equal(lastParams(UPDATE).visibility, `instr_${CLASS},${STUDENT},${ME}`);
  assert.equal(lastParams(UPDATE).must_read_reset, true);
  assert.equal(lastParams(UPDATE).editor, "rte");
  assert.equal(changed(privateOne.json()).reading_list?.after, 'yes ("Added to reading list"), removed manually');
  const groupOne = await run("reading-list", "38");
  assert.equal(groupOne.code, 0, groupOne.stdout);
  assert.equal(lastParams(UPDATE).visibility, GROUP);
  assert.deepEqual(lastParams(UPDATE).folders, ["hw1", "Sample Group A"]);
});

test("instr-post-actions reading-list refuses a class with the reading list off, a poll, and --remove with options", async () => {
  // The class's setting is known from its page: the post is not read.
  const start = counts();
  const off = await run("reading-list", "41", "--class", PLAIN);
  assert.equal(off.code, 1, off.stdout);
  assert.match(said(off), /class kpaclass00002 has the reading list turned off, so the post menu offers no "Add to Reading List"/);
  assert.deepEqual(delta(start), { [PAGE_PLAIN]: 1, [FEED]: 1 });
  const poll = await run("reading-list", "34");
  assert.equal(poll.code, 1, poll.stdout);
  assert.match(poll.stdout, /@34 is a poll: the page offers the reading list for questions and notes only/);
  const both = await run("reading-list", "33", "--remove", "--read-to-post");
  assert.equal(both.code, 2, both.stdout);
  assert.match(both.stdout, /--until and --read-to-post are options of the reading list/);
  const past = await run("reading-list", "33", "--until", "2020-01-01 09:00");
  assert.equal(past.code, 2, past.stdout);
  assert.match(past.stdout, /is not in the future/);
});

// ---------------------------------------------------------------------------------------------
// instr-timer

test("instr-post-actions timer sets the class's default length, changes it, and turns it off", async () => {
  const start = counts();
  const result = await run("timer", "31", "--json");
  assert.equal(result.code, 0, result.stdout);
  // The question, the timer, the question again (the site answers "OK").
  assert.deepEqual(delta(start), { [PAGE]: 1, [FEED]: 1, [GET]: 2, [TIMER]: 1 });
  // The class's default length (Timer Delays: 2 hours) is what "Set timer" sends.
  assert.deepEqual(lastParams(TIMER), { cid: ID(31), delay: 4 });
  const rows = changed(result.json());
  assert.equal(rows.timer?.before, 'none (the instructors\' answer box shows "Set timer")');
  assert.match(rows.timer?.after, /^Timer set by Sample Instructor will expire \d{4}-\d{2}-\d{2} \d{2}:\d{2} UTC$/);
  assert.equal(rows.timer_length?.after, "2 hours");
  const shorter = await run("timer", "31", "--length", "30m", "--json");
  assert.equal(shorter.code, 0, shorter.stdout);
  assert.deepEqual(lastParams(TIMER), { cid: ID(31), delay: 1 });
  assert.equal(changed(shorter.json()).timer_length?.after, "30 minutes");
  const same = await run("timer", "31", "--length", "30m");
  assert.equal(same.code, 0, same.stdout);
  assert.match(same.stdout, /the timer of @31 is already 30 minutes/);
  const off = await run("timer", "31", "--length", "off", "--json");
  assert.equal(off.code, 0, off.stdout);
  assert.deepEqual(lastParams(TIMER), { cid: ID(31), delay: false });
  assert.equal(changed(off.json()).timer?.after, 'none (the instructors\' answer box shows "Set timer")');
  const noop = await run("timer", "31", "--length", "off");
  assert.equal(noop.code, 0, noop.stdout);
  assert.match(noop.stdout, /@31 has no timer/);
});

test("instr-post-actions timer refuses a question with an instructors' answer, a class with Timer Delays off, and a note", async () => {
  const answered = await run("timer", "33");
  assert.equal(answered.code, 1, answered.stdout);
  assert.match(answered.stdout, /@33 has an instructors' answer: the page offers the timer only in the empty instructors' answer box/);
  const off = await run("timer", "41", "--class", PLAIN);
  assert.equal(off.code, 1, off.stdout);
  assert.match(off.stdout, /class kpaclass00002 has Timer Delays off \(Customize Q&A\)/);
  assert.match(off.stdout, /instr-qa-settings timer on --class kpaclass00002/);
  const note = await run("timer", "32", "--mark-read");
  assert.equal(note.code, 1, note.stdout);
  assert.match(note.stdout, /@32 is a note: the answer timer is a question's/);
  // --mark-read read the note as the page does: it is read now; put its mark back for the other tests.
  site.unread.add(ID(32));
});

// ---------------------------------------------------------------------------------------------
// instr-lock

test("instr-post-actions lock locks a post now or at a time and unlocks it where the class has post locks", async () => {
  const dry = await run("lock", "41", "--at", `${YEAR}-01-15 09:30`, "--class", PLAIN, "--dry-run", "--json");
  assert.equal(dry.code, 0, dry.stdout);
  assert.deepEqual(sentBody(dry), { cid: "<id of @41, read when sent>", key: "locked", val: { date: `01/15/${YEAR}`, time: "09:30 am", i: Date.parse(`${YEAR}-01-15T09:30:00Z`) } });
  const start = counts();
  const now = await run("lock", "41", "--class", PLAIN, "--json");
  assert.equal(now.code, 0, now.stdout);
  assert.deepEqual(delta(start), { [PAGE_PLAIN]: 1, [FEED]: 1, [GET]: 2, [LOCK]: 1 });
  assert.deepEqual(lastParams(LOCK), { cid: ID(41), key: "locked", val: true });
  assert.equal(changed(now.json()).locked?.after, 'yes ("Unlock this post now")');
  const later = await run("lock", "41", "--at", `${YEAR}-01-15 21:00`, "--class", PLAIN, "--json");
  assert.equal(later.code, 0, later.stdout);
  assert.deepEqual(lastParams(LOCK).val, { date: `01/15/${YEAR}`, time: "09:00 pm", i: Date.parse(`${YEAR}-01-15T21:00:00Z`) });
  assert.equal(changed(later.json()).locked?.after, `from ${YEAR}-01-15 21:00 UTC (scheduled)`);
  const unlock = await run("lock", "41", "--off", "--class", PLAIN, "--json");
  assert.equal(unlock.code, 0, unlock.stdout);
  assert.equal(lastParams(LOCK).val, false);
  assert.equal(changed(unlock.json()).locked?.after, "no");
  const noop = await run("lock", "41", "--off", "--class", PLAIN);
  assert.equal(noop.code, 0, noop.stdout);
  assert.match(noop.stdout, /@41 is already unlocked/);
});

test("instr-post-actions lock refuses a class without post locks with the page's notice", async () => {
  const start = counts();
  const result = await run("lock", "31");
  assert.equal(result.code, 1, result.stdout);
  assert.match(result.stdout, /class kpaclass00001 has no post locks: You will need to upgrade to our paid version to access premium features, including post locking capabilities\./);
  assert.equal(delta(start)[LOCK], undefined);
  const both = await run("lock", "31", "--off", "--at", `${YEAR}-01-15 09:30`);
  assert.equal(both.code, 2, both.stdout);
  assert.match(both.stdout, /--at schedules a lock: it does not go with --off/);
  const half = await run("lock", "31", "--at", `${YEAR}-01-15 09:15`);
  assert.equal(half.code, 2, half.stdout);
  assert.match(half.stdout, /whole and half hours only/);
});

// ---------------------------------------------------------------------------------------------
// instr-ban-console

test("instr-post-actions ban bans the author of a student's contribution for a week and lifts it; an instructor's is refused", async () => {
  const start = counts();
  const result = await run("ban", "31", "--entry", "0", "--days", "7", "--json");
  assert.equal(result.code, 0, result.stdout);
  assert.deepEqual(delta(start), { [PAGE]: 1, [FEED]: 1, [GET]: 1, [BAN]: 1 });
  assert.deepEqual(lastParams(BAN), { cid: ID(31), idx: 0, days: 7 });
  const out = result.json();
  assert.match(out.target, /^entry 0 of @31 "Sample student question" in class kpaclass00001 \(TEST 501\): Sample Student asked a question \(visibility: all\)$/);
  const week = new Date(Date.now() + 7 * 86400_000).toISOString().slice(0, 10);
  assert.match(changed(out).banned?.after, new RegExp(`^yes, until ${week} \\d{2}:\\d{2} UTC$`));
  assert.match(result.stdout, /instr-post-actions ban 31 --entry 0 --lift --class kpaclass00001/);
  const indefinitely = await run("ban", "31", "--entry", "2", "--days", "indefinitely");
  assert.equal(indefinitely.code, 0, indefinitely.stdout);
  assert.deepEqual(lastParams(BAN), { cid: ID(31), idx: 2, days: 36525 });
  const lift = await run("ban", "31", "--entry", "0", "--lift", "--json");
  assert.equal(lift.code, 0, lift.stdout);
  assert.deepEqual(lastParams(BAN), { cid: ID(31), idx: 0, days: 0 });
  assert.equal(changed(lift.json()).banned?.after, "no (lifted)");
  const instructor = await run("ban", "33", "--entry", "0", "--days", "1");
  assert.equal(instructor.code, 1, instructor.stdout);
  assert.match(said(instructor), /entry 0 of @33 is by Sample Instructor \(professor\), an instructor of the class: "Cannot ban instructor"/);
  assert.equal(site.bans.length, 3);
});

test("instr-post-actions ban needs an entry the post has and one duration, and a post whose history is shown", async () => {
  const noEntry = await run("ban", "31", "--days", "1");
  assert.equal(noEntry.code, 2, noEntry.stdout);
  assert.match(noEntry.stdout, /say which contribution: --entry <n>/);
  const both = await run("ban", "31", "--entry", "0", "--days", "1", "--lift");
  assert.equal(both.code, 2, both.stdout);
  const far = await run("ban", "31", "--entry", "9", "--days", "1");
  assert.equal(far.code, 1, far.stdout);
  assert.match(far.stdout, /@31 has 4 entries in its history \(0 to 3\), not 9/);
  const hidden = await run("ban", "32", "--entry", "0", "--days", "1");
  assert.equal(hidden.code, 1, hidden.stdout);
  assert.match(hidden.stdout, /@32 has its history hidden, so the page draws no User Ban Console/);
  assert.equal(site.unread.has(ID(32)), true);
});

// ---------------------------------------------------------------------------------------------
// instr-clone-post

test("instr-post-actions copy copies a post to another class the account teaches as a private post; another class is refused", async () => {
  const start = counts();
  const result = await run("copy", "31", "--to", OTHER, "--json");
  assert.equal(result.code, 0, result.stdout);
  assert.deepEqual(delta(start), { [PAGE]: 1, [FEED]: 1, [GET]: 1, [CLONE]: 1 });
  assert.deepEqual(lastParams(CLONE), { content_id: ID(31), new_course_id: OTHER });
  const out = result.json();
  assert.equal(out.result, "copied @31 to TEST 504 [Spring 2027] as a private post: the site accepted the request");
  assert.equal(changed(out).copied_to?.sent, `TEST 504 [Spring 2027] (class ${OTHER}), as a private post`);
  assert.match(result.stdout, /The page says \\?"Copied to TEST 504 as a private post\.\\?"/);
  const inactive = await run("copy", "31", "--to", OLD);
  assert.equal(inactive.code, 1, inactive.stdout);
  assert.match(said(inactive), /class kpaclass00005 is not one of the classes the menu offers: TEST 502 \[Fall 2026\] \(kpaclass00002\), TEST 504 \[Spring 2027\] \(kpaclass00004\)/);
  const none = await run("copy", "31");
  assert.equal(none.code, 2, none.stdout);
  // The class by its course number, as wherever an id is accepted.
  const named = await run("copy", "31", "--to", "TEST 504", "--dry-run");
  assert.equal(named.code, 0, named.stdout);
  assert.match(named.stdout, new RegExp(OTHER));
  // A class whose account teaches no other class of its kind: the page draws no Copy to Another Class..., the post is not read.
  const before = counts();
  const lone = await run("copy", "61", "--to", OTHER, "--class", LONE);
  assert.equal(lone.code, 1, lone.stdout);
  assert.match(said(lone), /the account teaches no other active class of this kind, so the page draws no "Copy to Another Class…"/);
  assert.deepEqual(delta(before), { [PAGE_LONE]: 1, [FEED]: 1 });
  assert.equal(site.clones.length, 1);
});

// ---------------------------------------------------------------------------------------------
// instr-reset-answer

test("instr-post-actions reset-answer removes the students' answer of a question; a question without one is a no-op", async () => {
  const dry = await run("reset-answer", "31", "--dry-run");
  assert.equal(dry.code, 0, dry.stdout);
  assert.match(dry.stdout, /cannot be undone/);
  const start = counts();
  const result = await run("reset-answer", "31", "--json");
  assert.equal(result.code, 0, result.stdout);
  assert.deepEqual(delta(start), { [PAGE]: 1, [FEED]: 1, [GET]: 2, [RESET]: 1 });
  // The page sends the question's id.
  assert.deepEqual(lastParams(RESET), { cid: ID(31) });
  const row = changed(result.json()).students_answer;
  assert.equal(row?.before, "2 version(s): Square the deviations, take the mean.");
  assert.equal(row?.after, "none");
  const noop = await run("reset-answer", "31");
  assert.equal(noop.code, 0, noop.stdout);
  assert.match(noop.stdout, /@31 has no students' answer/);
  const note = await run("reset-answer", "34");
  assert.equal(note.code, 1, note.stdout);
  assert.match(note.stdout, /@34 is a poll: the students' answer is a question's/);
});

// ---------------------------------------------------------------------------------------------
// instr-endorse

test("instr-post-actions endorse and unendorse a question and its answer as an instructor", async () => {
  const start = counts();
  const result = await run("endorse", "33", "--json");
  assert.equal(result.code, 0, result.stdout);
  assert.deepEqual(delta(start), { [PAGE]: 1, [FEED]: 1, [GET]: 2, [ENDORSE]: 1 });
  assert.deepEqual(lastParams(ENDORSE), { cid: ID(33), type: "tag_good" });
  const rows = changed(result.json());
  assert.equal(rows.endorsed_by_you?.after, "yes");
  assert.equal(rows.badge?.before, "none");
  assert.equal(rows.badge?.after, "Endorsed by Instructor (Sample Instructor)");
  assert.equal(rows.endorsements?.after, "2");
  assert.match(said(result), /the "good question" button; it now reads "undo good question"/);
  const noop = await run("endorse", "33");
  assert.equal(noop.code, 0, noop.stdout);
  assert.match(noop.stdout, /@33 is already endorsed by this account/);
  const back = await run("unendorse", "33", "--json");
  assert.equal(back.code, 0, back.stdout);
  assert.deepEqual(lastParams(UNENDORSE), { cid: ID(33), type: "tag_good" });
  assert.equal(changed(back.json()).badge?.after, "none");
  // The instructors' answer: tag_endorse on the answer's id; another instructor's endorsement shows first.
  const answerOne = await run("endorse", "33", "--answer", "instructors", "--json");
  assert.equal(answerOne.code, 0, answerOne.stdout);
  assert.deepEqual(lastParams(ENDORSE), { cid: `${ID(33)}i`, type: "tag_endorse" });
  assert.equal(changed(answerOne.json()).badge?.before, "~ Endorsed by Instructor (another instructor)");
  assert.equal(changed(answerOne.json()).badge?.after, "~ Endorsed by Instructor (Sample Instructor)");
  const undo = await run("unendorse", "33", "--answer", "instructors");
  assert.equal(undo.code, 0, undo.stdout);
  const missing = await run("endorse", "34", "--answer", "students");
  assert.equal(missing.code, 1, missing.stdout);
  assert.match(missing.stdout, /@34 is a poll: only a question has answers/);
});

// ---------------------------------------------------------------------------------------------
// instr-student-feed

test("instr-post-actions student-feed lists the feed as a student sees it, without private and group posts", async () => {
  const start = counts();
  const result = await run("student-feed", "--json");
  assert.equal(result.code, 0, result.stdout);
  assert.deepEqual(delta(start), { [PAGE]: 1, [FEED]: 1 });
  assert.deepEqual(lastParams(FEED), { nid: CLASS, student_view: true, sort: "date_desc", offset: 0, limit: 30 });
  const out = result.json();
  assert.match(out.view, /^the student feed of class kpaclass00001 \(Display student feed: on\)/);
  const posts = out.posts.map((row: Dict) => row.id);
  assert.ok(!posts.includes("@37") && !posts.includes("@38") && !posts.includes("@36"), posts.join(","));
  assert.ok(posts.includes("@31") && posts.includes("@39"), posts.join(","));
  const q31 = out.posts.find((row: Dict) => row.id === "@31");
  assert.match(q31.marks, /students' answer|unresolved followup/);
  assert.match(out.tabs, /feed list --class kpaclass00001/);
  assert.equal(out.open, "`pz-axi post-read view <id> --class kpaclass00001`");
});

test("instr-post-actions student-feed says when the student feed is empty, and refuses a student's class", async () => {
  const empty = await run("student-feed", "--class", OTHER);
  assert.equal(empty.code, 0, empty.stdout);
  assert.match(empty.stdout, /0 posts in the student feed of class kpaclass00004/);
  const student = await run("student-feed", "--class", STUDENT_CLASS);
  assert.equal(student.code, 1, student.stdout);
  assert.match(said(student), /Display student feed \(a feed option for instructors\) is an instructor's/);
});

// ---------------------------------------------------------------------------------------------
// instr-delete-post (last: it deletes posts the tests above read)

test("instr-post-actions delete deletes any post from everyone's feed; a deleted post is a no-op", async () => {
  const dry = await run("delete", "41", "--class", PLAIN, "--dry-run", "--json");
  assert.equal(dry.code, 0, dry.stdout);
  assert.deepEqual(sentBody(dry), { cid: "<id of @41, read when sent>" });
  const start = counts();
  const result = await run("delete", "41", "--class", PLAIN, "--json");
  assert.equal(result.code, 0, result.stdout);
  // The class page, the post (its id), the delete.
  assert.deepEqual(delta(start), { [PAGE_PLAIN]: 1, [GET]: 1, [DELETE]: 1 });
  assert.deepEqual(lastParams(DELETE), { cid: ID(41) });
  const row = changed(result.json()).post;
  assert.equal(row?.before, "active");
  assert.equal(row?.after, "deleted");
  assert.equal(postOf(41).status, "deleted");
  const again = await run("delete", "41", "--class", PLAIN);
  assert.equal(again.code, 0, again.stdout);
  assert.match(again.stdout, /@41 is already deleted/);
  const student = await run("delete", "41", "--class", STUDENT_CLASS);
  assert.equal(student.code, 1, student.stdout);
  assert.match(student.stdout, /post-write delete 41 --class kpaclass00003/);
});
