import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, beforeEach, test } from "node:test";
import { openWorld, type TestWorld } from "../../../test/e2e/harness.ts";
import { EMPTY, LOCKED, LONG, MY_EMAIL, PAID, STUDENT, type StatsState } from "./fake.ts";

/**
 * End-to-end tests of `pz-axi instr-stats`: the CLI runs as a subprocess against the fake Piazza of
 * fake.ts, and the tests read what an agent reads. parity.md names them by title.
 */
let world: TestWorld;
let site: StatsState;
let scratch: string;

const PAGE = "instr-stats.class-page";
const NUMBERS = "instr-stats.network.get_instructor_stats";
const MORE = "instr-stats.network.get_my_feed";
const STATS = "instr-stats.network.get_stats";
const EXPORT_CLASS = "instr-stats.network.export_class";
const ZIP = "instr-stats.class_statistics_zip";
const POLLS = "instr-stats.bulk_poll_statistics";
const REPORT = "instr-stats.stats_report";
const IDS = [PAGE, NUMBERS, MORE, STATS, EXPORT_CLASS, ZIP, POLLS, REPORT];
const NOTICE = "You will need to upgrade to our paid version to access premium features, including class statistics.";

before(async () => {
  world = await openWorld();
  site = world.stateOf<StatsState>("instr-stats");
  await world.signIn();
  // In a run of every group, other groups' fixtures of the same requests (the class page, get_stats, get_my_feed) load first: these win.
  for (const id of IDS) world.fake.select(id, 1_000_000);
  scratch = mkdtempSync(join(tmpdir(), "instr-stats-"));
});

beforeEach(() => site.reset());

after(async () => {
  // Close first: an assertion that fails before `close()` would leave the fake's servers open.
  const unmatched = world.fake.unmatched.map((r) => `${r.method} ${r.path}`);
  const problems = [...world.fake.problems];
  await world.close();
  rmSync(scratch, { recursive: true, force: true });
  assert.deepEqual(unmatched, []);
  assert.deepEqual(problems, []);
});

const counts = (): Record<string, number> => Object.fromEntries(IDS.map((id) => [id, world.fake.sent(id).length]));
const delta = (start: Record<string, number>): Record<string, number> => Object.fromEntries(Object.entries(counts()).map(([id, n]) => [id, n - (start[id] ?? 0)]).filter(([, n]) => n !== 0));
const lastParams = (id: string): unknown => (world.fake.sent(id).at(-1)?.body as { params?: unknown } | undefined)?.params;
const run = async (args: string[]) => {
  const result = await world.run(["instr-stats", ...args, "--json"]);
  let out: Record<string, any> = {};
  try {
    out = result.json() as Record<string, any>;
  } catch {
    // An error the CLI prints as text: the test looks at stdout.
  }
  return { code: result.code, out, stdout: result.stdout };
};
const folder = (name: string): string => join(scratch, name);
// The CLI runs with TZ=UTC (the harness), so "this computer's time" of the page's date range is UTC there.
const local = (y: number, m: number, d: number, minutes = 0): number => Date.UTC(y, m - 1, d) + minutes * 60_000;
const DEFAULT_INCLUDE = { posts: true, post_edits: false, answers: true, answer_edits: true, followups: true, followup_replies: true, inst_good: false, inst_good_answer: false, inst_good_followup: false, stud_good: false, stud_good_answer: false, stud_good_followup: false, me_good: false, me_good_answer: false, me_good_followup: false, views: false, votes: false, upvotes: false, days_online: true };
const ZONE = "UTC";

