import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { openWorld, rpcError, type TestWorld } from "../../../test/e2e/harness.ts";
import { CLASS, GROUP_A, ME, PLAIN, SEND_1, SEND_2, STUDENT, STUDENT_CLASS, YEAR, type PostingState } from "./fake.ts";

/**
 * End-to-end tests of `pz-axi instr-posting`: the CLI runs as a subprocess against the fake Piazza
 * of fake.ts, and the tests read what an agent reads and what the fake site received. parity.md
 * names them by title. The scheduled-bin tests run before the test that schedules more.
 */
let world: TestWorld;
let site: PostingState;

const PAGE = "instr-posting.class-page";
const PAGE_PLAIN = "instr-posting.class-page-plain";
const PAGE_STUDENT = "instr-posting.class-page-student";
const USERS = "network.get_all_users";
const CREATE = "instr-posting.content.create";
const SAVE_DRAFT = "network.save_draft";
const DRAFTS = "network.get_my_feed-drafts";
const UNSCHEDULE = "instr-posting.network.unschedule_post";
const GET = "content.get";
const UPDATE = "instr-posting.content.update";
const PROFILE = "post-logic-api-user_profile.get_profile-61f646";
const MINE = [PAGE, PAGE_PLAIN, PAGE_STUDENT, USERS, CREATE, SAVE_DRAFT, DRAFTS, UNSCHEDULE, GET, UPDATE];
const ALL = [...MINE, PROFILE];

