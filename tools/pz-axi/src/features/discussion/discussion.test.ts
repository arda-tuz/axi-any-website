import assert from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { openWorld, type TestWorld } from "../../../test/e2e/harness.ts";
import { INACTIVE_CLASS, ME, STUDENT_CLASS, TEACHING_CLASS, type DiscussionState } from "./fake.ts";

/**
 * End-to-end tests of `pz-axi discussion`: the CLI runs as a subprocess against the fake Piazza of
 * fake.ts, and the tests read what an agent reads. The tests share one fake site and run in order:
 * a later test sees what an earlier one wrote. parity.md names them by title.
 */
let world: TestWorld;
let site: DiscussionState;

const GET = "content.get";
const FEED = "network.get_my_feed-drafts";
const MARK_UNREAD = "content.mark_unread";
const ANSWER = "discussion.content.answer";
const EDIT = "discussion.content.edit";
const CANCEL = "discussion.content.cancel_edit";
const CREATE = "discussion.content.create";
const UPDATE = "discussion.content.update";
const RESOLVE = "discussion.content.mark_resolved";
const DELETE = "discussion.content.delete";
const DRAFT = "discussion.content.auto_save";
const UPLOAD = "generic.upload_paste_file";
const IDS = [GET, FEED, MARK_UNREAD, ANSWER, EDIT, CANCEL, CREATE, UPDATE, RESOLVE, DELETE, DRAFT, UPLOAD];

before(async () => {
  world = await openWorld();
  site = world.stateOf<DiscussionState>("discussion");
  await world.signIn();
});

after(async () => {
  // Close first: an assertion that fails before `close()` would leave the fake's servers open.
  const unmatched = world.fake.unmatched.map((r) => `${r.method} ${r.path}`);
  const problems = [...world.fake.problems];
  await world.close();
  assert.deepEqual(unmatched, []);
  assert.deepEqual(problems, []);
});

type Dict = Record<string, unknown>;

const counts = (): Record<string, number> => Object.fromEntries(IDS.map((id) => [id, world.fake.sent(id).length]));
const delta = (start: Record<string, number>): Record<string, number> => Object.fromEntries(Object.entries(counts()).map(([id, n]) => [id, n - (start[id] ?? 0)]).filter(([, n]) => n !== 0));
const lastParams = (id: string): Dict => ((world.fake.sent(id).at(-1)?.body as { params: Dict } | undefined)?.params ?? {}) as Dict;
const post = (nid: string, nr: number): Dict => site.classes[nid]?.posts.find((one) => one.nr === nr) as Dict;
const kids = (item: Dict): Dict[] => (item.children as Dict[] | undefined) ?? [];
const slot = (nid: string, nr: number, type: string): Dict => kids(post(nid, nr)).find((child) => child.type === type) as Dict;
const followups = (nid: string, nr: number): Dict[] => kids(post(nid, nr)).filter((child) => child.type === "followup");
const unread = (nid: string): string[] => [...(site.classes[nid]?.unread ?? [])];

const run = async (args: string[]) => {
  const result = await world.run(["discussion", ...args, "--json"]);
  return { code: result.code, out: result.json() as Record<string, any>, stdout: result.stdout };
};

