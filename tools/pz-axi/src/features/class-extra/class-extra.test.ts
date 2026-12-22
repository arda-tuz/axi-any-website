import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { openWorld, type TestWorld } from "../../../test/e2e/harness.ts";
import { EMPTY, GROUP_A, GROUP_B, GROUP_C, INSTRUCTOR, ME, OTHER_CLASS, STUDENT, type ExtraState } from "./fake.ts";

/**
 * End-to-end tests of `pz-axi class-extra`: the CLI runs as a subprocess against the fake Piazza of
 * fake.ts, and the tests read what an agent reads. parity.md names them by title. The counted
 * calls pass --fresh, so that the class page (which the tool keeps for 10 minutes) is counted too.
 */
let world: TestWorld;
let site: ExtraState;

const PAGE_S = "class-extra.class-page-student";
const PAGE_I = "class-extra.class-page-instructor";
const PAGE_E = "class-extra.class-page-empty";
const PAGE_O = "class-extra.class-page-other";
const FILTER = "network.filter_feed";
const FEED = "network.get_my_feed-drafts";
const GET = "content.get";
const MARK_UNREAD = "content.mark_unread";
const VOTE = "class-extra.content.vote";
const CONFIRM = "class-extra.content.confirm_read";
const UPVOTE = "class-extra.content.upvote";
const SECTIONS = "class-extra.network.manage_users_to_sections";
const TEAMS = "class-extra.network.get_groups";
const TEAM_ADD = "class-extra.network.add_group";
const TEAM_STATUS = "class-extra.network.update_group_status";
const TEAM_EDIT = "class-extra.network.update_group";
const RESPOND = "class-extra.network.add_response";
const UNRESPOND = "class-extra.network.delete_response";
const STATS = "class-extra.network.get_stats";
const USERS = "post-logic-api-network.get_users-8e4b77";
const IDS = [PAGE_S, PAGE_I, PAGE_E, PAGE_O, FILTER, FEED, GET, MARK_UNREAD, VOTE, CONFIRM, UPVOTE, SECTIONS, TEAMS, TEAM_ADD, TEAM_STATUS, TEAM_EDIT, RESPOND, UNRESPOND, STATS, USERS];
const WRITES = [MARK_UNREAD, VOTE, CONFIRM, UPVOTE, SECTIONS, TEAM_ADD, TEAM_STATUS, TEAM_EDIT, RESPOND, UNRESPOND];