test("instr-stats glance prints the instructors' Class at a Glance in two requests: needs attention, the numbers, Live Q&A and the class lock options", async () => {
  const start = counts();
  const { code, out, stdout } = await run(["--class", PAID]);
  assert.equal(code, 0, stdout);
  assert.deepEqual(delta(start), { [PAGE]: 1, [NUMBERS]: 1 });
  assert.equal(out.view, `Class at a Glance of class ${PAID}, as its instructors see it`);
  assert.equal(out.class, "DEN 501: deneme 501, Spring 2027");
  assert.equal(out.role, "professor");
  assert.equal(out.notice, undefined);
  assert.deepEqual(out.attention, [
    { state: "Needs Attention", what: "2 unread posts" },
    { state: "Needs Attention", what: "1 unanswered questions" },
    { state: "Needs Attention", what: "2 unanswered followups" },
  ]);
  assert.equal(out.total_posts, 3);
  assert.equal(out.total_contributions, 6);
  assert.equal(out.avg_response, "2 hr");
  assert.equal(out.students_enrolled, 8);
  assert.equal(out.license_status, "contribution-supported");
  assert.equal(out.instructor_engagement, "4 instructor responses");
  assert.equal(out.student_participation, "7 student responses");
  assert.equal(out.live_qa, "no session running");
  assert.deepEqual(out.actions, [
    { action: "open the unread posts", command: `pz-axi feed --filter unread --class ${PAID}` },
    { action: 'open the posts: each unanswered question is marked "unanswered"', command: `pz-axi feed --class ${PAID}` },
    { action: "open the unresolved followups", command: `pz-axi feed --filter unresolved --class ${PAID}` },
    { action: "LIVE Q&A: host a session", command: `pz-axi instr-live session --class ${PAID}` },
    { action: "Lock this class immediately: no posts allowed", command: `pz-axi instr-class lock posts --class ${PAID}` },
    { action: "Lock this class immediately: block access to all posts", command: `pz-axi instr-class lock block-access --class ${PAID}` },
    { action: "Lock this class immediately: private posts to instructors allowed", command: `pz-axi instr-class lock allow-private --class ${PAID}` },
    { action: "Schedule future lock dates/times", command: `pz-axi instr-class lock-schedule add --from "<YYYY-MM-DD HH:MM>" --to "<YYYY-MM-DD HH:MM>" --class ${PAID}` },
  ]);
});

test("instr-stats glance counts the unread posts over the rest of the feed that the page loads when its first part says more", async () => {
  const start = counts();
  const { code, out, stdout } = await run(["glance", "--class", LONG]);
  assert.equal(code, 0, stdout);
  assert.deepEqual(delta(start), { [PAGE]: 1, [NUMBERS]: 1, [MORE]: 1 });
  // The page's auto-load: the account's saved order, after the 20 posts it has, up to 170.
  assert.deepEqual(lastParams(MORE), { nid: LONG, sort: "updated", offset: 20, limit: 150 });
  assert.deepEqual(out.attention[0], { state: "Needs Attention", what: "6 unread posts" });
  assert.equal(out.avg_response, "1 sec");
  assert.equal(out.students_enrolled, 30);
  assert.equal(out.role, "professor");
});

test("instr-stats glance of an inactive class with no posts: all caught up, N/A, no followups card, the running Live Q&A session and Unlock", async () => {
  const { code, out, stdout } = await run(["--class", EMPTY]);
  assert.equal(code, 0, stdout);
  assert.equal(out.role, "TA");
  assert.equal(out.notice, "This class has been made inactive. Only private posts to instructors will be allowed until an instructor reactivates the class.");
  // The class turns the followups' resolution off, so the page draws two cards.
  assert.deepEqual(out.attention, [
    { state: "All caught up", what: "No unread posts" },
    { state: "All caught up", what: "No unanswered questions" },
  ]);
  assert.equal(out.total_posts, 0);
  assert.equal(out.total_contributions, 0);
  assert.equal(out.avg_response, "N/A");
  assert.equal(out.students_enrolled, 0);
  assert.equal(out.instructor_engagement, "0 instructor responses");
  assert.equal(out.student_participation, "0 student responses");
  assert.equal(out.live_qa, "a session is running: started 2026-12-21 20:00 UTC, ends 2026-12-22 20:00 UTC");
  assert.deepEqual(
    out.actions.map((one: { action: string }) => one.action),
    ["LIVE Q&A: open the running session", "Unlock this class now", "Schedule future lock dates/times"],
  );
  assert.equal(out.actions[1].command, `pz-axi instr-class lock unlock --class ${EMPTY}`);
});

test("instr-stats glance refuses a class where the account is a student and points to feed glance", async () => {
  const { code, stdout } = await run(["--class", STUDENT]);
  assert.equal(code, 1, stdout);
  assert.match(stdout, /FORBIDDEN/);
  assert.match(stdout, new RegExp(`the account is a student in class ${STUDENT}`));
  assert.match(stdout, new RegExp(`pz-axi feed glance --class ${STUDENT}`));
});