before(async () => {
  world = await openWorld();
  // In the whole project's run other groups have fixtures of the same requests: these are this group's.
  for (const id of MINE) world.fake.select(id, 1_000_000);
  site = world.stateOf<PostingState>("instr-posting");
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
const counts = (): Record<string, number> => Object.fromEntries(ALL.map((id) => [id, world.fake.sent(id).length]));
const delta = (start: Record<string, number>): Record<string, number> => Object.fromEntries(Object.entries(counts()).map(([id, n]) => [id, n - (start[id] ?? 0)]).filter(([, n]) => n !== 0));
const lastParams = (id: string): Dict => (world.fake.sent(id).at(-1)?.body as Dict).params;
const changed = (out: Dict): Record<string, Dict> => Object.fromEntries((out.changed as Dict[]).map((row) => [row.what, row]));
const run = (...args: string[]) => world.run(["instr-posting", ...args, ...(args.includes("--class") ? [] : ["--class", CLASS])]);
const create = (...args: string[]) => run("create", "--summary", "Sample instructor post", "--body", "Sample text.", "--folders", "other", ...args);
const postOf = (nr: unknown): Dict => site.posts.find((one) => `@${one.nr}` === String(nr) || one.nr === nr) as Dict;

// ---------------------------------------------------------------------------------------------
// instr-post-form

test("instr-posting form shows the instructor's New Post form: types, the account's own groups, members, folders, editors and Posting Options, in two requests", async () => {
  const start = counts();
  const result = await run("form", "--fresh", "--json");
  assert.equal(result.code, 0, result.stdout);
  assert.deepEqual(delta(start), { [PAGE]: 1, [USERS]: 1 });
  const out = result.json();
  assert.match(out.view, /^New Post of class TEST 401 \(kipclass00001\), as its professor, for a note$/);
  assert.deepEqual(out.post_type.map((row: Dict) => [row.type, row.flag, row.offered]), [
    ["Question if you need an answer", "--type question", "yes"],
    ["Note if you don't need an answer", "--type note", "yes (chosen)"],
    ["Poll/In-Class Response if you need a vote", "--type poll", "yes"],
  ]);
  const postTo = Object.fromEntries(out.post_to.map((row: Dict) => [row.choice, row.offered]));
  // Class Group offers only the account's own group, as the page does for a professor too.
  assert.equal(postTo["Class Group"], "yes: Sample Group A");
  assert.equal(postTo["Individual Student(s) / Instructor(s)"], 'yes: "All Instructors" and 3 members');
  assert.equal(postTo["Live Q&A session"], "no: offered only while a Live Q&A session runs");
  assert.deepEqual(out.members.map((row: Dict) => [row.id, row.role]), [["instructors", "-"], [ME, "professor"], ["ktest0000000003", "ta"], [STUDENT, "student"]]);
  // No email address is shown.
  assert.doesNotMatch(result.stdout, /@example\.com/);
  assert.equal(out.folders, 'hw1, other, exam (--folders, at least one; "Manage and reorder folders": `pz-axi instr-folders --help`)');
  assert.equal(out.summary, "required, at most 100 characters (--summary)");
  assert.match(out.details, /Use <md>markdown block<\/md> for markdown\. Use \$\$latex formula\$\$ for LaTeX\./);
  assert.match(out.posting_options[3].option, /^Remove from reading list: Manually or Schedule \(a date and time\), shown once the reading list is ticked$/);
  assert.deepEqual(out.actions.map((row: Dict) => row.action.split(" (")[0]), ["Post My Note to TEST 401!", "Schedule My Post", "Save Draft", "see the posts waiting in the Scheduled bin"]);
  assert.deepEqual(out.editor.map((row: Dict) => [row.editor, row.flag, row.note ?? ""]), [
    ["Rich text editor", "--editor rte", ""],
    ["Plain text editor", "--editor plain", "the page opens with it"],
    ["Markdown editor", "--editor md", ""],
  ]);
  assert.deepEqual(out.posting_options.map((row: Dict) => row.flag), ["--announcement", "--email-now", "--reading-list", "--reading-list-until <time> (Schedule); without it: Manually", "--read-to-post", "--schedule <time>"]);
  assert.match(out.posting_options[0].option, /^Make this an announcement/);
  assert.match(out.actions[0].action, /^Post My Note to TEST 401!$/);
  assert.match(out.help.join("\n"), /instr-posting create --help/);
  // A question has no announcement; the class page is kept, only the members are read again.
  const again = counts();
  const question = await run("form", "--type", "question");
  assert.equal(question.code, 0, question.stdout);
  assert.deepEqual(delta(again), { [USERS]: 1 });
  assert.doesNotMatch(question.stdout, /Make this an announcement/);
  assert.match(question.stdout, /Post My Question to TEST 401!/);
  // A poll shows the poll's own options, the page's words with the flags.
  const poll = (await run("form", "--type", "poll", "--json")).json();
  assert.deepEqual(poll.poll_options.map((row: Dict) => row.flag.split(" ")[0]), ["--choice", "--explanation", "--multiple", "--close-after", "--results", "--revotes", "--poll-names", "--visible-later"]);
  assert.ok(!poll.posting_options.some((row: Dict) => row.flag === "--reading-list"), "a poll has no reading list");
});

test("instr-posting form of a class without groups, polls or the reading list says what the page does not offer", async () => {
  const result = await run("form", "--type", "poll", "--class", PLAIN, "--json");
  assert.equal(result.code, 0, result.stdout);
  const out = result.json();
  // The page keeps Note chosen and shows the paid notice.
  assert.match(out.view, /for a note$/);
  assert.match(out.notice, /^You will need to upgrade to our paid version to access premium features, including polls\./);
  assert.equal(out.notice.includes("https://support.piazza.com/support/solutions/articles/48001161300-paid-model-for-piazza-q-a"), true);
  assert.equal(out.post_type[2].offered, "no: a paid feature in this class (the notice above the form when it is chosen)");
  assert.equal(out.post_to[1].offered, "no: the account is in no group of this class");
  assert.equal(out.poll_options, undefined);
  assert.equal(out.actions[0].action, "Post My Note to TEST 402!");
  const note = (await run("form", "--class", PLAIN, "--json")).json();
  assert.equal(note.reading_list, "not offered: the class has the reading list turned off (Manage Class)");
  assert.deepEqual(note.posting_options.map((row: Dict) => row.flag), ["--announcement", "--email-now", "--schedule <time>"]);
  assert.match(note.folders, /^other \(--folders, at least one;/);
  assert.equal(note.post_to[2].offered, 'yes: "All Instructors" and 1 member');
});

test("instr-posting form refuses a class where the account is a student", async () => {
  const start = counts();
  const result = await run("form", "--class", STUDENT_CLASS);
  assert.equal(result.code, 1, result.stdout);
  assert.match(result.stdout, /The instructor's New Post form is an instructor's: the account is a student of class kipclass00003/);
  assert.match(result.stdout, /post-write create --help/);
  assert.deepEqual(delta(start), { [PAGE_STUDENT]: 1, [USERS]: 1 });
});

// ---------------------------------------------------------------------------------------------
// instr-post-create

test("instr-posting create posts a note to the entire class in one request, as the instructor's New Post sends it", async () => {
  const start = counts();
  const result = await run("create", "--summary", "Sample instructor note", "--body", "Read **this**.", "--folders", "hw1,other", "--json");
  assert.equal(result.code, 0, result.stdout);
  assert.deepEqual(delta(start), { [PAGE]: 1, [CREATE]: 1 });
  const sent = lastParams(CREATE);
  assert.deepEqual(Object.keys(sent).sort(), ["anonymous", "client_time", "config", "content", "editor", "folders", "nid", "status", "subject", "type"]);
  assert.equal(sent.nid, CLASS);
  assert.equal(sent.type, "note");
  assert.equal(sent.subject, "Sample instructor note");
  assert.equal(sent.content, "<md>Read **this**.</md>");
  assert.equal(sent.editor, "md");
  // The instructor's form has no anonymity choice.
  assert.equal(sent.anonymous, "no");
  assert.equal(sent.status, "active");
  assert.deepEqual(sent.config, {});
  assert.deepEqual(sent.folders, ["hw1", "other"]);
  assert.match(sent.client_time, /^\d{1,2}\/\d{1,2}\/\d{4}, \d{1,2}:\d{2}:\d{2} [AP]M$/);
  const out = result.json();
  assert.equal(out.outcome, "applied");
  const rows = changed(out);
  assert.equal(rows.post?.after, "@30");
  assert.equal(rows.type?.after, "note");
  assert.equal(rows.post_to?.after, "Entire Class");
  assert.equal(rows.summary?.after, "Sample instructor note");
  assert.equal(rows.details?.after, "Read **this**.");
  assert.equal(rows.folders?.after, "hw1, other");
  assert.equal(rows.url?.after, `https://piazza.com/class/${CLASS}/post/30`);
  assert.equal(rows.announcement, undefined);
  // The help names the new post.
  assert.match(out.help.join("\n"), new RegExp(`post-read view 30 --class ${CLASS}`));
  assert.match(out.help.join("\n"), new RegExp(`instr-posting audience 30 --to <who> --class ${CLASS}`));
  // A question from the rich text editor.
  const question = await create("--type", "question", "--editor", "rte", "--body", "<p>Sample?</p>");
  assert.equal(question.code, 0, question.stdout);
  assert.deepEqual([lastParams(CREATE).type, lastParams(CREATE).editor, lastParams(CREATE).content], ["question", "rte", "<p>Sample?</p>"]);
  assert.equal(postOf(31).type, "question");
});

test("instr-posting create needs a summary of at most 100 characters and a folder, and reports the site's refusal", async () => {
  const start = counts();
  const noSummary = await run("create", "--body", "text", "--folders", "hw1");
  assert.equal(noSummary.code, 2, noSummary.stdout);
  assert.match(noSummary.stdout, /Please enter a brief summary of your post\./);
  const long = await run("create", "--summary", "x".repeat(101), "--folders", "hw1");
  assert.equal(long.code, 2, long.stdout);
  assert.match(long.stdout, /the summary has 101 characters\. Please enter a summary with no more than 100 characters\./);
  const noFolder = await run("create", "--summary", "Sample", "--body", "text");
  assert.equal(noFolder.code, 2, noFolder.stdout);
  assert.match(noFolder.stdout, /Please select at least one folder for your post\./);
  assert.match(noFolder.stdout, /feed folders --class kipclass00001/);
  assert.deepEqual(delta(start), {});
  // A class the account is not in stops at the class page.
  const unknown = await create("--class", "kipclass00009");
  assert.equal(unknown.code, 1, unknown.stdout);
  assert.match(unknown.stdout, /class kipclass00009 is not among the classes of this account/);
});

// ---------------------------------------------------------------------------------------------
// instr-post-announcement, instr-post-email-now

test("instr-posting create --announcement sends is_announcement on a note alone, and refuses it on a question", async () => {
  const start = counts();
  const result = await create("--announcement", "--json");
  assert.equal(result.code, 0, result.stdout);
  assert.deepEqual(delta(start), { [PAGE]: 1, [CREATE]: 1 });
  const sent = lastParams(CREATE);
  assert.deepEqual(sent.config, { is_announcement: 1 });
  // prof_override goes with "email now" only (the page's submitPost).
  assert.equal(sent.prof_override, undefined);
  assert.equal(changed(result.json()).announcement?.after, "yes (the note appears on the course page)");
  const question = await create("--type", "question", "--announcement");
  assert.equal(question.code, 2, question.stdout);
  assert.match(question.stdout, /--announcement is for a note/);
  const dry = counts();
  const preview = await create("--announcement", "--dry-run");
  assert.equal(preview.code, 0, preview.stdout);
  assert.match(preview.stdout, /is_announcement: 1/);
  assert.match(preview.stdout, /effect: "post a new note \\"Sample instructor post\\" to the entire class, as an announcement"/);
  assert.deepEqual(delta(dry), { [PAGE]: 1 });
});

test("instr-posting create --email-now sends bypass_email with prof_override, alone or with an announcement", async () => {
  const start = counts();
  const alone = await create("--type", "question", "--email-now", "--json");
  assert.equal(alone.code, 0, alone.stdout);
  assert.deepEqual(lastParams(CREATE).config, { bypass_email: 1 });
  assert.equal(lastParams(CREATE).prof_override, true);
  assert.equal(changed(alone.json()).email_now?.after, "yes (notifications sent immediately)");
  const both = await create("--announcement", "--email-now");
  assert.equal(both.code, 0, both.stdout);
  assert.deepEqual(lastParams(CREATE).config, { is_announcement: 1, bypass_email: 1 });
  assert.equal(lastParams(CREATE).prof_override, true);
  assert.deepEqual(delta(start), { [PAGE]: 2, [CREATE]: 2 });
  const dry = counts();
  const preview = await create("--email-now", "--dry-run");
  assert.equal(preview.code, 0, preview.stdout);
  assert.match(preview.stdout, /bypass_email: 1/);
  assert.match(preview.stdout, /prof_override: true/);
  assert.deepEqual(delta(dry), { [PAGE]: 1 });
});

// ---------------------------------------------------------------------------------------------
// instr-post-reading-list, instr-post-read-to-post

test("instr-posting create --reading-list puts a post on the reading list, removed manually or at a set time", async () => {
  const start = counts();
  const manual = await create("--type", "question", "--reading-list", "--fresh", "--json");
  assert.equal(manual.code, 0, manual.stdout);
  // The class page says whether the class has the reading list.
  assert.deepEqual(delta(start), { [PAGE]: 1, [CREATE]: 1 });
  assert.deepEqual(lastParams(CREATE).config, { must_read: true });
  assert.equal(changed(manual.json()).reading_list?.after, "yes, removed manually");
  const until = await create("--reading-list", "--reading-list-until", `${YEAR}-01-10 12:00`, "--json");
  assert.equal(until.code, 0, until.stdout);
  assert.deepEqual(lastParams(CREATE).config, { must_read: true, must_read_expire: Date.parse(`${YEAR}-01-10T12:00:00Z`) });
  assert.equal(changed(until.json()).reading_list?.after, `yes, removed at ${YEAR}-01-10 12:00 UTC`);
  // With an offset, the same moment.
  const offset = await create("--reading-list", "--reading-list-until", `${YEAR}-01-10 15:00 +03:00`);
  assert.equal(offset.code, 0, offset.stdout);
  assert.equal(lastParams(CREATE).config.must_read_expire, Date.parse(`${YEAR}-01-10T12:00:00Z`));
});

test("instr-posting create refuses the reading list where the class has it off, for a poll, and its options without it", async () => {
  const start = counts();
  const off = await create("--reading-list", "--class", PLAIN);
  assert.equal(off.code, 1, off.stdout);
  assert.match(off.stdout, /class kipclass00002 has the reading list turned off/);
  const untilAlone = await create("--reading-list-until", `${YEAR}-01-10 12:00`);
  assert.equal(untilAlone.code, 2, untilAlone.stdout);
  assert.match(untilAlone.stdout, /--reading-list-until is an option of the reading list: add --reading-list/);
  const poll = await create("--type", "poll", "--choice", "A", "--reading-list");
  assert.equal(poll.code, 2, poll.stdout);
  assert.match(poll.stdout, /a poll cannot be added to the reading list/);
  const quarter = await create("--reading-list", "--reading-list-until", `${YEAR}-01-10 12:15`);
  assert.equal(quarter.code, 2, quarter.stdout);
  assert.match(quarter.stdout, /whole and half hours only/);
  assert.deepEqual(delta(start), { [PAGE_PLAIN]: 1 });
});

test("instr-posting create --read-to-post makes students read the post before they post, only with the reading list", async () => {
  const start = counts();
  const result = await create("--reading-list", "--read-to-post", "--json");
  assert.equal(result.code, 0, result.stdout);
  assert.deepEqual(lastParams(CREATE).config, { must_read: true, must_read_to_post: true });
  assert.equal(changed(result.json()).reading_list?.after, "yes, removed manually; students must read it before they post");
  const alone = await create("--read-to-post");
  assert.equal(alone.code, 2, alone.stdout);
  assert.match(alone.stdout, /--read-to-post is an option of the reading list: add --reading-list/);
  assert.equal(delta(start)[CREATE], 1);
});

// ---------------------------------------------------------------------------------------------
// instr-scheduled-list, instr-post-unschedule (before anything else is scheduled)

test("instr-posting scheduled lists the Scheduled bin newest saved first, with each send time, in one request", async () => {
  const start = counts();
  const result = await run("scheduled", "--json");
  assert.equal(result.code, 0, result.stdout);
  assert.deepEqual(delta(start), { [DRAFTS]: 1 });
  assert.deepEqual(lastParams(DRAFTS), { nid: CLASS, sort: "date_desc", offset: 0, limit: 1 });
  const out = result.json();
  assert.deepEqual(out.scheduled.map((row: Dict) => [row.id, row.type, row.summary, row.sends, row.to]), [
    ["kipdraft00002", "question", "Sample scheduled question", `${YEAR}-01-15 10:00 UTC`, "Entire Class"],
    ["kipdraft00001", "note", "Sample scheduled note", `${YEAR}-01-15 09:30 UTC`, "Entire Class"],
  ]);
  assert.equal(out.scheduled[0].saved, "2026-12-21 08:00 UTC");
  assert.match(out.tabs, /^Scheduled \(this one\), Drafts \(1\): `pz-axi feed drafts --class kipclass00001`/);
  assert.match(out.open, /instr-posting unschedule <id> --class kipclass00001/);
  assert.equal(SEND_2 > SEND_1, true);
});

test("instr-posting scheduled says when the bin is empty, and reports a class the account is not in", async () => {
  const empty = await run("scheduled", "--class", PLAIN);
  assert.equal(empty.code, 0, empty.stdout);
  assert.match(empty.stdout, /0 scheduled posts in class kipclass00002 \(the page shows no Scheduled bin\)/);
  assert.match(empty.stdout, /instr-posting create --schedule/);
  const unknown = await run("scheduled", "--class", "kipclass00009");
  assert.equal(unknown.code, 1, unknown.stdout);
  assert.match(unknown.stdout, /Unknown network/);
});

test("instr-posting unschedule turns a scheduled post back into a draft and reads the bin again", async () => {
  const dry = counts();
  const preview = await run("unschedule", "kipdraft00001", "--dry-run");
  assert.equal(preview.code, 0, preview.stdout);
  assert.deepEqual(delta(dry), { [DRAFTS]: 1 });
  const start = counts();
  const result = await run("unschedule", "kipdraft00001", "--json");
  assert.equal(result.code, 0, result.stdout);
  assert.deepEqual(delta(start), { [DRAFTS]: 2, [UNSCHEDULE]: 1 });
  assert.deepEqual(lastParams(UNSCHEDULE), { nid: CLASS, id: "kipdraft00001" });
  const row = changed(result.json()).scheduled;
  assert.equal(row?.before, `yes, sent ${YEAR}-01-15 09:30 UTC`);
  assert.equal(row?.after, "no (a saved draft)");
  assert.equal(site.drafts[CLASS]?.kipdraft00001?.scheduled, undefined);
  assert.match(result.stdout, /post-write draft-delete kipdraft00001 --class kipclass00001/);
  // Again: nothing is sent.
  const again = counts();
  const noop = await run("unschedule", "kipdraft00001");
  assert.equal(noop.code, 0, noop.stdout);
  assert.match(noop.stdout, /kipdraft00001 is not scheduled: it is a saved draft/);
  assert.deepEqual(delta(again), { [DRAFTS]: 1 });
  // An id that is not there: the site would answer OK, the tool says so first.
  const missing = await run("unschedule", "kipdraft00099");
  assert.equal(missing.code, 1, missing.stdout);
  assert.match(missing.stdout, /class kipclass00001 has no scheduled post or draft kipdraft00099; scheduled: kipdraft00002 \(Sample scheduled question\)/);
  assert.equal(world.fake.sent(UNSCHEDULE).length, 1);
});

// ---------------------------------------------------------------------------------------------
// instr-post-schedule

test("instr-posting create --schedule saves the form as a draft, then schedules that draft for its time", async () => {
  const sendAt = Date.parse(`${YEAR}-02-01T08:30:00Z`);
  const start = counts();
  const result = await run("create", "--schedule", `${YEAR}-02-01 08:30`, "--type", "question", "--summary", "Sample scheduled post", "--body", "Later.", "--folders", "hw1", "--json");
  assert.equal(result.code, 0, result.stdout);
  assert.deepEqual(delta(start), { [PAGE]: 1, [SAVE_DRAFT]: 1, [CREATE]: 1 });
  const draft = lastParams(SAVE_DRAFT);
  assert.equal(draft.nid, CLASS);
  assert.equal(draft.draft.txt.post_summary, "Sample scheduled post");
  assert.equal(draft.draft.content, "<md>Later.</md>");
  assert.equal(draft.draft.btn.post_type_question, true);
  assert.equal(draft.draft.btn.schedule_later, true);
  assert.equal(draft.draft.btn.schedule_later_time, sendAt);
  const sent = lastParams(CREATE);
  const drafts = (): Dict[] => Object.values(site.drafts[CLASS] ?? {}) as Dict[];
  const id = String(drafts().find((one) => one.txt.post_summary === "Sample scheduled post")?.id);
  assert.equal(sent.draftId, id);
  assert.deepEqual(sent.config, { schedule_later: true, schedule_later_time: sendAt });
  assert.equal(sent.status, "active");
  const rows = changed(result.json());
  assert.equal(rows.scheduled?.after, `${YEAR}-02-01 08:30 UTC`);
  assert.equal(rows.draft?.after, id);
  assert.equal(site.drafts[CLASS]?.[id]?.scheduled, sendAt);
  assert.match(result.json().help.join("\n"), new RegExp(`instr-posting unschedule ${id} --class ${CLASS}`));
  // It is in the bin now.
  const bin = (await run("scheduled", "--json")).json();
  assert.equal(bin.scheduled[0].id, id);
  assert.equal(bin.scheduled[0].sends, `${YEAR}-02-01 08:30 UTC`);
  // To a group: the form names the group, the post goes to it.
  const group = await run("create", "--schedule", `${YEAR}-02-01 09:00 +00:00`, "--to", "group:Sample Group A", "--summary", "Sample scheduled group note", "--folders", "other");
  assert.equal(group.code, 0, group.stdout);
  assert.equal(lastParams(CREATE).config.feed_groups, GROUP_A);
  assert.equal(lastParams(SAVE_DRAFT).draft.btn.class_subgroup, true);
  assert.equal(lastParams(SAVE_DRAFT).draft.txt.subgroup_dropdown, GROUP_A);
  // To chosen people: the form keeps whom it was given, the post adds the author.
  const people = await run("create", "--schedule", `${YEAR}-02-01 09:30`, "--to", `instructors,${STUDENT}`, "--summary", "Sample scheduled private note", "--folders", "other");
  assert.equal(people.code, 0, people.stdout);
  assert.deepEqual(lastParams(SAVE_DRAFT).draft.selectedPrivateUsers, { [`instr_${CLASS}`]: 1, [STUDENT]: 1 });
  assert.equal(lastParams(SAVE_DRAFT).draft.btn.individual_members, true);
  assert.equal(lastParams(CREATE).config.feed_groups, `instr_${CLASS},${STUDENT},${ME}`);
  const start2 = counts();
  const privateBin = (await run("scheduled", "--fresh", "--json")).json();
  assert.equal(privateBin.scheduled[0].to, `private: Instructors, user ${STUDENT}`);
  // A group's scheduled post is named from the class page, read for it.
  assert.equal(privateBin.scheduled[1].to, "Class Group: Sample Group A");
  assert.deepEqual(delta(start2), { [DRAFTS]: 1, [PAGE]: 1 });
});

test("instr-posting create --schedule takes a future whole or half hour, and names the saved draft when the site refuses the post", async () => {
  const start = counts();
  for (const [time, sentence] of [
    ["2020-01-01 10:00", /is not in the future/],
    [`${YEAR}-02-01 08:15`, /whole and half hours only/],
    ["tomorrow", /takes a time as YYYY-MM-DD HH:MM/],
  ] as const) {
    const result = await create("--schedule", time);
    assert.equal(result.code, 2, `${time}: ${result.stdout}`);
    assert.match(result.stdout, sentence);
  }
  assert.deepEqual(delta(start), {});
  world.fake.override(CREATE, rpcError("Sample refusal of the site"), 1);
  const refused = await create("--schedule", `${YEAR}-03-01 10:00`);
  assert.equal(refused.code, 1, refused.stdout);
  assert.match(refused.stdout, /Sample refusal of the site/);
  const left = (Object.values(site.drafts[CLASS] ?? {}) as Dict[]).find((one) => one.txt.post_summary === "Sample instructor post" && one.btn.schedule_later === true) as Dict;
  assert.ok(left, "the form was saved as a draft");
  assert.match(refused.stdout, new RegExp(`The form was saved as draft ${left.id} before the post was sent: run \`pz-axi instr-posting scheduled --class ${CLASS}\``));
  assert.match(refused.stdout, new RegExp(`post-write draft-delete ${left.id} --class ${CLASS}`));
  assert.equal(left.scheduled, undefined);
  // The dry run names the draft it would save first.
  const preview = await create("--schedule", `${YEAR}-03-01 10:00`, "--dry-run");
  assert.equal(preview.code, 0, preview.stdout);
  assert.match(preview.stdout, /draftId: "<id of the draft saved first \(network\.save_draft\), when sent>"/);
  assert.match(preview.stdout, /the form is saved as a draft first, then this request schedules it/);
});

// ---------------------------------------------------------------------------------------------
// instr-post-to-group

test("instr-posting create --to group:<name> posts to one of the account's own groups and refuses the others", async () => {
  const start = counts();
  const result = await create("--to", "group:Sample Group A", "--fresh", "--json");
  assert.equal(result.code, 0, result.stdout);
  assert.deepEqual(delta(start), { [PAGE]: 1, [CREATE]: 1 });
  assert.deepEqual(lastParams(CREATE).config, { feed_groups: GROUP_A });
  const rows = changed(result.json());
  assert.equal(rows.post_to?.after, "Class Group: Sample Group A");
  // The site files a group's post under the group's name too.
  assert.equal(rows.folders?.after, "other, Sample Group A");
  // The name in any case, or the id.
  assert.equal((await create("--to", "group:sample group a")).code, 0);
  assert.equal((await create("--to", `group:${GROUP_A}`)).code, 0);
  const sent = world.fake.sent(CREATE).length;
  const notMine = await create("--to", "group:Sample Group B");
  assert.equal(notMine.code, 1, notMine.stdout);
  assert.match(notMine.stdout, /the account is not in the group \\"Sample Group B\\": the page's Post To: Class Group offers only the account's own groups \(Sample Group A\)/);
  assert.match(notMine.stdout, /class-extra group-join \\"Sample Group B\\" --class kipclass00001/);
  const unknown = await create("--to", "group:Nope");
  assert.equal(unknown.code, 1, unknown.stdout);
  assert.match(unknown.stdout, /class kipclass00001 has no group \\"Nope\\"/);
  const all = await create("--to", "group:all");
  assert.equal(all.code, 2, all.stdout);
  assert.match(all.stdout, /post-write create --to group:all/);
  const mixed = await create("--to", "group:Sample Group A,instructors");
  assert.equal(mixed.code, 2, mixed.stdout);
  assert.match(mixed.stdout, /--to group:<name> cannot be combined with other recipients/);
  assert.equal(world.fake.sent(CREATE).length, sent);
});

// ---------------------------------------------------------------------------------------------
// instr-post-audience

test("instr-posting create --to posts privately to instructors, members or the account alone, always with the account", async () => {
  const start = counts();
  const result = await create("--to", "instructors", "--fresh", "--json");
  assert.equal(result.code, 0, result.stdout);
  assert.deepEqual(delta(start), { [PAGE]: 1, [CREATE]: 1 });
  assert.deepEqual(lastParams(CREATE).config, { feed_groups: `instr_${CLASS},${ME}` });
  assert.equal(changed(result.json()).post_to?.after, "private: Instructors");
  const people = await create("--to", `instructors,${STUDENT}`);
  assert.equal(people.code, 0, people.stdout);
  assert.equal(lastParams(CREATE).config.feed_groups, `instr_${CLASS},${STUDENT},${ME}`);
  const me = await create("--to", "me");
  assert.equal(me.code, 0, me.stdout);
  assert.equal(lastParams(CREATE).config.feed_groups, ME);
  assert.match(me.stdout, /post_to,"?private: only the author"?/);
  const bad = await create("--to", "someone@example.com");
  assert.equal(bad.code, 2, bad.stdout);
  assert.match(bad.stdout, /--to takes class, group:<name>, instructors, me or user ids/);
});

test("instr-posting audience changes who sees a post, keeps its reading list, and knows when nothing changes", async () => {
  const start = counts();
  const result = await run("audience", "11", "--to", `instructors,${STUDENT}`, "--fresh", "--json");
  assert.equal(result.code, 0, result.stdout);
  assert.deepEqual(delta(start), { [GET]: 1, [PAGE]: 1, [UPDATE]: 1 });
  const sent = lastParams(UPDATE);
  assert.deepEqual(sent, {
    cid: "kippost000011", type: "note", subject: "Sample note for everyone", content: "<md>Read this.</md>", anonymous: "no", editor: "md",
    revision: 1, must_read: false, config: {}, folders: ["other"], visibility: `instr_${CLASS},${STUDENT},${ME}`,
  });
  const row = changed(result.json()).post_to;
  assert.equal(row?.before, "Entire Class");
  assert.equal(row?.after, `private: Instructors, user ${STUDENT}`);
  assert.equal(postOf(11).status, "private");
  // The same audience again, in another order: nothing is sent.
  const again = counts();
  const noop = await run("audience", "11", "--to", `${STUDENT},instructors`);
  assert.equal(noop.code, 0, noop.stdout);
  assert.match(noop.stdout, /@11 is already visible to private: Instructors, user ktest0000000002/);
  assert.equal(delta(again)[UPDATE], undefined);
  // Back to the entire class.
  const back = await run("audience", "11", "--to", "class", "--json");
  assert.equal(back.code, 0, back.stdout);
  assert.equal(lastParams(UPDATE).visibility, "all");
  assert.equal(lastParams(UPDATE).revision, 2);
  assert.equal(changed(back.json()).post_to?.after, "Entire Class");
  assert.match(back.json().help.join("\n"), /instr-posting audience 11 --to instructors --class kipclass00001` to make it private to the instructors/);
  // A post on the reading list stays on it, with its options.
  const listed = await run("audience", "12", "--to", "group:Sample Group A", "--json");
  assert.equal(listed.code, 0, listed.stdout);
  const update = lastParams(UPDATE);
  assert.equal(update.visibility, GROUP_A);
  assert.equal(update.editor, "plain");
  assert.equal(update.must_read, true);
  assert.equal(update.must_read_to_post, true);
  assert.equal(update.must_read_reset, true);
  assert.equal(postOf(12).config.must_read, true);
  assert.equal(changed(listed.json()).post_to?.after, "Class Group: Sample Group A");
  const dry = counts();
  const preview = await run("audience", "12", "--to", "class", "--dry-run");
  assert.equal(preview.code, 0, preview.stdout);
  assert.match(preview.stdout, /visibility: all/);
  assert.deepEqual(delta(dry), { [DRAFTS]: 1 });
});

test("instr-posting audience reports a deleted or missing post, a post that changed meanwhile, and a missing audience", async () => {
  const deleted = await run("audience", "14", "--to", "class");
  assert.equal(deleted.code, 1, deleted.stdout);
  assert.match(deleted.stdout, /@14 of class kipclass00001 was deleted/);
  const missing = await run("audience", "99", "--to", "class");
  assert.equal(missing.code, 1, missing.stdout);
  assert.match(missing.stdout, /cannot be found/);
  const none = await run("audience", "11");
  assert.equal(none.code, 2, none.stdout);
  assert.match(none.stdout, /say who sees the post/);
  // Someone saved a new version between the read and the edit: the site keeps the post as it is.
  world.fake.drift(GET, (body) => ({ ...body, result: { ...body.result, history_size: 99 } }), 1);
  const stale = await run("audience", "11", "--to", "instructors");
  assert.equal(stale.code, 1, stale.stdout);
  assert.match(stale.stdout, /@11 changed while it was being edited/);
  assert.equal(postOf(11).config.feed_groups, undefined);
});

// ---------------------------------------------------------------------------------------------
// instr-poll-create

test("instr-posting create --type poll sends the poll's choices and settings, in a class that has polls", async () => {
  const start = counts();
  const result = await run("create", "--type", "poll", "--summary", "Sample poll", "--body", "Pick one.", "--folders", "other", "--choice", "Yes", "--choice", "No", "--multiple", "--close-after", "7d", "--results", "after-close", "--revotes", "--poll-names", "instructors", "--explanation", "Because.", "--fresh", "--json");
  assert.equal(result.code, 0, result.stdout);
  assert.deepEqual(delta(start), { [PAGE]: 1, [CREATE]: 1 });
  const sent = lastParams(CREATE);
  assert.equal(sent.type, "poll");
  assert.deepEqual(sent.config, { always_open: 0, anonymous: "stud", close_after: 168, publish_later: 0, revote: 1, show_results: "ac", multiple_selections: 1, toggle_visibility_on: 1, unpublished: 0 });
  assert.equal(sent.questions.length, 1);
  assert.deepEqual(sent.questions[0].answers.map((one: Dict) => [one.text, one.deleted]), [["Yes", false], ["No", false]]);
  for (const one of sent.questions[0].answers) assert.match(one.id, /^[a-z0-9]{8,11}$/);
  assert.equal(sent.questions[0].explanation, "Because.");
  assert.equal(changed(result.json()).choices?.after, "2 choices");
  // The defaults, made visible later: only the instructors and the author see it until it is published.
  const later = await run("create", "--type", "poll", "--summary", "Sample later poll", "--folders", "other", "--choice", "A", "--visible-later");
  assert.equal(later.code, 0, later.stdout);
  const hidden = lastParams(CREATE);
  assert.deepEqual(hidden.config, { always_open: 0, anonymous: "yes", close_after: 48, publish_later: 1, revote: 0, show_results: "", multiple_selections: 0, toggle_visibility_on: 1, unpublished: 1, publish_later_to: "", feed_groups: `instr_${CLASS},${ME}` });
  assert.equal(hidden.visibility, `instr_${CLASS},${ME}`);
  assert.equal(hidden.publish_later_to, "");
  const open = await run("create", "--type", "poll", "--summary", "Sample open poll", "--folders", "other", "--choice", "A", "--close-after", "never");
  assert.equal(open.code, 0, open.stdout);
  assert.equal(lastParams(CREATE).config.always_open, 1);
});

test("instr-posting create refuses a poll without choices, a poll where polls are a paid feature, and choices without a poll", async () => {
  const start = counts();
  const noChoice = await run("create", "--type", "poll", "--summary", "Sample poll", "--folders", "other");
  assert.equal(noChoice.code, 2, noChoice.stdout);
  assert.match(noChoice.stdout, /Please enter poll choices before submitting/);
  const paid = await run("create", "--type", "poll", "--summary", "Sample poll", "--folders", "other", "--choice", "A", "--class", PLAIN);
  assert.equal(paid.code, 1, paid.stdout);
  assert.match(paid.stdout, /class kipclass00002 has no polls: You will need to upgrade to our paid version/);
  const stray = await create("--choice", "A");
  assert.equal(stray.code, 2, stray.stdout);
  assert.match(stray.stdout, /--choice is for a poll: add --type poll/);
  assert.equal(delta(start)[CREATE], undefined);
});
