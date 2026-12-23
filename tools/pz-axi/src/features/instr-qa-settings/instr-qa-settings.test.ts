import assert from "node:assert/strict";
import { after, before, beforeEach, test } from "node:test";
import { openWorld, rpcError, type TestWorld } from "../../../test/e2e/harness.ts";
import { PLAIN, PROF, STUDENT, TA, type QaState } from "./fake.ts";

/**
 * End-to-end tests of `pz-axi instr-qa-settings`: the CLI runs as a subprocess against the fake
 * Piazza of fake.ts, and the tests read what an agent reads. parity.md names them by title.
 */
let world: TestWorld;
let site: QaState;

const PAGE = "class-manage";
const UPDATE = "instr-qa-settings.network.update";
const IDS = [PAGE, UPDATE];

before(async () => {
  world = await openWorld();
  site = world.stateOf<QaState>("instr-qa-settings");
  await world.signIn();
  // In a run of every group, other groups' fixtures of the same requests (the Manage Class page, network.update) load first: these win.
  for (const id of IDS) world.fake.select(id, 1_000_000);
});

beforeEach(() => site.reset());

after(async () => {
  // Close first: an assertion that fails before `close()` would leave the fake's servers open.
  const unmatched = world.fake.unmatched.map((r) => `${r.method} ${r.path}`);
  const problems = [...world.fake.problems];
  await world.close();
  assert.deepEqual(unmatched, []);
  assert.deepEqual(problems, []);
});

const counts = (): Record<string, number> => Object.fromEntries(IDS.map((id) => [id, world.fake.sent(id).length]));
const delta = (start: Record<string, number>): Record<string, number> => Object.fromEntries(Object.entries(counts()).map(([id, n]) => [id, n - (start[id] ?? 0)]).filter(([, n]) => n !== 0));
const lastParams = (id: string): unknown => (world.fake.sent(id).at(-1)?.body as { params?: unknown } | undefined)?.params;
const run = async (args: string[]) => {
  const result = await world.run(["instr-qa-settings", ...args, "--json"]);
  let out: Record<string, any> = {};
  try {
    out = result.json() as Record<string, any>;
  } catch {
    // An error the CLI prints as text: the test looks at stdout.
  }
  return { code: result.code, out, stdout: result.stdout };
};
type Net = Record<string, any>;
const net = (nid: string): Net => (site.user.networks as Net[]).find((one) => one.id === nid) as Net;
const config = (nid: string): Net => net(nid).config as Net;
const states = (out: Record<string, any>): Array<[string, string]> => (out.actions as Net[]).map((one) => [one.action, one.state]);

/** One save: 3 requests, the params sent, applied, the change read back. */
async function saves(args: string[], params: Record<string, unknown>, changed: Array<{ what: string; before: string; after: string }>) {
  const start = counts();
  const { code, out, stdout } = await run([...args, "--class", PROF]);
  assert.equal(code, 0, stdout);
  assert.deepEqual(delta(start), { [PAGE]: 2, [UPDATE]: 1 });
  assert.deepEqual(lastParams(UPDATE), { id: PROF, ...params });
  assert.equal(out.outcome, "applied", stdout);
  assert.deepEqual(out.changed, changed);
  return out;
}

/** A refusal before anything is saved: exit 2, the sentence, no save. */
async function refused(args: string[], sentence: RegExp) {
  const start = counts();
  const { code, out, stdout } = await run(args);
  assert.equal(code, 2, stdout);
  assert.equal(out.code, "VALIDATION_ERROR", stdout);
  assert.match(out.error, sentence);
  assert.equal(delta(start)[UPDATE], undefined);
}

// ---------------------------------------------------------------------------------------------
// instr-settings-qa