test("discussion answer saves a new version of the students' answer on the version it read, writes a first one, and the same text again is a no-op, in 3 requests", async () => {
  let start = counts();
  const done = await run(["answer", "31", "--body", "Edited by the tool.", "--class", STUDENT_CLASS]);
  assert.equal(done.code, 0, done.stdout);
  assert.equal(done.out.result, "saved a new version of the students' answer of @31");
  assert.equal(done.out.target, `the students' answer of @31 "Sample question with a discussion" in class ${STUDENT_CLASS} (SAMPLE 101)`);
  assert.equal(done.out.outcome, "applied");
  assert.deepEqual(done.out.changed, [
    { what: "text", before: "The students' answer, second version.", after: "Edited by the tool." },
    { what: "version", before: "2", after: "3" },
  ]);
  assert.match(done.out.as_of, /from the site's answer to the request/);
  // The feed (for the read state), the post, the save: the answer keeps its rich text editor and is saved on version 2.
  assert.deepEqual(delta(start), { [FEED]: 1, [GET]: 1, [ANSWER]: 1 });
  assert.deepEqual(lastParams(ANSWER), { anonymous: "no", cid: "kfakedq0031", content: "Edited by the tool.", revision: 2, type: "s_answer", editor: "rte" });
  assert.equal(slot(STUDENT_CLASS, 31, "s_answer").history_size, 3);

  start = counts();
  const again = await run(["answer", "@31", "--body", "Edited by the tool.", "--class", STUDENT_CLASS]);
  assert.equal(again.out.outcome, "no-op", again.stdout);
  assert.equal(again.out.result, "the students' answer of @31 already reads so (no-op)");
  assert.deepEqual(delta(start), { [FEED]: 1, [GET]: 1 }, "nothing sent for a no-op");

  // An empty slot: the first answer, version 0, Markdown by default.
  const first = await run(["answer", "32", "--body", "The first students' answer.", "--anonymous", "stud", "--class", STUDENT_CLASS]);
  assert.equal(first.out.result, "wrote the students' answer of @32", first.stdout);
  assert.deepEqual(first.out.changed, [
    { what: "text", before: "(none: nobody has written it yet)", after: "The first students' answer." },
    { what: "version", before: "0", after: "1" },
  ]);
  assert.deepEqual(lastParams(ANSWER), { anonymous: "stud", cid: "kfakedq0032", content: "<md>The first students' answer.</md>", revision: 0, type: "s_answer", editor: "md" });
});

test("discussion answer says what the site refused: a version saved meanwhile, the professor's students' answer, an empty text, a note", async () => {
  // Someone saves the answer between the read and the save: the site answers {bad} and keeps its text.
  site.saveAfterRead = "kfakedq031s";
  const stale = await run(["answer", "31", "--body", "A late edit.", "--class", STUDENT_CLASS]);
  assert.equal(stale.code, 1, stale.stdout);
  assert.equal(stale.out.code, "PZ_ERROR");
  assert.equal(stale.out.error, "the students' answer of @31 was saved by someone else while this edit was being written (it has 4 versions now): the site kept it as it is and saved nothing");
  assert.match(stale.out.retry, /^yes/);
  assert.match(stale.out.help[0], /post-read view 31 --class kfakedisc0001/);
  assert.equal(slot(STUDENT_CLASS, 31, "s_answer").history_size, 4);

  // The professor may not write the students' answer (seen live); the instructors' answer is --instructors.
  const refused = await run(["answer", "7", "--body", "deneme", "--class", TEACHING_CLASS]);
  assert.equal(refused.code, 1, refused.stdout);
  assert.equal(refused.out.code, "PZ_ERROR");
  assert.equal(refused.out.error, "Piazza refused the students' answer: No permission");
  assert.match(refused.out.help[0], /the same command with --instructors/);
  const instructors = await run(["answer", "7", "--instructors", "--body", "The instructors' answer, edited.", "--class", TEACHING_CLASS]);
  assert.equal(instructors.out.result, "saved a new version of the instructors' answer of @7", instructors.stdout);
  assert.equal(lastParams(ANSWER).type, "i_answer");
  assert.equal(lastParams(ANSWER).revision, 1);

  const start = counts();
  const empty = await run(["answer", "31", "--body", "  ", "--class", STUDENT_CLASS]);
  assert.equal(empty.code, 2, empty.stdout);
  assert.equal(empty.out.code, "VALIDATION_ERROR");
  assert.match(empty.out.error, /^Answer cannot be empty! \(the page's alert\)/);
  assert.deepEqual(delta(start), {});

  // A note has no answers; the unread note stays unread (read, then marked unread again).
  const note = await run(["answer", "33", "--body", "x", "--class", STUDENT_CLASS]);
  assert.equal(note.code, 1, note.stdout);
  assert.equal(note.out.error, "@33 is a note: only a question has answers");
  assert.deepEqual(unread(STUDENT_CLASS), ["kfakedq0033"]);
});

test("discussion answer --instructors writes a question's first instructors' answer, says that its timer no longer shows, saves a new version, and refuses a poll and an empty text", async () => {
  const at = ["--instructors", "--class", TEACHING_CLASS];
  const first = await run(["answer", "8", "--body", "Sample **answer**.", ...at]);
  assert.equal(first.out.result, "wrote the instructors' answer of @8", first.stdout);
  assert.match(first.out.help.join("\n"), /@8 had an answer timer \(it expires 2030-01-01 00:00 UTC\): the page shows the timer only while the instructors' answer box is empty/);
  const next = await run(["answer", "8", "--body", "Sample answer, edited.", ...at]);
  assert.equal(next.out.result, "saved a new version of the instructors' answer of @8", next.stdout);
  assert.doesNotMatch(next.stdout, /answer timer/);
  assert.deepEqual(world.fake.sent(ANSWER).slice(-2).map((r) => (r.body as { params: Record<string, unknown> }).params), [
    { anonymous: "no", cid: "kfakedq0208", content: "<md>Sample **answer**.</md>", revision: 0, type: "i_answer", editor: "md" },
    { anonymous: "no", cid: "kfakedq0208", content: "<md>Sample answer, edited.</md>", revision: 1, type: "i_answer", editor: "md" },
  ]);
  const poll = await run(["answer", "9", "--body", "x", ...at]);
  assert.match(poll.stdout, /@9 is a poll/);
  const empty = await run(["answer", "8", "--body", "  ", ...at]);
  assert.match(empty.stdout, /Answer cannot be empty!/);
});

test("discussion refuses an instructors' answer and an instructors-only followup in a class the account does not teach, before the post is read", async () => {
  const start = counts();
  const answer = await run(["answer", "33", "--instructors", "--body", "x", "--class", STUDENT_CLASS]);
  assert.equal(answer.out.code, "FORBIDDEN", answer.stdout);
  assert.equal(answer.out.error, `the instructors' answer is an instructor's: the account is a student of class ${STUDENT_CLASS}`);
  const followup = await run(["followup", "33", "--instructors-only", "--body", "x", "--class", STUDENT_CLASS]);
  assert.equal(followup.out.code, "FORBIDDEN", followup.stdout);
  assert.deepEqual(delta(start), {});
});

test("discussion answer-edit opens the answer editor with what the page shows there, and --cancel closes it", async () => {
  let start = counts();
  const opened = await run(["answer-edit", "31", "--class", STUDENT_CLASS]);
  assert.equal(opened.code, 0, opened.stdout);
  assert.equal(opened.out.result, "opened the editor of the students' answer of @31");
  assert.equal(opened.out.target, `the editor of the students' answer of @31 "Sample question with a discussion" in class ${STUDENT_CLASS} (SAMPLE 101)`);
  assert.equal(opened.out.changed[0].after, "open: other users see that this account is editing it");
  assert.match(opened.out.changed[1].after, /^kfakedqedt\d{4}$/);
  assert.deepEqual(opened.out.editor_opens_with, {
    text: "Someone else's newer text.",
    version: "4",
    updated: "2026-12-21 15:00 UTC",
    editor: "rich text editor (rte)",
    saved_draft: "none",
    others_editing: "∼ 1 other user is editing this right now. ∼",
    read_state: "@31 is read",
  });
  assert.deepEqual(delta(start), { [FEED]: 1, [GET]: 1, [EDIT]: 1 });
  assert.deepEqual(lastParams(EDIT), { cid: "kfakedq0031", type: "s_answer" });
  assert.deepEqual(site.editing, [`${STUDENT_CLASS} kfakedq0031 s_answer`]);

  // An empty slot: the page's words of an answer nobody wrote yet, and the draft the site keeps for its editor.
  (post(STUDENT_CLASS, 32).drafts as Dict).i_answer = { editor: "md", created_at: "2026-12-20T10:00:00Z", body: "<md>An answer in the making.</md>" };
  const empty = await run(["answer-edit", "32", "--instructors", "--class", STUDENT_CLASS]);
  assert.equal(empty.out.editor_opens_with.text, "(empty: \"Where instructors collectively construct a single answer\")", empty.stdout);
  assert.equal(empty.out.editor_opens_with.saved_draft, "saved 2026-12-20 10:00 UTC: An answer in the making.");
  assert.equal(empty.out.editor_opens_with.others_editing, "no other user");
  delete (post(STUDENT_CLASS, 32).drafts as Dict).i_answer;

  start = counts();
  const closed = await run(["answer-edit", "31", "--cancel", "--class", STUDENT_CLASS]);
  assert.equal(closed.out.result, "closed the editor of the students' answer of @31", closed.stdout);
  assert.deepEqual(closed.out.changed, [{ what: "editor", after: "closed" }]);
  assert.deepEqual(delta(start), { [FEED]: 1, [CANCEL]: 1 });
  assert.deepEqual(lastParams(CANCEL), { nid: STUDENT_CLASS });
  assert.deepEqual(site.editing, []);

  // The students' answer nobody wrote yet, opened by the professor (the site lets it, as seen live).
  const students = await run(["answer-edit", "7", "--class", TEACHING_CLASS]);
  assert.deepEqual(students.out.editor_opens_with, {
    text: "(empty: \"Where students collectively construct a single answer\")",
    version: "0",
    editor: "the account's default editor (a new answer)",
    saved_draft: "none",
    others_editing: "no other user",
    read_state: "@7 is read",
  }, students.stdout);
  assert.deepEqual(lastParams(EDIT), { cid: "kfakedq0207", type: "s_answer" });
  assert.equal((await run(["answer-edit", "7", "--cancel", "--class", TEACHING_CLASS])).out.outcome, "applied");
  assert.deepEqual(site.editing, []);

  // The inactive class refuses to open an editor (as the real one does).
  const refused = await run(["answer-edit", "5", "--class", INACTIVE_CLASS]);
  assert.equal(refused.code, 1, refused.stdout);
  assert.equal(refused.out.error, "Piazza refused discussion-answer-edit: Class is no longer active");
});

test("discussion followup starts the next followup of a post in 3 requests, discards the post's followup draft, and an unread post is read afterwards as on the page", async () => {
  (post(STUDENT_CLASS, 31).drafts as Dict).followup = { editor: "md", created_at: "2026-12-20T10:00:00Z", body: "<md>an old draft</md>" };
  let start = counts();
  const done = await run(["followup", "31", "--body", "A new followup.", "--class", STUDENT_CLASS]);
  assert.equal(done.code, 0, done.stdout);
  assert.equal(done.out.result, "started followup @31_f3 on @31");
  assert.equal(done.out.target, `@31 "Sample question with a discussion" in class ${STUDENT_CLASS} (SAMPLE 101)`);
  assert.deepEqual(done.out.changed, [
    { what: "followup", after: "@31_f3" },
    { what: "text", after: "A new followup." },
    { what: "state", after: "Unresolved" },
    { what: "by", after: "you" },
    { what: "followup_draft", after: "discarded by the site (the draft of this box)" },
  ]);
  assert.deepEqual(delta(start), { [FEED]: 1, [GET]: 1, [CREATE]: 1 });
  assert.deepEqual(lastParams(CREATE), { nid: STUDENT_CLASS, cid: "kfakedq0031", type: "followup", subject: "<md>A new followup.</md>", content: "", anonymous: "no", editor: "md", config: {} });
  assert.equal(followups(STUDENT_CLASS, 31).length, 4);
  assert.deepEqual(post(STUDENT_CLASS, 31).drafts, {});
  assert.match(done.out.help[0], /discussion reply @31_f3 --body <text> --class kfakedisc0001/);

  // An unread post: read with its mark kept, then the followup marks it read (the site does that).
  start = counts();
  const onUnread = await run(["followup", "33", "--body", "On the unread note.", "--class", STUDENT_CLASS]);
  assert.equal(onUnread.out.result, "started followup @33_f2 on @33", onUnread.stdout);
  assert.deepEqual(delta(start), { [FEED]: 1, [MARK_UNREAD]: 2, [GET]: 1, [CREATE]: 1 });
  assert.equal(onUnread.out.help[2], "@33 was unread and is read now: the site marks a post read when a followup is saved on it, as on the page");
  assert.deepEqual(unread(STUDENT_CLASS), []);

  // Instructors only (offered to instructors), and a post without followups with an attached file.
  const only = await run(["followup", "7", "--instructors-only", "--body", "Only for instructors.", "--class", TEACHING_CLASS]);
  assert.equal(only.out.result, "started followup @7_if1 on @7", only.stdout);
  assert.equal(only.out.changed[2].after, "This followup discussion is only visible to Instructors");
  assert.deepEqual(lastParams(CREATE).config, { ionly: true });
  const dir = join(world.work, "files");
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, "deneme.txt"), "deneme\n");
  start = counts();
  const withFile = await run(["followup", "32", "--body", "With a file.", "--attach", join(dir, "deneme.txt"), "--class", STUDENT_CLASS]);
  assert.equal(withFile.out.result, "started followup @32_f1 on @32", withFile.stdout);
  assert.deepEqual(delta(start), { [FEED]: 1, [GET]: 1, [UPLOAD]: 1, [CREATE]: 1 });
  assert.deepEqual(lastParams(UPLOAD), { file: Buffer.from("deneme\n").toString("base64"), type: "text/plain", name: "deneme.txt", nid: STUDENT_CLASS });
  assert.equal(lastParams(CREATE).subject, `<md>With a file.\n\n[deneme.txt](/redirect/s3?bucket=uploads&prefix=paste%2F${ME}%2F0f1e2d3c4b5a69788796a5b4c3d2e1f0%2Fdeneme.txt)</md>`);

  start = counts();
  const empty = await run(["followup", "31", "--body", "", "--class", STUDENT_CLASS]);
  assert.equal(empty.code, 2, empty.stdout);
  assert.match(empty.out.error, /^Followup cannot be empty! \(the page's alert\)/);
  // The inactive class: a read post is refused by the site; an unread one is not even read (its mark could not be put back).
  const refused = await run(["followup", "5", "--body", "deneme", "--class", INACTIVE_CLASS]);
  assert.equal(refused.code, 1, refused.stdout);
  assert.equal(refused.out.error, "Piazza refused discussion-create: Class is no longer active");
  const kept = await run(["followup", "6", "--body", "deneme", "--class", INACTIVE_CLASS]);
  assert.equal(kept.code, 1, kept.stdout);
  assert.equal(kept.out.error, "@6 is unread, and the site does not let this account mark posts unread in this class (\"Class is no longer active\"), so reading it would mark it read for good: nothing was sent");
  assert.match(kept.out.help[0], /--mark-read/);
  assert.deepEqual(delta(start), { [FEED]: 2, [GET]: 1, [CREATE]: 1, [MARK_UNREAD]: 1 });
  assert.deepEqual(unread(INACTIVE_CLASS), ["kfakedq0306"]);
});

test("discussion reply answers a followup as its next reply in 3 requests, and refuses a followup the post does not have", async () => {
  const start = counts();
  const done = await run(["reply", "@31_f1", "--body", "A reply.", "--class", STUDENT_CLASS]);
  assert.equal(done.code, 0, done.stdout);
  assert.equal(done.out.result, "replied to @31_f1 (reply 3)");
  assert.deepEqual(done.out.changed, [
    { what: "reply", after: "reply 3 of @31_f1" },
    { what: "text", after: "A reply." },
    { what: "by", after: "you" },
  ]);
  assert.deepEqual(delta(start), { [FEED]: 1, [GET]: 1, [CREATE]: 1 });
  assert.deepEqual(lastParams(CREATE), { nid: STUDENT_CLASS, cid: "kfakedq031a", type: "feedback", subject: "<md>A reply.</md>", anonymous: "no", editor: "md" });
  assert.match(done.out.help[0], /discussion edit @31_f1 --reply 3 --body <text>/);

  // A followup without replies, anonymous to classmates, given by its address.
  const first = await run(["reply", `https://piazza.com/class/${STUDENT_CLASS}/post/31_f2`, "--body", "The first reply.", "--anonymous", "stud", "--class", STUDENT_CLASS]);
  assert.equal(first.out.result, "replied to @31_f2 (reply 1)", first.stdout);
  assert.equal(first.out.changed[2].after, "you, anonymous to classmates");
  assert.equal(lastParams(CREATE).anonymous, "stud");

  const missing = await run(["reply", "@31_f9", "--body", "x", "--class", STUDENT_CLASS]);
  assert.equal(missing.code, 1, missing.stdout);
  assert.equal(missing.out.code, "NOT_FOUND");
  assert.equal(missing.out.error, "@31 has no followup @31_f9; it has @31_f1, @31_f2, @31_if1, @31_f3");
  const notFollowup = await run(["reply", "31", "--body", "x", "--class", STUDENT_CLASS]);
  assert.equal(notFollowup.code, 2, notFollowup.stdout);
  assert.match(notFollowup.out.error, /'31' is not a followup: give it as the page numbers it, @31_f1/);
  const empty = await run(["reply", "@31_f1", "--body-file", "/dev/null", "--class", STUDENT_CLASS]);
  assert.match(empty.out.error, /^Reply cannot be empty!/);
});

test("discussion edit replaces the text of a followup or a reply in its own editor, keeps an unread post unread, and the same text is a no-op", async () => {
  let start = counts();
  const done = await run(["edit", "@31_f2", "--body", "My followup, edited.", "--class", STUDENT_CLASS]);
  assert.equal(done.code, 0, done.stdout);
  assert.equal(done.out.result, "edited @31_f2");
  assert.deepEqual(done.out.changed, [{ what: "text", before: "My own followup.", after: "My followup, edited." }]);
  assert.deepEqual(delta(start), { [FEED]: 1, [GET]: 1, [UPDATE]: 1 });
  assert.deepEqual(lastParams(UPDATE), { cid: "kfakedq031b", subject: "<md>My followup, edited.</md>", editor: "md" });

  const replyEdit = await run(["edit", "@31_f1", "--reply", "2", "--body", "My reply, edited.", "--class", STUDENT_CLASS]);
  assert.equal(replyEdit.out.result, "edited reply 2 of @31_f1", replyEdit.stdout);
  assert.deepEqual(replyEdit.out.changed, [{ what: "text", before: "My reply.", after: "My reply, edited." }]);
  assert.equal(lastParams(UPDATE).cid, "kfakedq031q");
  // A rich text followup keeps its editor: the text goes as HTML.
  await run(["edit", "@31_f1", "--body", "<p>An <b>edited</b> followup.</p>", "--class", STUDENT_CLASS]);
  assert.deepEqual(lastParams(UPDATE), { cid: "kfakedq031a", subject: "<p>An <b>edited</b> followup.</p>", editor: "rte" });

  start = counts();
  const again = await run(["edit", "@31_f2", "--body", "My followup, edited.", "--class", STUDENT_CLASS]);
  assert.equal(again.out.result, "@31_f2 already reads so (no-op)", again.stdout);
  assert.equal(delta(start)[UPDATE], undefined);

  // An unread post stays unread: an edit does not mark it read, and the read is undone.
  site.classes[STUDENT_CLASS]?.unread.add("kfakedq0033");
  start = counts();
  const onUnread = await run(["edit", "@33_f1", "--body", "Edited on an unread note.", "--class", STUDENT_CLASS]);
  assert.equal(onUnread.out.outcome, "applied", onUnread.stdout);
  assert.deepEqual(delta(start), { [FEED]: 1, [MARK_UNREAD]: 2, [GET]: 1, [UPDATE]: 1 });
  assert.match(onUnread.out.help[0], /@33 is unread \(the tool marked it unread again after reading it\)/);
  assert.deepEqual(unread(STUDENT_CLASS), ["kfakedq0033"]);

  // An updated post is not read at all (its mark cannot be put back) unless --mark-read.
  start = counts();
  const changed = await run(["edit", "@34_f1", "--body", "x", "--class", STUDENT_CLASS]);
  assert.equal(changed.code, 1, changed.stdout);
  assert.match(changed.out.error, /^@34 is marked updated \(it changed since this account read it\)/);
  assert.deepEqual(delta(start), { [FEED]: 1 });
  const noReply = await run(["edit", "@31_f1", "--reply", "9", "--body", "x", "--class", STUDENT_CLASS]);
  assert.equal(noReply.out.error, "@31_f1 has 3 replies, so there is no reply 9", noReply.stdout);
});

test("discussion resolve and unresolve flip a followup's switch, a repeat is a no-op, and a followup only instructors see has no switch", async () => {
  let start = counts();
  const done = await run(["resolve", "@31_f1", "--class", STUDENT_CLASS]);
  assert.equal(done.code, 0, done.stdout);
  assert.equal(done.out.result, "marked @31_f1 resolved");
  assert.deepEqual(done.out.changed, [{ what: "state", before: "Unresolved", after: "Resolved" }]);
  assert.deepEqual(delta(start), { [FEED]: 1, [GET]: 1, [RESOLVE]: 1 });
  assert.deepEqual(lastParams(RESOLVE), { cid: "kfakedq031a", resolved: true });
  assert.match(done.out.help[0], /discussion unresolve @31_f1 --class kfakedisc0001/);

  start = counts();
  const again = await run(["resolve", "31_f1", "--class", STUDENT_CLASS]);
  assert.equal(again.out.result, "@31_f1 is already resolved (no-op)", again.stdout);
  assert.equal(delta(start)[RESOLVE], undefined);
  const back = await run(["unresolve", "@31_f1", "--class", STUDENT_CLASS]);
  assert.deepEqual(back.out.changed, [{ what: "state", before: "Resolved", after: "Unresolved" }], back.stdout);
  assert.equal(lastParams(RESOLVE).resolved, false);

  start = counts();
  const only = await run(["resolve", "@31_if1", "--class", STUDENT_CLASS]);
  assert.equal(only.code, 2, only.stdout);
  assert.equal(only.out.error, "@31_if1 is a followup only instructors see: the page shows \"This followup discussion is only visible to Instructors\" there, and no Resolved switch");
  assert.equal(delta(start)[RESOLVE], undefined);
  const none = await run(["resolve", "@32_f2", "--class", STUDENT_CLASS]);
  assert.equal(none.out.error, "@32 has no followup @32_f2; it has @32_f1", none.stdout);
});

test("discussion delete removes a reply or a followup with its replies, says what it deleted, and finds nothing to delete in a post without followups", async () => {
  let start = counts();
  const reply = await run(["delete", "@31_f1", "--reply", "3", "--class", STUDENT_CLASS]);
  assert.equal(reply.code, 0, reply.stdout);
  assert.equal(reply.out.result, "deleted reply 3 of @31_f1 (\"A reply.\")");
  assert.deepEqual(reply.out.changed, [{ what: "status", before: "there", after: "deleted" }]);
  assert.deepEqual(delta(start), { [FEED]: 1, [GET]: 1, [DELETE]: 1 });
  assert.match(String(lastParams(DELETE).cid), /^kfakedqrep\d{4}$/);
  assert.equal(kids(followups(STUDENT_CLASS, 31)[0] as Dict).length, 2);

  const followup = await run(["delete", "@7_f1", "--class", TEACHING_CLASS]);
  assert.equal(followup.out.result, "deleted @7_f1 (\"A student's followup.\", with its 1 reply)", followup.stdout);
  assert.deepEqual(lastParams(DELETE), { cid: "kfakedq207a" });
  const gone = await run(["delete", "@7_f1", "--class", TEACHING_CLASS]);
  assert.equal(gone.code, 1, gone.stdout);
  assert.equal(gone.out.error, "@7 has no followup @7_f1; it has @7_if1");
  // The instructors-only one too: then the post has no followups, and nothing is sent.
  assert.equal((await run(["delete", "@7_if1", "--class", TEACHING_CLASS])).out.result, "deleted @7_if1 (\"Only for instructors.\")");
  start = counts();
  const empty = await run(["delete", "@7_f1", "--class", TEACHING_CLASS]);
  assert.equal(empty.out.code, "NOT_FOUND", empty.stdout);
  assert.equal(empty.out.error, "@7 has no followup @7_f1; it has no followups");
  assert.deepEqual(delta(start), { [FEED]: 1, [GET]: 1 });
  start = counts();
  const none = await run(["delete", "@32_f1", "--reply", "1", "--class", STUDENT_CLASS]);
  assert.equal(none.out.error, "@32_f1 has 0 replies, so there is no reply 1", none.stdout);
  assert.equal(delta(start)[DELETE], undefined);
  const deleted = await run(["delete", "@35_f1", "--class", STUDENT_CLASS]);
  assert.equal(deleted.out.error, `@35 of class ${STUDENT_CLASS} was deleted`, deleted.stdout);
});

test("discussion draft saves and discards the draft of a new followup or reply where the page's editor finds it, and there is nothing to discard twice", async () => {
  let start = counts();
  const saved = await run(["draft", "31", "--body", "A followup in the making.", "--class", STUDENT_CLASS]);
  assert.equal(saved.code, 0, saved.stdout);
  assert.equal(saved.out.result, "saved the draft of a new followup on @31");
  assert.deepEqual(saved.out.changed, [{ what: "draft", before: "none", after: "saved: A followup in the making." }]);
  assert.deepEqual(delta(start), { [FEED]: 1, [GET]: 1, [DRAFT]: 1 });
  assert.deepEqual(lastParams(DRAFT), { network_id: STUDENT_CLASS, cid: "kfakedq0031", type: "followup", revision: 0, editor: "md", body: "<md>A followup in the making.</md>" });
  assert.match(saved.out.help[0], /discussion followup 31 --body <text>/);

  const replyDraft = await run(["draft", "@31_f1", "--body", "A reply in the making.", "--class", STUDENT_CLASS]);
  assert.equal(replyDraft.out.result, "saved the draft of a new reply to @31_f1", replyDraft.stdout);
  assert.deepEqual(lastParams(DRAFT), { network_id: STUDENT_CLASS, cid: "kfakedq031a", type: "feedback", revision: 0, editor: "md", body: "<md>A reply in the making.</md>" });
  assert.deepEqual(Object.keys(post(STUDENT_CLASS, 31).drafts as Dict), ["followup", "kfakedq031a_feedback"]);

  const discarded = await run(["draft", "31", "--discard", "--class", STUDENT_CLASS]);
  assert.deepEqual(discarded.out.changed, [{ what: "draft", before: "saved: A followup in the making.", after: "none" }], discarded.stdout);
  assert.equal(lastParams(DRAFT).body, null);
  start = counts();
  const twice = await run(["draft", "31", "--discard", "--class", STUDENT_CLASS]);
  assert.equal(twice.out.result, "there is no draft of a new followup on @31 (no-op)", twice.stdout);
  assert.equal(delta(start)[DRAFT], undefined);
  assert.equal((await run(["draft", "@31_f1", "--discard", "--class", STUDENT_CLASS])).out.outcome, "applied");
  assert.deepEqual(post(STUDENT_CLASS, 31).drafts, {});

  // The inactive class takes drafts (as the real one does); both --body and --discard is a usage error.
  assert.equal((await run(["draft", "5", "--body", "deneme", "--class", INACTIVE_CLASS])).out.outcome, "applied");
  const both = await run(["draft", "31", "--body", "x", "--discard", "--class", STUDENT_CLASS]);
  assert.equal(both.code, 2, both.stdout);
  assert.equal(both.out.error, "give --discard or --body, not both");
});

test("discussion draft keeps the draft of an answer and of an edit under the names the page's editors look for, with the version they start from", async () => {
  const drafts = () => post(STUDENT_CLASS, 31).drafts as Dict;
  const answer = await run(["draft", "31", "--answer", "students", "--body", "An answer in the making.", "--class", STUDENT_CLASS]);
  assert.equal(answer.out.outcome, "applied", answer.stdout);
  assert.equal(answer.out.result, "saved the draft of the students' answer of @31");
  const revision = lastParams(DRAFT).revision;
  assert.deepEqual(lastParams(DRAFT), { network_id: STUDENT_CLASS, cid: "kfakedq0031", type: "s_answer", revision, editor: "md", body: "<md>An answer in the making.</md>" });
  assert.match(answer.out.help[0], /discussion answer 31 --body <text>/);
  assert.match(answer.out.help[1], /discussion draft 31 --answer students --discard/);
  const followup = await run(["draft", "@31_f1", "--edit", "--body", "An edit in the making.", "--class", STUDENT_CLASS]);
  assert.equal(followup.out.result, "saved the draft of an edit of @31_f1", followup.stdout);
  const reply = await run(["draft", "@31_f1", "--edit", "--reply", "1", "--body", "Another.", "--class", STUDENT_CLASS]);
  assert.equal(reply.out.result, "saved the draft of an edit of reply 1 of @31_f1", reply.stdout);
  const whole = await run(["draft", "31", "--edit", "--body", "The post again.", "--class", STUDENT_CLASS]);
  assert.match(whole.out.help[0], /post-write edit 31 --body <text>/);
  assert.equal(lastParams(DRAFT).type, "self");
  assert.equal(Object.keys(drafts()).length, 4);
  assert.ok("s_answer" in drafts() && "self" in drafts() && "kfakedq031a" in drafts(), JSON.stringify(drafts()));
  for (const which of [["31", "--answer", "students"], ["@31_f1", "--edit"], ["@31_f1", "--edit", "--reply", "1"], ["31", "--edit"]]) assert.equal((await run(["draft", ...which, "--discard", "--class", STUDENT_CLASS])).out.outcome, "applied");
  assert.deepEqual(drafts(), {});
  const teacher = await run(["draft", "31", "--answer", "instructors", "--body", "x", "--class", STUDENT_CLASS]);
  assert.notEqual(teacher.code, 0);
  assert.equal((await run(["draft", "@31_f1", "--answer", "students", "--body", "x", "--class", STUDENT_CLASS])).code, 2);
  assert.equal((await run(["draft", "31", "--reply", "1", "--body", "x", "--class", STUDENT_CLASS])).code, 2);
});

test("discussion writes send nothing on --dry-run, not even the read of the post", async () => {
  const start = counts();
  const answer = await run(["answer", "31", "--body", "x", "--class", STUDENT_CLASS, "--dry-run"]);
  assert.equal(answer.out.dry_run, "nothing was sent", answer.stdout);
  assert.deepEqual(answer.out.would_send.body.params, { anonymous: "no", cid: "<id of @31, read when sent>", content: "<\"x\" in the answer's own editor: Markdown (inside <md>) for a new answer>", revision: "<the answer's number of versions, read when sent (0 for a new answer)>", type: "s_answer", editor: "<read from the post when sent>" });
  const followup = await run(["followup", "kfakedq0031", "--body", "x", "--editor", "rte", "--class", STUDENT_CLASS, "--dry-run"]);
  assert.deepEqual(followup.out.would_send.body.params, { nid: STUDENT_CLASS, cid: "kfakedq0031", type: "followup", subject: "x", content: "", anonymous: "no", editor: "rte", config: {} });
  const reply = await run(["reply", "@31_f1", "--body", "x", "--class", STUDENT_CLASS, "--dry-run"]);
  assert.match(reply.out.not_checked ?? "", /^whether @31_f1 exists: a dry run does not open the post/);
  assert.equal(followup.out.not_checked, undefined);
  assert.equal(reply.out.would_send.body.params.cid, "<id of @31_f1, read when sent>");
  const edit = await run(["edit", "@31_f1", "--reply", "1", "--body", "x", "--class", STUDENT_CLASS, "--dry-run"]);
  assert.equal(edit.out.target, `reply 1 of @31_f1 (post "Sample question with a discussion") in class ${STUDENT_CLASS} (SAMPLE 101)`);
  const resolve = await run(["resolve", "@31_f1", "--class", STUDENT_CLASS, "--dry-run"]);
  assert.deepEqual(resolve.out.would_send.body.params, { cid: "<id of @31_f1, read when sent>", resolved: true });
  const remove = await run(["delete", "@31_f3", "--class", STUDENT_CLASS, "--dry-run"]);
  assert.equal(remove.out.effect, "delete @31_f3");
  const draft = await run(["draft", "31", "--discard", "--class", STUDENT_CLASS, "--dry-run"]);
  assert.deepEqual(draft.out.would_send.body.params, { network_id: STUDENT_CLASS, cid: "<id of @31, read when sent>", type: "followup", revision: 0, editor: "md", body: null });
  const editor = await run(["answer-edit", "31", "--class", STUDENT_CLASS, "--dry-run"]);
  assert.deepEqual(editor.out.would_send.body.params, { cid: "<id of @31, read when sent>", type: "s_answer" });
  // The feed alone is read, for the title in each target.
  assert.deepEqual(delta(start), { [FEED]: 8 });
});

test("discussion --text: an answer, a followup, a reply and an edit arrive as typed", async () => {
  const typed = "a<b && c>d, List<String> *x* <md>y</md>\n  $5 &lt; \u6f22\u5b57";
  const sent = "a&lt;b && c>d, List&lt;String> *x* &lt;md>y&lt;/md>\n  $5 &amp;lt; \u6f22\u5b57";
  const answer = await run(["answer", "31", "--text", typed, "--class", STUDENT_CLASS]);
  assert.equal(answer.code, 0, answer.stdout);
  assert.deepEqual([lastParams(ANSWER).content, lastParams(ANSWER).editor], [sent, "plain"]);
  const started = await run(["followup", "31", "--text", typed, "--class", STUDENT_CLASS]);
  assert.equal(started.code, 0, started.stdout);
  assert.deepEqual([lastParams(CREATE).subject, lastParams(CREATE).editor], [sent, "plain"]);
  const ref = String(started.out.changed[0].after);
  const replied = await run(["reply", ref, "--text", typed, "--class", STUDENT_CLASS]);
  assert.equal(replied.code, 0, replied.stdout);
  assert.deepEqual([lastParams(CREATE).subject, lastParams(CREATE).editor], [sent, "plain"]);
  const edited = await run(["edit", ref, "--text", `${typed}!`, "--class", STUDENT_CLASS]);
  assert.equal(edited.code, 0, edited.stdout);
  assert.equal(lastParams(UPDATE).subject, `${sent}!`);
  const empty = await run(["followup", "31", "--text", " ", "--class", STUDENT_CLASS]);
  assert.equal(empty.code, 2);
});