test("instr-stats stats prints the Statistics tab's View in two requests and points to the class report and the exports", async () => {
  const start = counts();
  const { code, out, stdout } = await run(["stats", "--class", PAID, "--fresh"]);
  assert.equal(code, 0, stdout);
  assert.deepEqual(delta(start), { [PAGE]: 1, [STATS]: 1 });
  assert.deepEqual(lastParams(STATS), { nid: PAID });
  // The page charts every day but the last.
  assert.deepEqual(out.usage_trends.days, [
    { day: "2026-12-19", unique_users: 2, posts: 1 },
    { day: "2026-12-20", unique_users: 3, posts: 2 },
  ]);
  assert.deepEqual(out.class_at_a_glance, { total_posts: 3, total_contributions: 6, uncredited_contributions: 1, instructors_responses: 4, avg_response_time: "2 hr" });
  assert.deepEqual(out.top_student_contributors, [
    { rank: 1, name: "Sample Student 6", contributions: 5, days_online: 6 },
    { rank: 2, name: "Sample Student 5", contributions: 4, days_online: 5 },
  ]);
  assert.deepEqual(out.top_student_askers, [{ name: "Sample Student 6", email: "student6@example.edu", questions_asked: 2 }]);
  assert.equal(out.top_good_question_askers, undefined);
  assert.deepEqual(out.instructor_participation, [{ name: "Sample Instructor", email: MY_EMAIL, days_online: 9, posts_viewed: 30, contributions: 4 }]);
  // Five students posted, so the page shows the Student Participation Report, most active first.
  assert.equal(out.student_participation.length, 6);
  assert.equal(out.student_participation[0].name, "Sample Student 6");
  assert.equal(out.note, undefined);
  assert.equal(out.actions[0].command, `pz-axi instr-stats report --class ${PAID}`);
  assert.ok(out.actions.some((one: { command: string }) => one.command.startsWith("pz-axi instr-stats export <what>")), stdout);
  // The class page is kept 10 minutes: the same view again asks only for the statistics.
  const again = counts();
  const second = await run(["stats", "--class", PAID]);
  assert.equal(second.code, 0, second.stdout);
  assert.deepEqual(delta(again), { [STATS]: 1 });
});

test("instr-stats stats of a class with no activity yet: no data to show, no contributors, the page's note", async () => {
  const { code, out, stdout } = await run(["stats", "--class", EMPTY, "--fresh"]);
  assert.equal(code, 0, stdout);
  assert.equal(out.usage_trends, "No data to show");
  assert.equal(out.top_student_contributors, "No contributors found");
  assert.equal(out.class_at_a_glance.avg_response_time, "N/A");
  assert.equal(out.class_at_a_glance.total_posts, 0);
  assert.equal(out.note, "More stats will be displayed here as class activity increases.");
});

test("instr-stats stats, export, export-class and report refuse a class without the statistics licence after the class page alone, with the page's notice", async () => {
  const start = counts();
  for (const args of [["stats"], ["export", "activity"], ["export", "poll-participation"], ["export-class"], ["export-class", "--dry-run"], ["report"]]) {
    const { code, stdout } = await run([...args, "--class", LOCKED, "--fresh"]);
    assert.equal(code, 1, `${args.join(" ")}: ${stdout}`);
    assert.match(stdout, /FORBIDDEN/);
    assert.ok(stdout.includes(NOTICE), stdout);
  }
  // Only the class page was read; nothing of the Statistics tab was asked.
  assert.deepEqual(delta(start), { [PAGE]: 6 });
  // A student's class is the student's page: class-extra stats.
  const student = await run(["stats", "--class", STUDENT, "--fresh"]);
  assert.equal(student.code, 1, student.stdout);
  assert.match(student.stdout, new RegExp(`pz-axi class-extra stats --class ${STUDENT}`));
});