test("instr-qa-settings show lists the class's Q&A settings in the page's order, Enabled, Disabled or their value, with what each means and the command that changes it, in 1 request", async () => {
  const start = counts();
  const { code, out, stdout } = await run(["show", "--class", PROF]);
  assert.equal(code, 0, stdout);
  assert.deepEqual(delta(start), { [PAGE]: 1 });
  assert.equal(out.view, `Customize Q&A of class ${PROF}, Q&A Settings in the page's order`);
  assert.equal(out.class, "DEN 310: deneme 310, Spring 2027");
  assert.equal(out.about, "Fine tune your class Q&A by enabling private or anonymous posts.");
  assert.equal(out.count, "19 of 19 settings");
  assert.deepEqual(states(out), [
    ["Posting Anonymously", "Enabled"],
    ["Private Posts", "Enabled"],
    ["Private Posts as Default", "Disabled"],
    ["Only Allow Private Posts", "Disabled"],
    ["Syntax Highlighting within <pre> tags", "Enabled"],
    ["Runnable Code Snippets", "Enabled"],
    ["Default programming language", "JavaScript"],
    ["Student Polls", "Enabled"],
    ["Context-Aware Copy-Paste", "Disabled"],
    ["Instructor Tagging in Posts", "Enabled"],
    ["Students can tag instructors", "Disabled"],
    ["Collaborative Post Editing for Students", "Enabled"],
    ["Duplicate Post Suggestions", "Enabled"],
    ["Resolved/Unresolved Toggle on Followups", "Enabled"],
    ["Reading List", "Enabled"],
    ["Timer Delays", "Disabled"],
    ["AI Summaries: Language", "English (default)"],
    ["AI Summaries: Followup Summarization", "Enabled"],
    ["AI Summaries: Folder Summarization", "Enabled"],
  ]);
  assert.equal(out.actions[0].means, 'If Enabled: Students can show up as "Anonymous" to both classmates and instructors. If Disabled: Students can show up as "Anonymous" to classmates, but not to instructors.');
  assert.equal(out.actions[0].command, `pz-axi instr-qa-settings anonymity off --class ${PROF}`);
  assert.equal(out.actions[8].command, `pz-axi instr-qa-settings copy-paste on --class ${PROF}`);
  assert.equal(out.actions[6].command, `pz-axi instr-qa-settings code-language <Bash|C|C#|C++|Java|JavaScript|Kotlin|PHP|Perl|Python|R|Racket|Ruby|Swift|VB> --class ${PROF}`);
  assert.match(out.actions[17].means, /^If Enabled: Posts with 5\+ followups will have the ability to summarize them \(Any post with 5 or more followup comments/);
  assert.deepEqual(out.not_shown, ["Default timer length, Default to timer on: shown only while Timer Delays is Enabled"]);
});

test("instr-qa-settings show of a class without anonymous or private posts, with code snippets and tagging off and AI Summaries off for the school, lists only what the page shows and says what it hides", async () => {
  const { code, out, stdout } = await run(["show", "--class", PLAIN]);
  assert.equal(code, 0, stdout);
  assert.equal(out.count, "11 of 11 settings");
  assert.deepEqual(states(out), [
    ["Private Posts", "Disabled"],
    ["Syntax Highlighting within <pre> tags", "Enabled"],
    ["Runnable Code Snippets", "Disabled"],
    ["Student Polls", "Enabled"],
    ["Context-Aware Copy-Paste", "Disabled"],
    ["Instructor Tagging in Posts", "Disabled"],
    ["Collaborative Post Editing for Students", "Enabled"],
    ["Duplicate Post Suggestions", "Disabled"],
    ["Resolved/Unresolved Toggle on Followups", "Enabled"],
    ["Reading List", "Disabled"],
    ["Timer Delays", "Disabled"],
  ]);
  assert.deepEqual(out.not_shown, [
    'Posting Anonymously: the class has no anonymous posts at all (anonymity "no"), so the page shows no switch',
    "Private Posts as Default, Only Allow Private Posts: shown only while Private Posts is Enabled",
    "Default programming language: shown only while Runnable Code Snippets is Enabled",
    "Students can tag instructors: shown only while Instructor Tagging in Posts is Enabled",
    "Default timer length, Default to timer on: shown only while Timer Delays is Enabled",
    "AI Summaries: turned off for the school of the class",
  ]);
});

test("instr-qa-settings show prints the timer's length and default, a greyed-out Private Posts as Default, a saved language and a summary language as the page shows them", async () => {
  Object.assign(config(PROF), { timer: { enabled: true, default: true, delay: 16 }, private_posts_only: true, default_posts_to_private: true, default_coding_language: "116", summarize_language: "German" });
  const { code, out, stdout } = await run(["show", "--class", PROF]);
  assert.equal(code, 0, stdout);
  const rows = Object.fromEntries((out.actions as Net[]).map((one) => [one.action, one]));
  assert.equal(rows["Timer Delays"].state, "Enabled");
  assert.equal(rows["Default timer length"].state, "8 hours");
  assert.equal(rows["Default to timer on"].state, "Enabled");
  assert.equal(rows["Default to timer on"].command, `pz-axi instr-qa-settings timer on --default off --class ${PROF}`);
  assert.equal(rows["Private Posts as Default"].state, "Enabled");
  assert.match(rows["Private Posts as Default"].means, /\(Greyed out while Only Allow Private Posts is Enabled: the command switches that off first\.\)$/);
  assert.equal(rows["Private Posts as Default"].command, `pz-axi instr-qa-settings private-only off --class ${PROF}`);
  assert.equal(rows["Default programming language"].state, "Python");
  assert.equal(rows["AI Summaries: Language"].state, "German");
  assert.equal(out.count, "21 of 21 settings");
  assert.equal(out.not_shown, undefined);
});

test("instr-qa-settings show refuses a class the account studies in and a class that is not the account's; a TA sees the settings", async () => {
  const student = await run(["show", "--class", STUDENT]);
  assert.equal(student.code, 1, student.stdout);
  assert.match(student.stdout, /FORBIDDEN/);
  assert.match(student.stdout, /Manage Class \(Customize Q&A\) is shown only to its instructors/);
  const unknown = await run(["show", "--class", "kfakeqas0099"]);
  assert.equal(unknown.code, 1, unknown.stdout);
  assert.match(unknown.stdout, /NOT_FOUND/);
  const ta = await run(["--class", TA]);
  assert.equal(ta.code, 0, ta.stdout);
  assert.equal(ta.out.count, "19 of 19 settings");
});

// ---------------------------------------------------------------------------------------------
// instr-qa-anonymity

test("instr-qa-settings anonymity off saves anonymity stud alone and reads Posting Anonymously back Disabled, in 3 requests; on puts full back", async () => {
  const off = await saves(["anonymity", "off"], { anonymity: "stud" }, [{ what: "posting_anonymously", before: "Enabled", after: "Disabled" }]);
  assert.equal(net(PROF).anonymity, "stud");
  assert.deepEqual(off.help, [`Run \`pz-axi instr-qa-settings anonymity on --class ${PROF}\` to switch it back`]);
  await saves(["anonymity", "on"], { anonymity: "full" }, [{ what: "posting_anonymously", before: "Disabled", after: "Enabled" }]);
  assert.equal(net(PROF).anonymity, "full");
});

test("instr-qa-settings anonymity is refused for a class without anonymous posts and for a word other than on or off, before anything is saved", async () => {
  await refused(["anonymity", "off", "--class", PLAIN], /has no anonymous posts at all \(anonymity "no"\): the page shows no Posting Anonymously switch/);
  await refused(["anonymity", "stud", "--class", PROF], /Posting Anonymously is on or off, not 'stud'/);
});

// ---------------------------------------------------------------------------------------------
// instr-qa-private-posts

test("instr-qa-settings private-posts off saves private_posts no and clears its two options as the page does; on saves yes alone", async () => {
  Object.assign(config(PROF), { default_posts_to_private: true, private_posts_only: true });
  const off = await saves(["private-posts", "off"], { private_posts: "no", default_posts_to_private: false, config: { private_posts_only: false } }, [
    { what: "private_posts", before: "Enabled", after: "Disabled" },
    { what: "private_posts_as_default", before: "Enabled", after: "Disabled" },
    { what: "only_allow_private_posts", before: "Enabled", after: "Disabled" },
  ]);
  assert.deepEqual(off.help, [
    `Run \`pz-axi instr-qa-settings private-posts on --class ${PROF}\` to switch it back`,
    `Then run \`pz-axi instr-qa-settings private-only on --class ${PROF}\`: Only Allow Private Posts was Enabled and is cleared with it`,
  ]);
  await saves(["private-posts", "on"], { private_posts: "yes" }, [{ what: "private_posts", before: "Disabled", after: "Enabled" }]);
  assert.equal(net(PROF).private_posts, "yes");
});

test("instr-qa-settings private-posts off with both options off sends private_posts alone; on when it is on is a no-op after 1 request", async () => {
  await saves(["private-posts", "off"], { private_posts: "no" }, [{ what: "private_posts", before: "Enabled", after: "Disabled" }]);
  site.reset();
  const start = counts();
  const same = await run(["private-posts", "on", "--class", PROF]);
  assert.equal(same.code, 0, same.stdout);
  assert.equal(same.out.outcome, "no-op");
  assert.equal(same.out.result, `Private Posts is already Enabled in class ${PROF} (no-op)`);
  assert.deepEqual(delta(start), { [PAGE]: 1 });
});

// ---------------------------------------------------------------------------------------------
// instr-qa-private-default

test("instr-qa-settings private-default on saves default_posts_to_private at the top level and reads it back from config; off puts it back", async () => {
  await saves(["private-default", "on"], { default_posts_to_private: true }, [{ what: "private_posts_as_default", before: "Disabled", after: "Enabled" }]);
  assert.equal(config(PROF).default_posts_to_private, true);
  assert.equal(net(PROF).default_posts_to_private, undefined);
  await saves(["private-default", "off"], { default_posts_to_private: false }, [{ what: "private_posts_as_default", before: "Enabled", after: "Disabled" }]);
});

test("instr-qa-settings private-default is refused while Private Posts is off or Only Allow Private Posts is on, before anything is saved", async () => {
  await refused(["private-default", "on", "--class", PLAIN], /Private Posts is Disabled in class kfakeqas0004: the page shows its options only while it is Enabled/);
  Object.assign(config(PROF), { private_posts_only: true, default_posts_to_private: true });
  await refused(["private-default", "off", "--class", PROF], /Only Allow Private Posts is Enabled in class kfakeqas0001: the page greys out Private Posts as Default/);
});

// ---------------------------------------------------------------------------------------------
// instr-qa-private-only

test("instr-qa-settings private-only on saves config.private_posts_only and checks Private Posts as Default as the page does; off leaves the default checked", async () => {
  const on = await saves(["private-only", "on"], { config: { private_posts_only: true }, default_posts_to_private: true }, [
    { what: "only_allow_private_posts", before: "Disabled", after: "Enabled" },
    { what: "private_posts_as_default", before: "Disabled", after: "Enabled" },
  ]);
  assert.deepEqual(on.help, [
    `Run \`pz-axi instr-qa-settings private-only off --class ${PROF}\` to switch it back`,
    `Then run \`pz-axi instr-qa-settings private-default off --class ${PROF}\`: the page checked Private Posts as Default with this change`,
  ]);
  const off = await saves(["private-only", "off"], { config: { private_posts_only: false } }, [{ what: "only_allow_private_posts", before: "Enabled", after: "Disabled" }]);
  assert.equal(config(PROF).default_posts_to_private, true);
  assert.deepEqual(off.help, [`Run \`pz-axi instr-qa-settings private-only on --class ${PROF}\` to switch it back`]);
});

test("instr-qa-settings private-only is refused in a class without private posts; off when it is off is a no-op after 1 request", async () => {
  await refused(["private-only", "on", "--class", PLAIN], /Private Posts is Disabled in class kfakeqas0004/);
  const start = counts();
  const same = await run(["private-only", "off", "--class", PROF]);
  assert.equal(same.code, 0, same.stdout);
  assert.equal(same.out.outcome, "no-op");
  assert.deepEqual(delta(start), { [PAGE]: 1 });
});

// ---------------------------------------------------------------------------------------------
// The switches with one key each

test("instr-qa-settings copy-paste on saves enable_context_paste at the top level and reads it back from config; off puts it back", async () => {
  await saves(["copy-paste", "on"], { enable_context_paste: true }, [{ what: "context_aware_copy_paste", before: "Disabled", after: "Enabled" }]);
  assert.equal(config(PROF).enable_context_paste, true);
  await saves(["copy-paste", "off"], { enable_context_paste: false }, [{ what: "context_aware_copy_paste", before: "Enabled", after: "Disabled" }]);
});

test("instr-qa-settings syntax off saves disable_syntax true at the top level and reads it back from config; on puts it back", async () => {
  await saves(["syntax", "off"], { disable_syntax: true }, [{ what: "syntax_highlighting", before: "Enabled", after: "Disabled" }]);
  assert.equal(config(PROF).disable_syntax, true);
  await saves(["syntax", "on"], { disable_syntax: false }, [{ what: "syntax_highlighting", before: "Disabled", after: "Enabled" }]);
});

test("instr-qa-settings tagging off saves disable_mentions and student-tagging on saves enable_mentions_students; student-tagging is refused while tagging is off", async () => {
  await saves(["student-tagging", "on"], { enable_mentions_students: true }, [{ what: "students_can_tag_instructors", before: "Disabled", after: "Enabled" }]);
  assert.equal(config(PROF).enable_mentions_students, true);
  await saves(["tagging", "off"], { disable_mentions: true }, [{ what: "instructor_tagging", before: "Enabled", after: "Disabled" }]);
  // As on the page, turning tagging off leaves the students' option as it was; the page hides it.
  assert.equal(config(PROF).enable_mentions_students, true);
  await refused(["student-tagging", "off", "--class", PROF], /Instructor Tagging in Posts is Disabled in class kfakeqas0001: the page shows "Students can tag instructors" only while it is Enabled/);
  await saves(["tagging", "on"], { disable_mentions: false }, [{ what: "instructor_tagging", before: "Disabled", after: "Enabled" }]);
  await saves(["student-tagging", "off"], { enable_mentions_students: false }, [{ what: "students_can_tag_instructors", before: "Enabled", after: "Disabled" }]);
});

test("instr-qa-settings student-edit off saves config.disable_student_edit_post alone; on puts it back", async () => {
  await saves(["student-edit", "off"], { config: { disable_student_edit_post: true } }, [{ what: "collaborative_post_editing", before: "Enabled", after: "Disabled" }]);
  assert.equal(config(PROF).show_dupes, true, "the rest of config is kept: the site merges it");
  await saves(["student-edit", "on"], { config: { disable_student_edit_post: false } }, [{ what: "collaborative_post_editing", before: "Disabled", after: "Enabled" }]);
});

test("instr-qa-settings student-polls off saves config.disable_student_polls alone; on puts it back", async () => {
  await saves(["student-polls", "off"], { config: { disable_student_polls: true } }, [{ what: "student_polls", before: "Enabled", after: "Disabled" }]);
  await saves(["student-polls", "on"], { config: { disable_student_polls: false } }, [{ what: "student_polls", before: "Disabled", after: "Enabled" }]);
});

test("instr-qa-settings duplicates off saves config.show_dupes false alone; on puts it back", async () => {
  await saves(["duplicates", "off"], { config: { show_dupes: false } }, [{ what: "duplicate_post_suggestions", before: "Enabled", after: "Disabled" }]);
  await saves(["duplicates", "on"], { config: { show_dupes: true } }, [{ what: "duplicate_post_suggestions", before: "Disabled", after: "Enabled" }]);
});

test("instr-qa-settings followup-resolve off saves config.disable_followup_resolve alone; on puts it back", async () => {
  await saves(["followup-resolve", "off"], { config: { disable_followup_resolve: true } }, [{ what: "resolved_unresolved_toggle", before: "Enabled", after: "Disabled" }]);
  await saves(["followup-resolve", "on"], { config: { disable_followup_resolve: false } }, [{ what: "resolved_unresolved_toggle", before: "Disabled", after: "Enabled" }]);
});

test("instr-qa-settings reading-list off saves config.must_read false alone; on puts it back", async () => {
  await saves(["reading-list", "off"], { config: { must_read: false } }, [{ what: "reading_list", before: "Enabled", after: "Disabled" }]);
  await saves(["reading-list", "on"], { config: { must_read: true } }, [{ what: "reading_list", before: "Disabled", after: "Enabled" }]);
});

// ---------------------------------------------------------------------------------------------
// instr-qa-code-runner

test("instr-qa-settings code-runner off saves config.code_runner_disabled; code-language saves the language's id as text, by name or by id; on and JavaScript put them back", async () => {
  await saves(["code-language", "python"], { config: { default_coding_language: "116" } }, [{ what: "default_programming_language", before: "JavaScript", after: "Python" }]);
  const back = await saves(["code-language", "35"], { config: { default_coding_language: "35" } }, [{ what: "default_programming_language", before: "Python", after: "JavaScript" }]);
  assert.deepEqual(back.help, [`Run \`pz-axi instr-qa-settings code-language Python --class ${PROF}\` to put the old language back`]);
  await saves(["code-runner", "off"], { config: { code_runner_disabled: true } }, [{ what: "runnable_code_snippets", before: "Enabled", after: "Disabled" }]);
  await saves(["code-runner", "on"], { config: { code_runner_disabled: false } }, [{ what: "runnable_code_snippets", before: "Disabled", after: "Enabled" }]);
});

test("instr-qa-settings code-language refuses a language the page's select does not offer, and any language while Runnable Code Snippets is off; the language it has is a no-op", async () => {
  await refused(["code-language", "Fortran", "--class", PROF], /'Fortran' is not a language of the page's select/);
  await refused(["code-language", "Python", "--class", PLAIN], /Runnable Code Snippets is Disabled in class kfakeqas0004: the page shows the default programming language only while it is Enabled/);
  const start = counts();
  const same = await run(["code-language", "JavaScript", "--class", PROF]);
  assert.equal(same.code, 0, same.stdout);
  assert.equal(same.out.outcome, "no-op");
  assert.deepEqual(delta(start), { [PAGE]: 1 });
});

// ---------------------------------------------------------------------------------------------
// instr-qa-timer

test("instr-qa-settings timer on saves the whole config.timer object with its length in half hours; a new length keeps the default; off saves an empty timer", async () => {
  await saves(["timer", "on", "--length", "2h", "--default", "on"], { config: { timer: { enabled: true, default: true, delay: 4 } } }, [
    { what: "timer_delays", before: "Disabled", after: "Enabled" },
    { what: "default_timer_length", before: "-", after: "2 hours" },
    { what: "default_to_timer_on", before: "-", after: "Enabled" },
  ]);
  const length = await saves(["timer", "on", "--length", "24h"], { config: { timer: { enabled: true, default: true, delay: 48 } } }, [{ what: "default_timer_length", before: "2 hours", after: "24 hours" }]);
  assert.deepEqual(length.help, [`Run \`pz-axi instr-qa-settings timer on --length 2h --default on --class ${PROF}\` to put the old timer back`]);
  const off = await saves(["timer", "off"], { config: { timer: {} } }, [
    { what: "timer_delays", before: "Enabled", after: "Disabled" },
    { what: "default_timer_length", before: "24 hours", after: "-" },
    { what: "default_to_timer_on", before: "Enabled", after: "-" },
  ]);
  assert.deepEqual(config(PROF).timer, {});
  assert.deepEqual(off.help, [`Run \`pz-axi instr-qa-settings timer on --length 24h --default on --class ${PROF}\` to put the old timer back`]);
  await saves(["timer", "on"], { config: { timer: { enabled: true, default: false, delay: 1 } } }, [
    { what: "timer_delays", before: "Disabled", after: "Enabled" },
    { what: "default_timer_length", before: "-", after: "30 minutes" },
    { what: "default_to_timer_on", before: "-", after: "Disabled" },
  ]);
});

test("instr-qa-settings timer off with a length or a default is refused, as is a length the page does not offer; off when it is off is a no-op", async () => {
  await refused(["timer", "off", "--length", "2h", "--class", PROF], /--length and --default go with `timer on`/);
  const odd = await run(["timer", "on", "--length", "3h", "--class", PROF]);
  assert.equal(odd.code, 2, odd.stdout);
  const start = counts();
  const same = await run(["timer", "off", "--class", PROF]);
  assert.equal(same.code, 0, same.stdout);
  assert.equal(same.out.outcome, "no-op");
  assert.equal(same.out.result, `the timer of class ${PROF} already reads Disabled (no-op)`);
  assert.deepEqual(delta(start), { [PAGE]: 1 });
});

// ---------------------------------------------------------------------------------------------
// instr-qa-ai-summaries

test("instr-qa-settings followup-summaries and folder-summaries save their config key alone; summary-language saves a language and English (default) as null, as the page does", async () => {
  await saves(["followup-summaries", "off"], { config: { summarize_followups: false } }, [{ what: "followup_summarization", before: "Enabled", after: "Disabled" }]);
  await saves(["folder-summaries", "off"], { config: { summarize_folders: false } }, [{ what: "folder_summarization", before: "Enabled", after: "Disabled" }]);
  await saves(["followup-summaries", "on"], { config: { summarize_followups: true } }, [{ what: "followup_summarization", before: "Disabled", after: "Enabled" }]);
  await saves(["folder-summaries", "on"], { config: { summarize_folders: true } }, [{ what: "folder_summarization", before: "Disabled", after: "Enabled" }]);
  const german = await saves(["summary-language", "german"], { config: { summarize_language: "German" } }, [{ what: "ai_summaries_language", before: "English (default)", after: "German" }]);
  assert.deepEqual(german.help, [`Run \`pz-axi instr-qa-settings summary-language "English (default)" --class ${PROF}\` to put the old language back`]);
  await saves(["summary-language", "English"], { config: { summarize_language: null } }, [{ what: "ai_summaries_language", before: "German", after: "English (default)" }]);
  assert.equal(config(PROF).summarize_language, null);
});

test("instr-qa-settings AI Summaries commands are refused when the school turned them off, and summary-language refuses a language the select does not offer", async () => {
  await refused(["followup-summaries", "on", "--class", PLAIN], /AI Summaries are turned off for the school of class kfakeqas0004: the page does not show them/);
  await refused(["summary-language", "German", "--class", PLAIN], /AI Summaries are turned off for the school/);
  await refused(["summary-language", "Klingon", "--class", PROF], /'Klingon' is not a language of the page's select/);
  const start = counts();
  const same = await run(["summary-language", "English (default)", "--class", PROF]);
  assert.equal(same.code, 0, same.stdout);
  assert.equal(same.out.outcome, "no-op");
  assert.deepEqual(delta(start), { [PAGE]: 1 });
});

// ---------------------------------------------------------------------------------------------
// Every row

test("every Q&A switch given the state the class has is a no-op after 1 request", async () => {
  const same: Array<[string, string]> = [
    ["anonymity", "on"],
    ["private-posts", "on"],
    ["private-default", "off"],
    ["private-only", "off"],
    ["syntax", "on"],
    ["code-runner", "on"],
    ["student-polls", "on"],
    ["copy-paste", "off"],
    ["tagging", "on"],
    ["student-tagging", "off"],
    ["student-edit", "on"],
    ["duplicates", "on"],
    ["followup-resolve", "on"],
    ["reading-list", "on"],
    ["followup-summaries", "on"],
    ["folder-summaries", "on"],
  ];
  for (const [name, state] of same) {
    const start = counts();
    const { code, out, stdout } = await run([name, state, "--class", PROF]);
    assert.equal(code, 0, stdout);
    assert.equal(out.outcome, "no-op", `${name} ${state}: ${stdout}`);
    assert.deepEqual(delta(start), { [PAGE]: 1 }, name);
  }
});

test("a dry run of a Q&A setting reads the class once and prints the exact save without sending it", async () => {
  Object.assign(config(PROF), { default_posts_to_private: true });
  const start = counts();
  const dry = await run(["private-posts", "off", "--class", PROF, "--dry-run"]);
  assert.equal(dry.code, 0, dry.stdout);
  assert.equal(dry.out.dry_run, "nothing was sent");
  assert.equal(dry.out.target, `class ${PROF} (DEN 310): Customize Q&A, Private Posts`);
  assert.equal(dry.out.effect, "Private Posts is Disabled for the whole class");
  assert.deepEqual(dry.out.would_send.body.params, { id: PROF, private_posts: "no", default_posts_to_private: false });
  const timer = await run(["timer", "on", "--length", "8h", "--class", PROF, "--dry-run"]);
  assert.deepEqual(timer.out.would_send.body.params, { id: PROF, config: { timer: { enabled: true, default: false, delay: 16 } } });
  assert.deepEqual(delta(start), { [PAGE]: 2 });
  assert.equal(net(PROF).private_posts, "yes");
});

test("a Q&A save the site refuses is an error with the site's sentence, and nothing is printed as changed", async () => {
  world.fake.override(UPDATE, rpcError("You are not an instructor of this class"), 1);
  const start = counts();
  const { code, stdout } = await run(["duplicates", "off", "--class", PROF]);
  assert.equal(code, 1, stdout);
  assert.match(stdout, /You are not an instructor of this class/);
  // The second read looks whether the site made the change in spite of its error.
  assert.deepEqual(delta(start), { [PAGE]: 2, [UPDATE]: 1 });
  assert.equal(config(PROF).show_dupes, true);
});