before(async () => {
  world = await openWorld();
  site = world.stateOf<ExtraState>("class-extra");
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

const counts = (): Record<string, number> => Object.fromEntries(IDS.map((id) => [id, world.fake.sent(id).length]));
const delta = (from: Record<string, number>): Record<string, number> => Object.fromEntries(Object.entries(counts()).map(([id, n]) => [id, n - (from[id] ?? 0)]).filter(([, n]) => n !== 0));
const lastParams = (id: string): Record<string, unknown> => (world.fake.sent(id).at(-1)?.body as { params: Record<string, unknown> }).params;
const cls = (nid: string) => site.classes[nid] as ExtraState["classes"][string];
const postOf = (nid: string, nr: number) => cls(nid).posts.find((one) => one.nr === nr) as ExtraState["classes"][string]["posts"][number];
const request = (nid: string, id: string) => cls(nid).teammates.find((one) => one._id === id) as Record<string, any>;
const run = async (args: string[]) => {
  const result = await world.run(["class-extra", ...args, "--json"]);
  return { code: result.code, out: result.json() as Record<string, any>, stdout: result.stdout };
};
const sentNothing = (from: Record<string, number>) => {
  const sent = delta(from);
  for (const id of WRITES) assert.equal(sent[id] ?? 0, 0, `${id} was sent: ${JSON.stringify(sent)}`);
};

// ---------------------------------------------------------------------------------------------
// stats-class

test("stats prints the Statistics tab of a licensed class in 2 requests, 1 while the class page is kept", async () => {
  const start = counts();
  const r = await run(["stats", "--class", STUDENT, "--fresh"]);
  assert.equal(r.code, 0, r.stdout);
  assert.equal(r.out.view, `statistics of class ${STUDENT}, as the Statistics tab lays them out`);
  // The page charts every day but the last.
  assert.deepEqual(r.out.usage_trends, {
    count: "3 of 3 days",
    days: [
      { day: "2026-12-01", unique_users: 3, posts: 2 },
      { day: "2026-12-02", unique_users: 5, posts: 4 },
      { day: "2026-12-03", unique_users: 4, posts: 1 },
    ],
  });
  assert.deepEqual(r.out.class_at_a_glance, { total_posts: 12, total_contributions: 40, uncredited_contributions: 2, instructors_responses: 7, avg_response_time: "2 hr" });
  assert.deepEqual(r.out.top_student_contributors, [
    { rank: 1, name: "Sample Student", contributions: 9, days_online: 4 },
    { rank: 2, name: "Other Student", contributions: 5, days_online: 3 },
  ]);
  assert.deepEqual(r.out.top_student_askers, [
    { name: "Sample Student", email: "student@example.com", questions_asked: 4 },
    { name: "Other Student", email: "other@example.com", questions_asked: 3 },
  ]);
  assert.deepEqual(r.out.instructor_participation, [{ name: "Sample Instructor", email: "instructor@example.com", days_online: 4, posts_viewed: 25, contributions: 8 }]);
  assert.equal(r.out.top_endorsed_answer_answerers, undefined, "an empty top list is left out, as on the page");
  // Two students posted: no Student Participation Report for a student, and the page's note instead.
  assert.equal(r.out.student_participation, undefined);
  assert.equal(r.out.note, "More stats will be displayed here as class activity increases.");
  assert.equal(r.out.footnotes.length, 3);
  assert.deepEqual(delta(start), { [PAGE_S]: 1, [STATS]: 1 });
  assert.deepEqual(lastParams(STATS), { nid: STUDENT });

  const kept = counts();
  const two = await run(["stats", "--class", STUDENT, "--days", "2"]);
  assert.equal(two.code, 0, two.stdout);
  assert.equal(two.out.usage_trends.count, "2 of 3 days");
  assert.deepEqual(two.out.usage_trends.days.map((d: { day: string }) => d.day), ["2026-12-02", "2026-12-03"]);
  assert.deepEqual(delta(kept), { [STATS]: 1 }, "the class page is kept");
});

test("stats of a class without activity prints the page's placeholders", async () => {
  const r = await run(["stats", "--class", EMPTY, "--fresh"]);
  assert.equal(r.code, 0, r.stdout);
  assert.equal(r.out.usage_trends, "No data to show");
  assert.deepEqual(r.out.class_at_a_glance, { total_posts: 0, total_contributions: 0, uncredited_contributions: 0, instructors_responses: 0, avg_response_time: "N/A" });
  assert.equal(r.out.top_student_contributors, "No contributors found");
  assert.equal(r.out.top_student_askers, undefined);
  assert.equal(r.out.note, "More stats will be displayed here as class activity increases.");
});

test("stats of a class without the licence is refused with the page's notice for the role, and asks for no statistics", async () => {
  const start = counts();
  const r = await run(["stats", "--class", INSTRUCTOR, "--fresh"]);
  assert.equal(r.code, 1, r.stdout);
  assert.equal(r.out.code, "FORBIDDEN");
  assert.match(r.out.error, /^class kcxinstclass1 has no statistics: they are a paid feature, and this class has no licence for them\. The page's Statistics tab shows only: "You will need to upgrade to our paid version to access premium features, including class statistics\. To learn more about upgrading click here \(https:\/\/support\.piazza\.com\/support\/solutions\/articles\/48001161300-paid-model-for-piazza-q-a\)"$/);
  assert.deepEqual(delta(start), { [PAGE_I]: 1 }, "no get_stats without the licence");

  const licence = cls(EMPTY).licensing;
  cls(EMPTY).licensing = { type: "donation", license_required: true };
  try {
    const student = await run(["stats", "--class", EMPTY, "--fresh"]);
    assert.equal(student.code, 1, student.stdout);
    assert.match(student.out.error, /The page's Statistics tab shows only: "This feature is not currently available in your class\."$/);
  } finally {
    cls(EMPTY).licensing = licence;
  }

  const days = await run(["stats", "--class", STUDENT, "--days", "-1"]);
  assert.equal(days.code, 2, days.stdout);
  assert.match(days.out.error, /--days takes 0 \(every day\) or more, not -1/);
});

// ---------------------------------------------------------------------------------------------
// groups

test("groups lists the class's groups with the account's membership and buttons in 1 request, then from the kept page", async () => {
  const start = counts();
  const r = await run(["groups", "--class", STUDENT, "--fresh"]);
  assert.equal(r.code, 0, r.stdout);
  assert.equal(r.out.view, `Groups of class ${STUDENT}, in the Groups tab's order`);
  assert.equal(r.out.count, "3 of 3 groups");
  assert.match(r.out.about, /^Groups allow instructors and students to post to a subset of students in the class/);
  assert.deepEqual(r.out.groups, [
    { id: GROUP_A, group: "project-a", member: "( you are in this group )", button: "Drop Group" },
    { id: GROUP_B, group: "project-b", member: "( you are in this group )", button: "Drop Group" },
    { id: GROUP_C, group: "project-c", member: "no", button: "Join" },
  ]);
  assert.equal(r.out.joining, "students may join and drop groups themselves");
  assert.equal(r.out.open, '`pz-axi feed list --folder "<group>" --class kcxstudclass1`');
  assert.match(r.out.tabs, /Groups \(this one\)$/);
  assert.match(r.out.help[0], /feed list --filter hide-group-posts --class kcxstudclass1/);
  assert.deepEqual(delta(start), { [PAGE_S]: 1 });

  const kept = counts();
  const again = await run(["groups", "--class", STUDENT]);
  assert.deepEqual(again.out.groups, r.out.groups);
  assert.match(again.out.as_of, /kept by this tool for \d+ s/);
  assert.deepEqual(delta(kept), {});
});

test("groups shows an instructor the instructor's notice, says when a class has no groups, and refuses a class that is not the account's", async () => {
  const instructor = await run(["groups", "--class", INSTRUCTOR]);
  assert.equal(instructor.code, 0, instructor.stdout);
  assert.deepEqual(instructor.out.groups, [{ id: "kcxgroupiiii1_kcxinstclass1", group: "section-1", member: "( you are in this group )", button: "Drop Group" }]);
  assert.equal(instructor.out.joining, "Instructor has not allowed students to join groups themselves. You can edit this option in the Class Settings page.");

  const none = await run(["groups", "--class", EMPTY]);
  assert.equal(none.code, 0, none.stdout);
  assert.equal(none.out.groups, "0 groups in class kcxemptclass1: the class profile has no Groups tab");
  assert.equal(none.out.count, undefined);

  const other = await run(["groups", "--class", OTHER_CLASS]);
  assert.equal(other.code, 1, other.stdout);
  assert.equal(other.out.code, "NOT_FOUND");
  assert.equal(other.out.error, "class kcxothrclass1 is not among the classes of this account");
  assert.ok(world.fake.sent(PAGE_O).length >= 1);
});

test("group-join and group-leave change the account's membership, read it back, and a repeat is a no-op", async () => {
  const start = counts();
  const join = await run(["group-join", "project-c", "--class", STUDENT, "--fresh"]);
  assert.equal(join.code, 0, join.stdout);
  assert.equal(join.out.result, 'joined the group "project-c"');
  assert.equal(join.out.target, 'group "project-c" of class kcxstudclass1 (TEST 301)');
  assert.equal(join.out.outcome, "applied");
  assert.deepEqual(join.out.changed, [{ what: "member", before: "no", after: "yes" }]);
  assert.match(join.out.as_of, /read back from the site after the request/);
  assert.deepEqual(delta(start), { [PAGE_S]: 2, [SECTIONS]: 1 });
  assert.deepEqual(lastParams(SECTIONS), { join: 1, section: GROUP_C, nid: STUDENT });
  assert.ok(site.feedGroups.includes(GROUP_C));

  const again = await run(["group-join", GROUP_C, "--class", STUDENT]);
  assert.equal(again.out.outcome, "no-op", again.stdout);
  assert.equal(world.fake.sent(SECTIONS).length, (start[SECTIONS] ?? 0) + 1, "nothing sent for a no-op");

  const leave = await run(["group-leave", "project-c", "--class", STUDENT]);
  assert.equal(leave.code, 0, leave.stdout);
  assert.equal(leave.out.result, 'dropped the group "project-c"');
  assert.deepEqual(leave.out.changed, [{ what: "member", before: "yes", after: "no" }]);
  assert.deepEqual(lastParams(SECTIONS), { leave: 1, section: GROUP_C, nid: STUDENT });
  assert.ok(!site.feedGroups.includes(GROUP_C));

  const dry = counts();
  const planned = await run(["group-join", "project-c", "--class", STUDENT, "--dry-run"]);
  assert.equal(planned.code, 0, planned.stdout);
  assert.equal(planned.out.dry_run, "nothing was sent");
  assert.deepEqual(planned.out.would_send.body.params, { join: 1, section: '<id of group "project-c", read when sent>', nid: STUDENT });
  sentNothing(dry);
});

test("group-join is refused to a student of a class that does not let students join, and for a group the class does not have", async () => {
  const start = counts();
  cls(STUDENT).allowEnroll = 0;
  try {
    const refused = await run(["group-join", "project-c", "--class", STUDENT, "--fresh"]);
    assert.equal(refused.code, 1, refused.stdout);
    assert.equal(refused.out.code, "FORBIDDEN");
    assert.equal(refused.out.error, 'class kcxstudclass1 does not let students join or drop groups: the page shows no Join button, only "Instructor has not allowed students to join groups themselves. Please contact your instructor to join a group."');
  } finally {
    cls(STUDENT).allowEnroll = 1;
  }
  const unknown = await run(["group-leave", "project-z", "--class", STUDENT, "--fresh"]);
  assert.equal(unknown.code, 1, unknown.stdout);
  assert.equal(unknown.out.code, "NOT_FOUND");
  assert.equal(unknown.out.error, 'class kcxstudclass1 has no group "project-z"; its groups: project-a, project-b, project-c');
  sentNothing(start);
});

// ---------------------------------------------------------------------------------------------
// polls-vote

test("poll prints a poll as the open post shows it and keeps an unread poll unread, in 5 requests", async () => {
  const start = counts();
  const r = await run(["poll", "3", "--class", STUDENT, "--fresh"]);
  assert.equal(r.code, 0, r.stdout);
  assert.equal(r.out.view, 'poll @3 "Which day for the review session?" in class kcxstudclass1, as the open post shows it');
  assert.equal(r.out.selection, "one choice (Please select one option)");
  assert.equal(r.out.my_vote, "You have not yet voted.");
  assert.equal(r.out.voting, "open: closes in 1 day(s)");
  assert.equal(r.out.revoting, "Revoting is allowed.");
  assert.equal(r.out.names, "Your name will not be visible to anyone.");
  assert.deepEqual(r.out.choices, [
    { choice: 1, text: "Monday", mine: "no", votes: 3, percent: "75%" },
    { choice: 2, text: "Tuesday", mine: "no", votes: 1, percent: "25%" },
    { choice: 3, text: "Friday", mine: "no", votes: 0, percent: "0%" },
  ]);
  assert.equal(r.out.read_state, "unread (the tool marked it unread again after reading it)");
  assert.equal(r.out.page, "https://piazza.com/class/kcxstudclass1/post/3");
  assert.equal(r.out.actions[0].command, "pz-axi class-extra poll-vote 3 <choice> --class kcxstudclass1");
  assert.ok(cls(STUDENT).unread.has("kcxpost000003"), "the poll is still unread");
  // The class page and the Unread and Updated lists, a mark, the poll, a mark.
  assert.deepEqual(delta(start), { [PAGE_S]: 1, [FEED]: 1, [MARK_UNREAD]: 2, [GET]: 1 });
});

test("poll shows an instructor the voters and the total, and says when a poll has no votes yet", async () => {
  const start = counts();
  const r = await run(["poll", "23", "--class", INSTRUCTOR, "--fresh"]);
  assert.equal(r.code, 0, r.stdout);
  assert.equal(r.out.my_vote, "You have voted.");
  assert.equal(r.out.names, "Your name will be visible to everyone.");
  assert.deepEqual(r.out.choices, [
    { choice: 1, text: "Monday", mine: "yes", votes: 1, percent: "100%", voters: "Sample Student" },
    { choice: 2, text: "Tuesday", mine: "no", votes: 0, percent: "0%" },
    { choice: 3, text: "Friday", mine: "no", votes: 0, percent: "0%" },
  ]);
  assert.equal(r.out.total, "A total of 1 voter(s) in 2 hours");
  assert.equal(r.out.read_state, "read");
  assert.deepEqual(delta(start), { [PAGE_I]: 1, [FEED]: 1, [GET]: 1, [USERS]: 1 });
  assert.deepEqual(lastParams(USERS), { ids: [ME], nid: INSTRUCTOR });

  const none = await run(["poll", "5", "--class", STUDENT]);
  assert.equal(none.code, 0, none.stdout);
  assert.equal(none.out.selection, "several choices allowed (Please select at least one option)");
  assert.equal(none.out.results, "There are no results yet");
  assert.deepEqual(none.out.choices, [
    { choice: 1, text: "Monday", mine: "no" },
    { choice: 2, text: "Tuesday", mine: "no" },
    { choice: 3, text: "Friday", mine: "no" },
  ]);
});

test("poll counts the hours left as the page does: close_after is at least 2 hours, and the last hour reads 1 hours", async () => {
  const poll = postOf(STUDENT, 5);
  const saved = { created: poll.created, config: { ...poll.poll?.config } };
  // Posted 90 minutes ago with close_after 1: the page makes it 2, so the poll is still open.
  poll.created = new Date(Date.now() - 90 * 60_000).toISOString().replace(/\.\d+Z$/, "Z");
  (poll.poll as { config: Record<string, unknown> }).config.close_after = 1;
  try {
    const r = await run(["poll", "5", "--class", STUDENT]);
    assert.equal(r.code, 0, r.stdout);
    assert.equal(r.out.voting, "open: closes in 1 hours");
    assert.equal(r.out.revoting, "Revoting is allowed.");
  } finally {
    poll.created = saved.created;
    (poll.poll as { config: Record<string, unknown> }).config = saved.config;
  }
});

test("poll refuses a post that is not a poll", async () => {
  const r = await run(["poll", "31", "--class", EMPTY]);
  assert.equal(r.code, 1, r.stdout);
  assert.equal(r.out.code, "NOT_FOUND");
  assert.equal(r.out.error, "@31 is a note, not a poll");
});

test("poll-vote votes with a choice's text or number, prints the poll's new state from the answer, keeps the poll unread, and a repeat is a no-op", async () => {
  const start = counts();
  const r = await run(["poll-vote", "3", "Tuesday", "--class", STUDENT, "--fresh"]);
  assert.equal(r.code, 0, r.stdout);
  assert.equal(r.out.result, "voted in poll @3 of class kcxstudclass1");
  assert.equal(r.out.target, 'poll @3 "Which day for the review session?" in class kcxstudclass1 (TEST 301)');
  assert.equal(r.out.outcome, "applied");
  assert.deepEqual(r.out.changed, [
    { what: "my_vote", before: "not voted yet", after: "Tuesday" },
    { what: "total_votes", before: "4", after: "5" },
  ]);
  assert.match(r.out.as_of, /from the site's answer to the request/);
  assert.deepEqual(lastParams(VOTE), { cid: "kcxpost000003", votes: ["kcxchoice0002"] });
  // The Unread and Updated lists, a mark, the poll, a mark, the vote: nothing is read after it.
  assert.deepEqual(delta(start), { [FEED]: 1, [MARK_UNREAD]: 2, [GET]: 1, [VOTE]: 1 });
  assert.ok(cls(STUDENT).unread.has("kcxpost000003"), "the poll is still unread");

  const again = await run(["poll-vote", "3", "2", "--class", STUDENT]);
  assert.equal(again.out.outcome, "no-op", again.stdout);
  assert.equal(world.fake.sent(VOTE).length, (start[VOTE] ?? 0) + 1, "nothing sent for a no-op");

  const revote = await run(["poll-vote", "3", "1", "--class", STUDENT]);
  assert.deepEqual(revote.out.changed, [{ what: "my_vote", before: "Tuesday", after: "Monday" }]);

  const several = await run(["poll-vote", "5", "Monday", "3", "--class", STUDENT]);
  assert.equal(several.code, 0, several.stdout);
  assert.deepEqual(several.out.changed, [
    { what: "my_vote", before: "not voted yet", after: "Monday; Friday" },
    { what: "total_votes", before: "0", after: "1" },
  ]);
  assert.deepEqual(lastParams(VOTE), { cid: "kcxpost000005", votes: ["kcxchoice0001", "kcxchoice0004"] });
});

test("poll-vote refuses a closed poll, a second choice where one is allowed and a choice the poll does not have; --dry-run sends nothing", async () => {
  const start = counts();
  const closed = await run(["poll-vote", "4", "1", "--class", STUDENT]);
  assert.equal(closed.code, 1, closed.stdout);
  assert.equal(closed.out.code, "FORBIDDEN");
  assert.equal(closed.out.error, "voting in poll @4 is closed: the poll is closed (the page disables Submit)");

  const two = await run(["poll-vote", "3", "1", "2", "--class", STUDENT]);
  assert.equal(two.code, 2, two.stdout);
  assert.match(two.out.error, /poll @3 allows one choice \(Please select one option\), not 2/);

  const unknown = await run(["poll-vote", "3", "Sunday", "--class", STUDENT]);
  assert.equal(unknown.code, 1, unknown.stdout);
  assert.equal(unknown.out.code, "NOT_FOUND");
  assert.equal(unknown.out.error, 'poll @3 has no choice "Sunday"; its choices: 1. Monday; 2. Tuesday; 3. Friday');

  const dry = await run(["poll-vote", "3", "2", "--class", STUDENT, "--dry-run"]);
  assert.equal(dry.code, 0, dry.stdout);
  assert.equal(dry.out.dry_run, "nothing was sent");
  assert.deepEqual(dry.out.would_send.body.params, { cid: "<id of @3, read when sent>", votes: ['<id of choice "2", read when sent>'] });
  assert.equal(world.fake.sent(VOTE).length, start[VOTE] ?? 0);
  assert.ok(cls(STUDENT).unread.has("kcxpost000003"), "no refusal left the poll read");
});

// ---------------------------------------------------------------------------------------------
// reading-list

test("reading-list prints a student's reading list with the page's marks and the count of unread items, in 2 requests", async () => {
  const start = counts();
  const r = await run(["reading-list", "--class", STUDENT, "--fresh"]);
  assert.equal(r.code, 0, r.stdout);
  assert.equal(r.out.view, `Reading List of class ${STUDENT}, in the feed's order`);
  assert.equal(r.out.count, "3 of 3 posts");
  assert.equal(r.out.my_reading_list, "you have 1 unread item in your reading list");
  assert.deepEqual(
    r.out.posts.map((p: Record<string, string>) => [p.id, p.reading_list, p.mine, p.expires]),
    [
      ["@6", "Added to reading list", "to read", undefined],
      ["@7", "Added to reading list (required)", "confirmed: I've read this", undefined],
      ["@8", "Added to reading list (expired)", "expired", "2026-12-02 09:30 UTC"],
    ],
  );
  assert.equal(r.out.posts[0].by, "Instr");
  assert.deepEqual(delta(start), { [PAGE_S]: 1, [FILTER]: 1 });
  assert.deepEqual(lastParams(FILTER), { nid: STUDENT, sort: "date_desc", "must-reads": 1 });
});

test("reading-list shows an instructor the posts without the students' confirmation, and says when a class has no reading list", async () => {
  const instructor = await run(["reading-list", "--class", INSTRUCTOR]);
  assert.equal(instructor.code, 0, instructor.stdout);
  assert.match(instructor.out.role, /^instructor: the page marks these posts "Added to reading list"/);
  assert.equal(instructor.out.my_reading_list, undefined);
  assert.deepEqual(instructor.out.posts.map((p: Record<string, string>) => [p.id, p.reading_list, p.mine]), [["@21", "Added to reading list", undefined]]);

  const none = await run(["reading-list", "--class", EMPTY]);
  assert.equal(none.code, 0, none.stdout);
  assert.equal(none.out.posts, "0 posts on the reading list of class kcxemptclass1");
});

test("reading-confirm and reading-unconfirm confirm a post as read and put it back, read back from the list, and a repeat is a no-op", async () => {
  const start = counts();
  const r = await run(["reading-confirm", "6", "--class", STUDENT, "--fresh"]);
  assert.equal(r.code, 0, r.stdout);
  assert.equal(r.out.result, "confirmed @6 as read");
  assert.equal(r.out.target, '@6 "Syllabus (on the reading list)" on the reading list of class kcxstudclass1 (TEST 301)');
  assert.deepEqual(r.out.changed, [{ what: "reading_list", before: "on the reading list, not confirmed", after: "confirmed: I've read this" }]);
  assert.match(r.out.as_of, /read back from the site after the request/);
  assert.deepEqual(lastParams(CONFIRM), { cid: "kcxpost000006", ver: 1 });
  assert.deepEqual(delta(start), { [FILTER]: 2, [CONFIRM]: 1 });
  assert.equal(postOf(STUDENT, 6).mru, 1);

  const again = await run(["reading-confirm", "@6", "--class", STUDENT]);
  assert.equal(again.out.outcome, "no-op", again.stdout);

  const back = await run(["reading-unconfirm", "6", "--class", STUDENT]);
  assert.equal(back.code, 0, back.stdout);
  assert.deepEqual(back.out.changed, [{ what: "reading_list", before: "confirmed: I've read this", after: "on the reading list, not confirmed" }]);
  assert.deepEqual(lastParams(CONFIRM), { cid: "kcxpost000006" });
  assert.equal(postOf(STUDENT, 6).mru, 0);

  const backAgain = await run(["reading-unconfirm", "6", "--class", STUDENT]);
  assert.equal(backAgain.out.outcome, "no-op", backAgain.stdout);
  assert.equal(world.fake.sent(CONFIRM).length, (start[CONFIRM] ?? 0) + 2, "nothing sent for the no-ops");
});

test("reading-confirm refuses a post that is not on the reading list and an expired entry; --dry-run sends nothing", async () => {
  const start = counts();
  const missing = await run(["reading-confirm", "9", "--class", STUDENT]);
  assert.equal(missing.code, 1, missing.stdout);
  assert.equal(missing.out.code, "NOT_FOUND");
  assert.equal(missing.out.error, "@9 is not on the reading list of class kcxstudclass1");

  const expired = await run(["reading-confirm", "8", "--class", STUDENT]);
  assert.equal(expired.code, 1, expired.stdout);
  assert.equal(expired.out.code, "FORBIDDEN");
  assert.match(expired.out.error, /^the reading-list entry of @8 expired on 2026-12-02 09:30 UTC: the page no longer offers "I've read this" for it$/);

  const dry = await run(["reading-confirm", "6", "--class", STUDENT, "--dry-run"]);
  assert.equal(dry.code, 0, dry.stdout);
  assert.equal(dry.out.dry_run, "nothing was sent");
  sentNothing(start);
});

// ---------------------------------------------------------------------------------------------
// live-qa

test("live prints the running session first and the ended ones by their start, open questions by upvotes, in 2 requests", async () => {
  const start = counts();
  const r = await run(["live", "--class", STUDENT, "--fresh"]);
  assert.equal(r.code, 0, r.stdout);
  assert.equal(r.out.landing, "Piazza ‘Live Q&A’ Feature");
  assert.match(r.out.session, /^running: l1, started \d{4}-\d\d-\d\d \d\d:\d\d UTC, set to stop \d{4}-\d\d-\d\d \d\d:\d\d UTC$/);
  assert.equal(r.out.count, "4 of 4 questions");
  assert.deepEqual(
    r.out.questions.map((q: Record<string, string>) => [q.session, q.id, q.upvotes, q.upvoting, q.marks]),
    [
      ["live q&a", "@9", "2 upvotes", "open", "-"],
      ["live q&a", "@10", "0 upvotes", "open", "unread"],
      ["live q&a", "@11", "5 upvotes", "Upvotes closed", "-"],
      ["live q&a: 2026-12-01 15:50:11", "@12", "1 upvote", "open", "-"],
    ],
  );
  assert.equal(r.out.session_count, "2 sessions");
  assert.match(r.out.help[0], /class-extra live-upvote <id> --class kcxstudclass1/);
  assert.deepEqual(delta(start), { [PAGE_S]: 1, [FILTER]: 1 });
  assert.deepEqual(lastParams(FILTER), { nid: STUDENT, sort: "date_desc", live: 1 });
  assert.ok(cls(STUDENT).unread.has("kcxpost000010"), "listing marks nothing read");
});

test("live shows an instructor the Host Live Q&A landing, says when a class has no Live Q&A, and refuses a class that is not the account's", async () => {
  const instructor = await run(["live", "--class", INSTRUCTOR]);
  assert.equal(instructor.code, 0, instructor.stdout);
  assert.equal(instructor.out.landing, "Host Live Q&A");
  assert.equal(instructor.out.session, "none running");
  assert.deepEqual(instructor.out.questions.map((q: { session: string }) => q.session), ["live q&a: 2026-12-05 10:00:00"]);

  const none = await run(["live", "--class", EMPTY]);
  assert.equal(none.code, 0, none.stdout);
  assert.equal(none.out.questions, "0 questions in the Live Q&A sessions of class kcxemptclass1");
  assert.equal(none.out.session, "none running");

  const other = await run(["live", "--class", OTHER_CLASS]);
  assert.equal(other.code, 1, other.stdout);
  assert.equal(other.out.code, "NOT_FOUND");
  assert.equal(other.out.error, "class kcxothrclass1 is not among the classes of this account");
});

// ---------------------------------------------------------------------------------------------
// live-qa-upvote

test("live-upvote upvotes a question of the running session, reads it back, keeps it unread, and a repeat is a no-op", async () => {
  const start = counts();
  const r = await run(["live-upvote", "10", "--class", STUDENT, "--fresh"]);
  assert.equal(r.code, 0, r.stdout);
  assert.equal(r.out.result, "upvoted @10 in Live Q&A session l1");
  assert.equal(r.out.target, '@10 "Live question nobody upvoted" in the running Live Q&A session l1 of class kcxstudclass1 (TEST 301)');
  assert.deepEqual(r.out.changed, [
    { what: "upvoted", before: "no", after: "yes: Upvoted!" },
    { what: "upvotes", before: "0 upvotes", after: "1 upvote" },
  ]);
  assert.match(r.out.as_of, /read back from the site after the request/);
  assert.deepEqual(lastParams(UPVOTE), { cid: "kcxpost000010" });
  assert.ok(cls(STUDENT).unread.has("kcxpost000010"), "the question is still unread");
  // The Live Q&A filter and the Unread and Updated lists; a mark, the post, a mark; the upvote; the post, a mark.
  assert.deepEqual(delta(start), { [FILTER]: 1, [FEED]: 1, [MARK_UNREAD]: 3, [GET]: 2, [UPVOTE]: 1 });

  const again = await run(["live-upvote", "10", "--class", STUDENT]);
  assert.equal(again.out.outcome, "no-op", again.stdout);
  assert.equal(again.out.result, "the account already upvoted @10 (Upvoted!) (no-op)");
  assert.equal(world.fake.sent(UPVOTE).length, (start[UPVOTE] ?? 0) + 1, "nothing sent for a no-op");
});

test("live-upvote refuses a question of an ended session, one with upvotes closed and a post that is not a live question; --dry-run sends nothing", async () => {
  const start = counts();
  const ended = await run(["live-upvote", "12", "--class", STUDENT]);
  assert.equal(ended.code, 1, ended.stdout);
  assert.equal(ended.out.code, "FORBIDDEN");
  assert.equal(ended.out.error, "@12 belongs to the Live Q&A session l0, which ended (l1 is running): the page offers Upvote only during the question's own session");

  const closed = await run(["live-upvote", "11", "--class", STUDENT]);
  assert.equal(closed.code, 1, closed.stdout);
  assert.equal(closed.out.error, "upvotes on @11 are closed (Upvotes closed): the page offers no Upvote");

  const notLive = await run(["live-upvote", "13", "--class", STUDENT]);
  assert.equal(notLive.code, 1, notLive.stdout);
  assert.equal(notLive.out.code, "NOT_FOUND");
  assert.equal(notLive.out.error, "@13 is not a question of the Live Q&A sessions of class kcxstudclass1");

  const dry = await run(["live-upvote", "9", "--class", STUDENT, "--dry-run"]);
  assert.equal(dry.code, 0, dry.stdout);
  assert.equal(dry.out.dry_run, "nothing was sent");
  sentNothing(start);
});

// ---------------------------------------------------------------------------------------------
// teammate-search

test("teammates lists the requests open first, then the newest, with their responses, in 2 requests", async () => {
  const start = counts();
  const r = await run(["teammates", "--class", STUDENT, "--fresh"]);
  assert.equal(r.code, 0, r.stdout);
  assert.equal(r.out.about, "Need to form teams? Create a post below to initiate a search and we’ll notify you via email when others respond.");
  // The page counts every request in its heading, the closed ones too.
  assert.equal(r.out.heading, "3 open searches:");
  assert.equal(r.out.count, "3 of 3 requests");
  assert.deepEqual(r.out.requests.map((q: Record<string, string>) => [q.id, q.status, q.seeking, q.mine]), [
    ["kcxteam000002", "Open", "one student", "yes: the Open/Closed switch and Edit are yours"],
    ["kcxteam000001", "Open", "many students", "no"],
    ["kcxteam000003", "Closed", "one student", "no"],
  ]);
  assert.equal(r.out.requests[1].teammates, "with Sample Friend");
  assert.deepEqual(r.out.requests[1].responses, [{ response: "kcxresp000001", name: "Sample Student", email: "student@example.com", date: "12/2/26", text: "I would like to join your team.", mine: "yes" }]);
  assert.equal(r.out.requests[0].responses, "0 responses");
  assert.deepEqual(delta(start), { [TEAMS]: 1, [PAGE_S]: 1 });
  assert.deepEqual(lastParams(TEAMS), { network_id: STUDENT });
});

test("teammates says when a class has no requests", async () => {
  const r = await run(["teammates", "--class", EMPTY]);
  assert.equal(r.code, 0, r.stdout);
  assert.equal(r.out.requests, "0 requests in the teammate search of class kcxemptclass1");
  assert.equal(r.out.heading, undefined, "the page shows no heading without requests");
  assert.match(r.out.help[0], /class-extra teammate-add --about <text> --class kcxemptclass1/);
});

test("teammate-respond and teammate-unrespond add and delete the account's response, with its name and email or the given ones", async () => {
  const start = counts();
  const r = await run(["teammate-respond", "kcxteam000001", "--text", "deneme: I would like to join.", "--name", "Deneme Kisi", "--email", "deneme@example.com", "--class", STUDENT, "--fresh"]);
  assert.equal(r.code, 0, r.stdout);
  assert.equal(r.out.result, "responded to request kcxteam000001 (it had 1 response)");
  assert.equal(r.out.outcome, "applied");
  assert.equal(r.out.changed[0].what, "responses");
  assert.equal(r.out.changed[0].after, "2");
  assert.equal(r.out.changed[1].what, "response");
  const rid = String(r.out.changed[1].after);
  assert.match(rid, /^kcxresp\d+$/);
  assert.deepEqual(delta(start), { [TEAMS]: 1, [PAGE_S]: 1, [RESPOND]: 1 });
  const sent = lastParams(RESPOND) as { group_id: string; response: Record<string, string> };
  assert.equal(sent.group_id, "kcxteam000001");
  assert.deepEqual({ ...sent.response, date: "-" }, { user_id: ME, date: "-", email: "deneme@example.com", name: "Deneme Kisi", response_text: "deneme: I would like to join." });
  assert.match(sent.response.date ?? "", /^\d{1,2}\/\d{1,2}\/\d{2}$/);

  const removed = counts();
  const un = await run(["teammate-unrespond", "kcxteam000001", rid, "--class", STUDENT, "--fresh"]);
  assert.equal(un.code, 0, un.stdout);
  assert.equal(un.out.result, `deleted response ${rid}`);
  assert.deepEqual(un.out.changed, [{ what: "response", before: "there", after: "gone" }]);
  assert.deepEqual(lastParams(UNRESPOND), { group_id: "kcxteam000001", response_id: rid });
  assert.deepEqual(delta(removed), { [TEAMS]: 2, [PAGE_S]: 1, [UNRESPOND]: 1 });
  assert.equal(request(STUDENT, "kcxteam000001").responses[rid], undefined);

  const again = await run(["teammate-unrespond", "kcxteam000001", rid, "--class", STUDENT]);
  assert.equal(again.out.outcome, "no-op", again.stdout);
  assert.equal(world.fake.sent(UNRESPOND).length, (removed[UNRESPOND] ?? 0) + 1, "nothing sent for a no-op");

  const own = await run(["teammate-respond", "kcxteam000002", "--text", "deneme: as the account itself.", "--class", STUDENT]);
  assert.equal(own.code, 0, own.stdout);
  const mine = lastParams(RESPOND) as { response: Record<string, string> };
  assert.equal(mine.response.name, "Sample Student");
  assert.equal(mine.response.email, "student@example.com");
});

test("teammate-status and teammate-edit change the account's own request, read it back, and a repeat is a no-op", async () => {
  const start = counts();
  const closed = await run(["teammate-status", "kcxteam000002", "closed", "--class", STUDENT, "--fresh"]);
  assert.equal(closed.code, 0, closed.stdout);
  assert.equal(closed.out.result, "marked request kcxteam000002 closed");
  assert.deepEqual(closed.out.changed, [{ what: "status", before: "Open", after: "Closed" }]);
  assert.deepEqual(lastParams(TEAM_STATUS), { group_id: "kcxteam000002", status: 0 });
  assert.deepEqual(delta(start), { [TEAMS]: 2, [PAGE_S]: 1, [TEAM_STATUS]: 1 });

  const again = await run(["teammate-status", "kcxteam000002", "closed", "--class", STUDENT]);
  assert.equal(again.out.outcome, "no-op", again.stdout);

  const editClosed = await run(["teammate-edit", "kcxteam000002", "--about", "deneme: still looking for one.", "--class", STUDENT]);
  assert.equal(editClosed.code, 1, editClosed.stdout);
  assert.equal(editClosed.out.error, "request kcxteam000002 is closed: the page offers Edit only on an open request");

  const open = await run(["teammate-status", "kcxteam000002", "open", "--class", STUDENT]);
  assert.deepEqual(open.out.changed, [{ what: "status", before: "Closed", after: "Open" }]);

  const edits = counts();
  const edit = await run(["teammate-edit", "kcxteam000002", "--seeking", "group", "--teammates", "deneme", "--about", "deneme: two of us, one more wanted.", "--class", STUDENT, "--fresh"]);
  assert.equal(edit.code, 0, edit.stdout);
  assert.equal(edit.out.result, "edited request kcxteam000002");
  assert.deepEqual(edit.out.changed, [
    { what: "seeking", before: "one student", after: "many students" },
    { what: "about", before: "Looking for a partner for the lab work.", after: "deneme: two of us, one more wanted." },
    { what: "teammates", before: "-", after: "deneme" },
  ]);
  // As the page's Update: the whole request, the text under about_us for a group.
  assert.deepEqual(lastParams(TEAM_EDIT), { group_id: "kcxteam000002", group: { seekers: 5, status: 1, about_us: "deneme: two of us, one more wanted.", teammates: "deneme", name: "Sample Student", email: "student@example.com" } });
  assert.deepEqual(delta(edits), { [TEAMS]: 2, [PAGE_S]: 1, [TEAM_EDIT]: 1 });

  const same = await run(["teammate-edit", "kcxteam000002", "--about", "deneme: two of us, one more wanted.", "--class", STUDENT]);
  assert.equal(same.out.outcome, "no-op", same.stdout);

  const back = await run(["teammate-edit", "kcxteam000002", "--seeking", "one", "--teammates", "", "--about", "Looking for a partner for the lab work.", "--class", STUDENT]);
  assert.equal(back.code, 0, back.stdout);
  assert.equal(request(STUDENT, "kcxteam000002").about_me, "Looking for a partner for the lab work.");
  assert.equal(request(STUDENT, "kcxteam000002").about_us, undefined);
});

test("teammate-add posts a request as one student with the account's name and email, from the answer's id", async () => {
  const start = counts();
  const r = await run(["teammate-add", "--about", "deneme: looking for a lab partner.", "--class", STUDENT, "--fresh"]);
  assert.equal(r.code, 0, r.stdout);
  assert.equal(r.out.result, "posted a teammate-search request in class kcxstudclass1");
  const changed = Object.fromEntries((r.out.changed as Array<{ what: string; after: string }>).map((c) => [c.what, c.after]));
  assert.match(changed.request ?? "", /^kcxteam\d+$/);
  assert.equal(changed.status, "Open");
  assert.equal(changed.seeking, "one student");
  assert.deepEqual(lastParams(TEAM_ADD), { network_id: STUDENT, group: { status: 1, seekers: 1, name: "Sample Student", email: "student@example.com", teammates: "", about_me: "deneme: looking for a lab partner." } });
  assert.deepEqual(delta(start), { [PAGE_S]: 1, [TEAM_ADD]: 1 });
  assert.ok(cls(STUDENT).teammates.some((one) => one._id === changed.request));
});

test("teammate writes are refused on another's request, on a closed one, for a short text, a bad name and an unknown request; --dry-run sends nothing", async () => {
  const start = counts();
  const others = await run(["teammate-status", "kcxteam000001", "closed", "--class", STUDENT]);
  assert.equal(others.code, 1, others.stdout);
  assert.equal(others.out.code, "FORBIDDEN");
  assert.equal(others.out.error, "request kcxteam000001 is not the account's own: the page shows its author alone the Open/Closed switch");

  const closed = await run(["teammate-respond", "kcxteam000003", "--text", "deneme: I would like to join.", "--class", STUDENT]);
  assert.equal(closed.code, 1, closed.stdout);
  assert.equal(closed.out.error, "request kcxteam000003 is closed: the page offers Respond only on an open request");

  const short = await run(["teammate-respond", "kcxteam000001", "--text", "hi", "--class", STUDENT]);
  assert.equal(short.code, 2, short.stdout);
  assert.match(short.out.error, /Surely you've got more to say\.\.\? \(--text, at least 10 characters\)/);

  const name = await run(["teammate-respond", "kcxteam000001", "--text", "deneme: I would like to join.", "--name", "x", "--class", STUDENT]);
  assert.equal(name.code, 2, name.stdout);
  assert.match(name.out.error, /^Please enter a valid name: 2 to 30 letters/);

  const email = await run(["teammate-add", "--about", "deneme: looking for a lab partner.", "--email", "not-an-address", "--class", STUDENT]);
  assert.equal(email.code, 2, email.stdout);
  assert.match(email.out.error, /^Please enter a valid email, not "not-an-address"/);

  const unknown = await run(["teammate-edit", "kcxteam000099", "--about", "deneme: still looking.", "--class", STUDENT]);
  assert.equal(unknown.code, 1, unknown.stdout);
  assert.equal(unknown.out.code, "NOT_FOUND");
  // In the page's order: open first, the newest first (the one teammate-add posted above leads).
  assert.match(unknown.out.error, /^class kcxstudclass1 has no teammate-search request kcxteam000099; its requests: kcxteam\d+, kcxteam000002, kcxteam000001, kcxteam000003$/);

  for (const args of [
    ["teammate-add", "--about", "deneme: looking for a lab partner.", "--class", STUDENT, "--dry-run"],
    ["teammate-respond", "kcxteam000001", "--text", "deneme: I would like to join.", "--class", STUDENT, "--dry-run"],
    ["teammate-unrespond", "kcxteam000001", "kcxresp000001", "--class", STUDENT, "--dry-run"],
    ["teammate-edit", "kcxteam000002", "--about", "deneme: still looking.", "--class", STUDENT, "--dry-run"],
    ["teammate-status", "kcxteam000002", "closed", "--class", STUDENT, "--dry-run"],
  ]) {
    const dry = await run(args);
    assert.equal(dry.code, 0, dry.stdout);
    assert.equal(dry.out.dry_run, "nothing was sent", args.join(" "));
  }
  sentNothing(start);
});