test("instr-stats export activity sends what the page's exporter sends (date range, chosen kinds, tally) as JSON text and saves the CSV answer once", async () => {
  site.exportAnswer = "csv";
  const out = folder("activity");
  const start = counts();
  const first = await run(["export", "activity", "--class", PAID, "--from", "2026-12-01", "--to", "2026-12-15T18:00", "--count", "posts,answers,poll-votes", "--tally", "tally", "--out", out]);
  assert.equal(first.code, 0, first.stdout);
  assert.deepEqual(delta(start), { [PAGE]: 1, [ZIP]: 1 });
  const sent = site.exports.at(-1);
  assert.ok(sent);
  assert.equal(sent.contentType, "text/plain;charset=UTF-8");
  assert.equal(sent.api, "network.export_stats");
  assert.equal(sent.name, "general");
  assert.equal(sent.nid, PAID);
  assert.deepEqual(sent.params, {
    nid: PAID,
    export_type: "once",
    tally_type: "sum",
    timezone: ZONE,
    // "Poll votes" is the page's box with the key `include`; days_online has no box and stays on.
    include: { ...Object.fromEntries(Object.keys(DEFAULT_INCLUDE).map((k) => [k, false])), posts: true, answers: true, days_online: true, include: true },
    export_from_date: "12/01/2026",
    export_from: local(2026, 12, 1),
    export_to_date: "12/15/2026",
    export_to_time: 1080,
    export_to: local(2026, 12, 15, 1080),
  });
  assert.equal(first.out.result, "saved");
  assert.equal(first.out.file, join(out, "den501_general.csv"));
  assert.equal(first.out.first_line, "name,email,posts");
  assert.equal(first.out.lines, 3);
  assert.match(readFileSync(join(out, "den501_general.csv"), "utf8"), /^name,email,posts\n/);
  // The same export again finds the same file: nothing is overwritten.
  const second = await run(["export", "activity", "--class", PAID, "--from", "2026-12-01", "--to", "2026-12-15T18:00", "--count", "posts,answers,poll-votes", "--tally", "tally", "--out", out]);
  assert.equal(second.code, 0, second.stdout);
  assert.equal(second.out.result, "already exported: the same file is in the folder (no-op)");
  assert.deepEqual(readdirSync(out), ["den501_general.csv"]);
});

test("instr-stats export refuses to save a binary answer (a zip) instead of saving it broken, and says how to get it on the page", async () => {
  const out = folder("views");
  const { code, out: o, stdout } = await run(["export", "views", "--class", PAID, "--out", out]);
  assert.equal(code, 1, stdout);
  assert.equal(o.code, "PZ_ERROR");
  assert.match(o.error, /came back as a binary file \(application\/zip, "den501_view\.zip"\); this tool keeps only text answers of this request, so nothing was saved/);
  assert.deepEqual(o.help, ["Export it on the page: Statistics, Export, Export Post Views"]);
  assert.equal(existsSync(out), false);
  const sent = site.exports.at(-1);
  assert.equal(sent?.api, "network.export_views");
  assert.equal(sent?.name, "view");
  assert.deepEqual(sent?.params, { nid: PAID, export_type: "once", tally_type: "unique", timezone: ZONE, include: DEFAULT_INCLUDE });
});

test("instr-stats export folders, threads, live and poll-timestamps add what each exporter of the page adds; a wrong choice is refused before any export", async () => {
  site.exportAnswer = "csv";
  const cases: Array<[string[], string, string, Record<string, unknown>]> = [
    [["folders", "--folders", "hw1,exam"], "network.export_stats", "folder", { folders: ["hw1", "exam"] }],
    [["folders", "--all-folders"], "network.export_stats", "folder", { all_folders: true, folders: ["hw1", "hw2", "exam"] }],
    [["threads", "--posts", "@3,2,@3", "--subjects", "odev", "--subjects", " odev "], "network.export_stats", "thread", { post_nrs: ["3", "2"], subjects: ["odev"] }],
    [["live", "--sessions", "l1"], "network.export_stats", "live", { live_map: { l1: "2026-12-08 09:30:00" }, live: ["l1"] }],
    [["poll-timestamps"], "network.export_views", "poll", {}],
  ];
  const before = counts();
  for (const [args, api, name, extra] of cases) {
    const { code, stdout } = await run(["export", ...args, "--class", PAID, "--out", folder(`case-${name}-${args.length}`)]);
    assert.equal(code, 0, `${args.join(" ")}: ${stdout}`);
    const sent = site.exports.at(-1);
    assert.equal(sent?.api, api);
    assert.equal(sent?.name, name);
    assert.deepEqual(sent?.params, { nid: PAID, export_type: "once", tally_type: "unique", timezone: ZONE, include: DEFAULT_INCLUDE, ...extra });
  }
  const start = counts();
  const refusals: Array<[string[], RegExp]> = [
    [["folders", "--folders", "nope"], /class kinststat001 has no folder 'nope'/],
    [["folders"], /name the folders with --folders <names>, or give --all-folders/],
    [["threads"], /name the posts with --posts <numbers> or --subjects <text>/],
    [["live"], /The sessions of class kinststat001: l0 \(started 2026-12-01 09:00:00 UTC\), l1 \(started 2026-12-08 09:30:00 UTC\)/],
    [["live", "--sessions", "l9"], /class kinststat001 has no Live Q&A session l9/],
  ];
  for (const [args, message] of refusals) {
    const { code, out: o, stdout } = await run(["export", ...args, "--class", PAID]);
    assert.equal(code, args.includes("nope") ? 1 : 2, `${args.join(" ")}: ${stdout}`);
    assert.match([o.error, ...(o.help ?? [])].join("\n"), message);
  }
  // Usage mistakes that need no class are refused before any request.
  for (const args of [["views", "--count", "posts"], ["activity", "--count", "likes"], ["activity", "--from", "2026-12-01T09:30"], ["activity", "--from", "2026-12-10", "--to", "2026-12-01"], ["threads", "--folders", "hw1"]]) {
    const { code, stdout } = await run(["export", ...args, "--class", PAID]);
    assert.equal(code, 2, `${args.join(" ")}: ${stdout}`);
  }
  // None of the refused ones reached the export: one export for each case above.
  assert.equal(delta(start)[ZIP], undefined);
  assert.equal(delta(before)[ZIP], cases.length);
});

test("instr-stats export poll-participation fetches the page's link for today's day and saves the file", async () => {
  const out = folder("polls");
  const start = counts();
  const { code, out: o, stdout } = await run(["export", "poll-participation", "--class", PAID, "--out", out]);
  assert.equal(code, 0, stdout);
  assert.equal(delta(start)[POLLS], 1);
  const now = new Date();
  assert.equal(site.pollDays.at(-1), `${now.toLocaleString("en-US", { month: "short", timeZone: "UTC" })}-${String(now.getUTCDate()).padStart(2, "0")}`);
  assert.equal(o.file, join(out, `${PAID}_polls.csv`));
  assert.equal(o.first_line, "poll,question,answer,votes");
});

test("instr-stats export --dry-run reads the class and prints the exact export request without sending it", async () => {
  const start = counts();
  const { code, out, stdout } = await run(["export", "threads", "--posts", "3", "--class", PAID, "--dry-run"]);
  assert.equal(code, 0, stdout);
  assert.equal(delta(start)[ZIP], undefined);
  assert.equal(out.dry_run, "nothing was sent");
  assert.equal(out.target, `class ${PAID} (DEN 501): Statistics, Export, Export Participation by Thread(s) (posts @3)`);
  assert.equal(out.would_send.request, "POST /class_statistics_zip");
  assert.deepEqual(out.would_send.body, { api: "network.export_stats", name: "thread", nid: PAID, params: { nid: PAID, export_type: "once", tally_type: "unique", timezone: ZONE, include: DEFAULT_INCLUDE, post_nrs: ["3"], subjects: [] } });
});

test("instr-stats export-class starts Export Class Content and says where Piazza sends the link; --dry-run sends nothing", async () => {
  const dry = await run(["export-class", "--class", PAID, "--dry-run"]);
  assert.equal(dry.code, 0, dry.stdout);
  assert.equal(dry.out.dry_run, "nothing was sent");
  assert.deepEqual(dry.out.would_send.body, { method: "network.export_class", params: { nid: PAID } });
  assert.deepEqual(site.exportedClasses, []);
  const start = counts();
  const { code, out, stdout } = await run(["export-class", "--class", PAID]);
  assert.equal(code, 0, stdout);
  // A write decides on the class page as the site has it now, so it is read again.
  assert.deepEqual(delta(start), { [PAGE]: 1, [EXPORT_CLASS]: 1 });
  assert.deepEqual(lastParams(EXPORT_CLASS), { nid: PAID });
  assert.deepEqual(site.exportedClasses, [PAID]);
  assert.equal(out.outcome, "accepted");
  assert.ok(String(out.result).includes(`A link to the export file will be sent to your email: ${MY_EMAIL}`), stdout);
});

test("instr-stats report prints the class report page as its text, without its scripts", async () => {
  const start = counts();
  const { code, out, stdout } = await run(["report", "--class", PAID]);
  assert.equal(code, 0, stdout);
  assert.equal(delta(start)[REPORT], 1);
  assert.equal(out.page, `https://piazza.com/stats/report/${PAID}`);
  assert.equal(out.title, "Class Report");
  assert.deepEqual(out.text, ["# DEN 501 Class Report", "Total posts: 3", "| Name | Posts |", "| --- | --- |", "| Sample Student 6 | 5 |"]);
  assert.ok(!stdout.includes("hidden"), stdout);
});
