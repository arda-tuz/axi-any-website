import assert from "node:assert/strict";
import { after, before, beforeEach, test } from "node:test";
import { openWorld, type TestWorld } from "../../../test/e2e/harness.ts";
import { DEMO_AUTH, EMAIL, LICENCE_CODE, LINKED, LMS_COURSE, NAME, OLD, PROF, SCHOOL, STORED_CODE, STUDENT, TA, type ClassState } from "./fake.ts";

/**
 * End-to-end tests of `pz-axi instr-class`: the CLI runs as a subprocess against the fake Piazza of
 * fake.ts, and the tests read what an agent reads. parity.md names them by title.
 */
let world: TestWorld;
let site: ClassState;

const PAGE = "class-manage";
const UPDATE = "instr-class.network.update";
const POST = "instr-class.content.create";
const SEEN = "instr-class.network.mark_seen";
const PORTAL = "instr-class.licence-portal";
const CODE = "instr-class.licensing.grant_department_licenses";
const IMPORT = "instr-class.network.import_settings";
const UNLINK = "instr-class.network.remove_lti_id";
const SYNC = "instr-class.network.sync_roster";
const CREATE = "instr-class.network.create";
const CLONE = "instr-class.network.clone";
const IDS = [PAGE, UPDATE, POST, SEEN, PORTAL, CODE, IMPORT, UNLINK, SYNC, CREATE, CLONE];

before(async () => {
  world = await openWorld();
  site = world.stateOf<ClassState>("instr-class");
  await world.signIn();
  // In a run of every group, other groups' fixtures of the same requests (network.update, content.create) load first: these win.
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
  const result = await world.run(["instr-class", ...args, "--json"]);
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
const SECTIONS = ["General Settings", "Customize Q&A", "Manage Folders", "Manage Enrollment", "Create Groups", "Customize Course Page", "Piazza Network Settings"];

// ---------------------------------------------------------------------------------------------
// instr-manage-page

test("instr-class manage lists Manage Class's sections in the page's order with their commands, and Import Settings for an account that teaches another class of the same term or before, in 1 request", async () => {
  const start = counts();
  const { code, out, stdout } = await run(["manage", "--class", PROF]);
  assert.equal(code, 0, stdout);
  assert.deepEqual(delta(start), { [PAGE]: 1 });
  assert.equal(out.view, `Manage Class of class ${PROF}, the sections in the page's order`);
  assert.equal(out.class, "DEN 300: deneme 300, Spring 2027");
  assert.equal(out.your_role, "professor");
  assert.equal(out.count, "8 of 8 sections");
  assert.deepEqual(out.actions.map((one: Net) => one.action), [...SECTIONS, "Import Settings"]);
  // Each names the class: without --class it would run on the saved one.
  assert.equal(out.actions[0].command, `pz-axi instr-class settings --class ${PROF}`);
  assert.equal(out.actions[1].command, `pz-axi instr-qa-settings --class ${PROF}`);
  assert.match(out.actions[0].holds, /^Edit your course number & name\. Access your course signup & direct links\./);
  assert.equal(out.actions[7].command, `pz-axi instr-class import-settings <class> --qa --folders --resources --info --class ${PROF}`);
});

test("instr-class manage of a class whose account teaches no other class of its term or before lists the seven sections only; a linked class adds LTI Settings", async () => {
  site.user.networks = (site.user.networks as Net[]).filter((one) => one.id === PROF || one.id === STUDENT);
  const alone = await run(["manage", "--class", PROF]);
  assert.equal(alone.code, 0, alone.stdout);
  assert.deepEqual(alone.out.actions.map((one: Net) => one.action), SECTIONS);
  site.reset();
  const linked = await run(["manage", "--class", LINKED]);
  assert.equal(linked.code, 0, linked.stdout);
  assert.deepEqual(linked.out.actions.at(-1), { action: "LTI Settings", holds: "Your class is linked to the following LMS courses (Unlink).", command: `pz-axi instr-class lti-unlink <lms course> --class ${LINKED}` });
});

test("instr-class manage refuses a class the account studies in, and a class that is not the account's", async () => {
  const student = await run(["manage", "--class", STUDENT]);
  assert.equal(student.code, 1, student.stdout);
  assert.match(student.stdout, /FORBIDDEN/);
  assert.match(student.stdout, /Manage Class is shown only to its instructors/);
  const unknown = await run(["manage", "--class", "kfakeicls0099"]);
  assert.equal(unknown.code, 1, unknown.stdout);
  assert.match(unknown.stdout, /NOT_FOUND/);
});

// ---------------------------------------------------------------------------------------------
// instr-settings-general, instr-signup-link

test("instr-class settings prints General Settings in the page's order: class information, licence with its notes, links, access code, self-signup, status and no scheduled locks, in 1 request", async () => {
  const start = counts();
  const { code, out, stdout } = await run(["settings", "--class", PROF]);
  assert.equal(code, 0, stdout);
  assert.deepEqual(delta(start), { [PAGE]: 1 });
  assert.deepEqual(out.class_information, { course_number: "DEN 300", course_name: "deneme 300", class_term: "Spring 2027", start_date: "not set" });
  assert.equal(out.piazza_license, "Contribution-supported (of: Instructor license, Contribution-supported, Non-class, K-12/Waived)");
  assert.deepEqual(out.license_notes, [
    "Users are prompted to make an optional financial contribution if they find this service valuable. Once they make a contribution, the prompt will no longer be displayed for the remainder of the term.",
    "Students and instructors see prompts to make $1, $2 and $3 contributions.",
  ]);
  assert.equal(out.signup_link, "https://piazza.com/example.edu/spring2027/den300");
  assert.equal(out.access_code, 'none (the page shows "Add access code")');
  assert.equal(out.stored_code, `${STORED_CODE} (not in use; the Add Class Access Code dialog starts with it)`);
  assert.equal(out.class_link, "https://piazza.com/example.edu/spring2027/den300/home");
  assert.equal(out.instructor_self_signup, "Disabled");
  assert.equal(out.instructor_self_signup_note, "If Enabled: You will be notified each time someone signs up as an instructor to your class. If Disabled: Instructors cannot sign up from the Piazza home page. You will need to enroll them below.");
  assert.equal(out.about.length, 4);
  assert.match(out.your_computer_time, /^[A-Z][a-z]{2} [A-Z][a-z]{2} \d{2} \d{4} \d{2}:\d{2}:\d{2} GMT[+-]\d{4}/);
  assert.match(out.detected_timezone, /^GMT[+-]\d{4}$/);
  assert.match(out.actions[4].action, /the time zone is GMT.*, this computer's, unless --timezone says another\)$/);
  assert.equal(out.class_status, "Active");
  assert.equal(out.scheduled_locks, "0 scheduled locks in this class");
  assert.equal(out.lti_settings, undefined);
});

test("instr-class settings shows an access code in use, an inactive class with its option, its scheduled locks in their time zone, and a licence bought by an instructor", async () => {
  Object.assign(net(PROF), { auto_join: "code,no-profs", join_code: "deneme123", status: "inactive" });
  Object.assign(net(PROF).config, {
    inactive_private: true,
    locks: [
      { timezone: "P03", i: Date.UTC(2027, 0, 10, 11, 0), i_to: Date.UTC(2027, 0, 10, 13, 0), private: true },
      { timezone: "M05", i: Date.UTC(2027, 1, 1, 5, 0), manual: true, block: true },
    ],
  });
  Object.assign(net(PROF).licensing, { type: "instructor", licensed_by_instructor: true });
  const { code, out, stdout } = await run(["settings", "--class", PROF]);
  assert.equal(code, 0, stdout);
  assert.equal(out.access_code, "deneme123");
  assert.equal(out.stored_code, undefined);
  assert.equal(out.class_status, "Inactive (When inactive, allow private posts to instructors)");
  assert.deepEqual(out.scheduled_locks, [
    { lock: 1, inactive_from: "2027-01-10 14:00 GMT+3:00", to: "2027-01-10 16:00 GMT+3:00", while_inactive: "When inactive, allow private posts to instructors" },
    { lock: 2, inactive_from: "2027-02-01 00:00 GMT-05:00", to: "Manually reset to active", while_inactive: "When inactive, block access to all content" },
  ]);
  assert.equal(out.piazza_license, "Instructor license (of: Instructor license, Contribution-supported, Non-class, K-12/Waived)");
  assert.deepEqual(out.license_notes, [
    "To purchase an instructor license, visit our License Portal (also located under the gear menu in the top right of the Piazza screen).",
    "If you have a license code, enter it below to cover your class this term.",
  ]);
});

test("instr-class settings of a class linked to an LMS shows the LTI words instead of the signup link and access code, roster sync instead of self-signup, and the linked courses", async () => {
  const { code, out, stdout } = await run(["settings", "--class", LINKED]);
  assert.equal(code, 0, stdout);
  assert.equal(out.signup_link, "Piazza is currently linked via LTI. Please use your LMS to enroll users.");
  assert.equal(out.access_code, "Piazza is currently linked via LTI. Please use your LMS to enroll users.");
  assert.equal(out.class_link, "https://piazza.com/example.edu/spring2027/lms400/home");
  assert.match(out.automatic_roster_sync, /^Enabled: Automatic roster sync is enabled\..* Last synced: /);
  assert.equal(out.instructor_self_signup, undefined);
  assert.deepEqual(out.lti_settings, [{ lms_course: LMS_COURSE, course_title: "Sample LMS course", term: "Spring 2027" }]);
});

test("instr-class settings builds the signup link from the school's name when the school has no email domain, as the page does", async () => {
  net(PROF).school_ext = "";
  const { code, out, stdout } = await run(["settings", "--class", PROF]);
  assert.equal(code, 0, stdout);
  assert.equal(out.signup_link, "https://piazza.com/sample_university/spring2027/den300");
});

test("instr-class settings of a class that is not the account's is NOT_FOUND", async () => {
  const { code, stdout } = await run(["settings", "--class", "kfakeicls0099"]);
  assert.equal(code, 1, stdout);
  assert.match(stdout, /NOT_FOUND/);
  assert.match(stdout, /account classes --inactive/);
});

// ---------------------------------------------------------------------------------------------
// instr-class-info

test("instr-class info saves only the changed key with network.update and prints it before and after, read back, in 3 requests", async () => {
  const start = counts();
  const { code, out, stdout } = await run(["info", "--name", "deneme 300 x", "--class", PROF]);
  assert.equal(code, 0, stdout);
  assert.deepEqual(delta(start), { [PAGE]: 2, [UPDATE]: 1 });
  assert.deepEqual(lastParams(UPDATE), { id: PROF, name: "deneme 300 x" });
  assert.equal(out.outcome, "applied");
  assert.deepEqual(out.changed, [{ what: "course_name", before: "deneme 300", after: "deneme 300 x" }]);
  assert.equal(net(PROF).name, "deneme 300 x");
  assert.equal(net(PROF).course_number, "DEN 300");
  assert.deepEqual(out.help, ['Run `pz-axi instr-class info --name "deneme 300" --class kfakeicls0001` to put the old value back']);
});

test("instr-class info with the values the class has is a no-op after 1 request; a dry run sends and reads nothing", async () => {
  const start = counts();
  const same = await run(["info", "--number", "DEN 300", "--class", PROF]);
  assert.equal(same.code, 0, same.stdout);
  assert.equal(same.out.outcome, "no-op");
  assert.deepEqual(delta(start), { [PAGE]: 1 });
  const dry = await run(["info", "--number", "DEN 301", "--name", "deneme", "--class", PROF, "--dry-run"]);
  assert.equal(dry.code, 0, dry.stdout);
  assert.equal(dry.out.dry_run, "nothing was sent");
  assert.deepEqual(dry.out.would_send.body.params, { id: PROF, name: "deneme", course_number: "DEN 301" });
  assert.deepEqual(delta(start), { [PAGE]: 1 });
});

test("instr-class info without a value, with an empty one or a name longer than the page takes is refused before anything is saved", async () => {
  const none = await run(["info", "--class", PROF]);
  assert.equal(none.code, 2, none.stdout);
  const empty = await run(["info", "--name", " ", "--class", PROF]);
  assert.equal(empty.code, 2, empty.stdout);
  const start = counts();
  const long = await run(["info", "--name", "x".repeat(151), "--class", PROF]);
  assert.equal(long.code, 2, long.stdout);
  assert.match(long.stdout, /the page takes at most 150/);
  assert.equal(delta(start)[UPDATE], undefined);
});

// ---------------------------------------------------------------------------------------------
// instr-access-code

test("instr-class access-code sets the code with the auto_join the page computes, and --remove takes it off as the page does", async () => {
  const set = await run(["access-code", "deneme123", "--class", PROF]);
  assert.equal(set.code, 0, set.stdout);
  assert.deepEqual(lastParams(UPDATE), { id: PROF, join_code: "deneme123", auto_join: "code,no-profs" });
  assert.equal(set.out.outcome, "applied");
  assert.deepEqual(set.out.changed, [
    { what: "access_code", before: "none", after: "deneme123" },
    { what: "join_code", before: STORED_CODE, after: "deneme123" },
    { what: "auto_join", before: "all,no-profs", after: "code,no-profs" },
  ]);
  const removed = await run(["access-code", "--remove", "--class", PROF]);
  assert.equal(removed.code, 0, removed.stdout);
  assert.deepEqual(lastParams(UPDATE), { id: PROF, join_code: "", auto_join: "no-profs" });
  assert.deepEqual(removed.out.changed, [
    { what: "access_code", before: "deneme123", after: "none" },
    { what: "join_code", before: "deneme123", after: "(empty)" },
    { what: "auto_join", before: "code,no-profs", after: "no-profs" },
  ]);
});

test("instr-class access-code --remove of a class without a code is a no-op; a code with --remove, or neither, is refused", async () => {
  const start = counts();
  const noop = await run(["access-code", "--remove", "--class", PROF]);
  assert.equal(noop.code, 0, noop.stdout);
  assert.equal(noop.out.outcome, "no-op");
  assert.deepEqual(delta(start), { [PAGE]: 1 });
  const both = await run(["access-code", "x1", "--remove", "--class", PROF]);
  assert.equal(both.code, 2, both.stdout);
  const neither = await run(["access-code", "--class", PROF]);
  assert.equal(neither.code, 2, neither.stdout);
});

// ---------------------------------------------------------------------------------------------
// instr-self-signup

test("instr-class self-signup on sends only auto_join, computed as the page does (it drops `all`), and reads it back", async () => {
  const { code, out, stdout } = await run(["self-signup", "on", "--class", PROF]);
  assert.equal(code, 0, stdout);
  assert.deepEqual(lastParams(UPDATE), { id: PROF, auto_join: "" });
  assert.deepEqual(out.changed, [
    { what: "instructor_self_signup", before: "Disabled", after: "Enabled" },
    { what: "auto_join", before: "all,no-profs", after: "(empty)" },
  ]);
  const off = await run(["self-signup", "off", "--class", PROF]);
  assert.equal(off.code, 0, off.stdout);
  assert.deepEqual(lastParams(UPDATE), { id: PROF, auto_join: "no-profs" });
});

test("instr-class self-signup off when it is off is a no-op; a class linked to an LMS and a word other than on or off are refused", async () => {
  const noop = await run(["self-signup", "off", "--class", PROF]);
  assert.equal(noop.out.outcome, "no-op", noop.stdout);
  const linked = await run(["self-signup", "on", "--class", LINKED]);
  assert.equal(linked.code, 2, linked.stdout);
  assert.match(linked.stdout, /linked to an LMS course/);
  const word = await run(["self-signup", "maybe", "--class", PROF]);
  assert.equal(word.code, 2, word.stdout);
});

// ---------------------------------------------------------------------------------------------
// instr-licence

test("instr-class licence instructor saves licensing.type and reads the licence back; contribution on a contribution class is a no-op", async () => {
  const { code, out, stdout } = await run(["licence", "instructor", "--class", PROF]);
  assert.equal(code, 0, stdout);
  assert.deepEqual(lastParams(UPDATE), { id: PROF, licensing: { type: "instructor" } });
  assert.deepEqual(out.changed, [
    { what: "piazza_license", before: "Contribution-supported", after: "Instructor license" },
    { what: "license_status", before: "contribution-supported", after: "pending instructor license (21 days left)" },
  ]);
  site.reset();
  const noop = await run(["licence", "contribution", "--class", PROF]);
  assert.equal(noop.out.outcome, "no-op", noop.stdout);
});

test("instr-class licence refuses the types the page disables, and a class whose licence an instructor bought", async () => {
  const disabled = await run(["licence", "non-class", "--class", PROF]);
  assert.equal(disabled.code, 2, disabled.stdout);
  Object.assign(net(PROF).licensing, { type: "instructor", licensed_by_instructor: true });
  const bought = await run(["licence", "contribution", "--class", PROF]);
  assert.equal(bought.code, 2, bought.stdout);
  assert.match(bought.stdout, /an instructor bought the licence/);
});

test("instr-class licence-code sends the code and prints the licence the class has after; a code the site refuses is an error", async () => {
  const start = counts();
  const { code, out, stdout } = await run(["licence-code", LICENCE_CODE, "--class", PROF]);
  assert.equal(code, 0, stdout);
  assert.deepEqual(delta(start), { [CODE]: 1, [PAGE]: 1 });
  assert.deepEqual(lastParams(CODE), { access_code: LICENCE_CODE, nid: PROF });
  assert.deepEqual(out.changed, [
    { what: "piazza_license", after: "Instructor license" },
    { what: "license_status", after: "active instructor license" },
  ]);
  const wrong = await run(["licence-code", "deneme-wrong", "--class", PROF]);
  assert.equal(wrong.code, 1, wrong.stdout);
  assert.match(wrong.stdout, /This license code is not valid/);
});

// ---------------------------------------------------------------------------------------------
// instr-class-status, instr-class-lock

test("instr-class status inactive --allow-private saves status and both inactive options and reads them back; status active puts it back", async () => {
  const { code, out, stdout } = await run(["status", "inactive", "--allow-private", "--class", PROF]);
  assert.equal(code, 0, stdout);
  assert.deepEqual(lastParams(UPDATE), { id: PROF, status: "inactive", config: { inactive_private: true, inactive_block: false } });
  assert.deepEqual(out.changed, [
    { what: "class_status", before: "Active", after: "Inactive" },
    { what: "when_inactive", before: "no new posts", after: "allow private posts to instructors" },
  ]);
  // The rest of config is kept: the site merges it key by key.
  assert.deepEqual(net(PROF).config.seen_message, ["welcomePostSection", "group_email"]);
  const back = await run(["status", "active", "--class", PROF]);
  assert.equal(back.code, 0, back.stdout);
  assert.deepEqual(lastParams(UPDATE), { id: PROF, status: "active", config: { inactive_private: false, inactive_block: false } });
});

test("instr-class status active on an active class is a no-op; both inactive options at once, or one with active, are refused", async () => {
  const noop = await run(["status", "active", "--class", PROF]);
  assert.equal(noop.out.outcome, "no-op", noop.stdout);
  const both = await run(["status", "inactive", "--block-access", "--allow-private", "--class", PROF]);
  assert.equal(both.code, 2, both.stdout);
  const active = await run(["status", "active", "--block-access", "--class", PROF]);
  assert.equal(active.code, 2, active.stdout);
});

test("instr-class lock block-access sends the lock menu's request and unlock opens the class again", async () => {
  const locked = await run(["lock", "block-access", "--class", PROF]);
  assert.equal(locked.code, 0, locked.stdout);
  assert.deepEqual(lastParams(UPDATE), { id: PROF, status: "inactive", config: { inactive_private: false, inactive_block: true } });
  assert.deepEqual(locked.out.changed, [
    { what: "class_status", before: "Active", after: "Inactive" },
    { what: "when_inactive", before: "no new posts", after: "block access to all content" },
  ]);
  const again = await run(["lock", "posts", "--class", PROF]);
  assert.equal(again.code, 2, again.stdout);
  assert.match(again.stdout, /offers only Unlock this class now/);
  const open = await run(["lock", "unlock", "--class", PROF]);
  assert.equal(open.code, 0, open.stdout);
  assert.deepEqual(lastParams(UPDATE), { id: PROF, status: "active", config: { inactive_private: false, inactive_block: false } });
  const noop = await run(["lock", "unlock", "--class", PROF]);
  assert.equal(noop.out.outcome, "no-op", noop.stdout);
  const wrong = await run(["lock", "forever", "--class", PROF]);
  assert.equal(wrong.code, 2, wrong.stdout);
});

// ---------------------------------------------------------------------------------------------
// instr-class-lock-schedule

test("instr-class lock-schedule add sends the whole list with the new lock in the page's form, and delete takes one out", async () => {
  const added = await run(["lock-schedule", "add", "--from", "2027-01-10 14:00", "--to", "2027-01-10 16:00", "--timezone", "GMT+3:00", "--allow-private", "--class", PROF]);
  assert.equal(added.code, 0, added.stdout);
  const lock = { timezone: "P03", i: Date.UTC(2027, 0, 10, 11, 0), i_to: Date.UTC(2027, 0, 10, 13, 0), private: true };
  assert.deepEqual(lastParams(UPDATE), { id: PROF, config: { locks: [lock] } });
  assert.deepEqual(added.out.changed, [{ what: "scheduled_locks", before: "none", after: "2027-01-10 14:00 GMT+3:00 to 2027-01-10 16:00 GMT+3:00 (When inactive, allow private posts to instructors)" }]);
  const second = await run(["lock-schedule", "add", "--from", "2027-02-01", "--until-reactivated", "--timezone", "-5", "--class", PROF]);
  assert.equal(second.code, 0, second.stdout);
  assert.deepEqual(lastParams(UPDATE), { id: PROF, config: { locks: [lock, { timezone: "M05", i: Date.UTC(2027, 1, 1, 5, 0), manual: true }] } });
  const deleted = await run(["lock-schedule", "delete", "1", "--class", PROF]);
  assert.equal(deleted.code, 0, deleted.stdout);
  assert.deepEqual(lastParams(UPDATE), { id: PROF, config: { locks: [{ timezone: "M05", i: Date.UTC(2027, 1, 1, 5, 0), manual: true }] } });
  assert.deepEqual(net(PROF).config.locks, [{ timezone: "M05", i: Date.UTC(2027, 1, 1, 5, 0), manual: true }]);
});

test("instr-class lock-schedule refuses a lock without an end, an end before its start, an unknown time zone, and a lock number the class does not have", async () => {
  const noEnd = await run(["lock-schedule", "add", "--from", "2027-01-10 14:00", "--class", PROF]);
  assert.equal(noEnd.code, 2, noEnd.stdout);
  const backwards = await run(["lock-schedule", "add", "--from", "2027-01-10 14:00", "--to", "2027-01-10 13:00", "--timezone", "GMT", "--class", PROF]);
  assert.equal(backwards.code, 2, backwards.stdout);
  const zone = await run(["lock-schedule", "add", "--from", "2027-01-10 14:00", "--to", "2027-01-10 15:00", "--timezone", "GMT+14:00", "--class", PROF]);
  assert.equal(zone.code, 2, zone.stdout);
  const start = counts();
  const missing = await run(["lock-schedule", "delete", "1", "--class", PROF]);
  assert.equal(missing.code, 1, missing.stdout);
  assert.match(missing.stdout, /has 0 scheduled locks: there is no lock 1/);
  assert.deepEqual(delta(start), { [PAGE]: 1 });
});

// ---------------------------------------------------------------------------------------------
// instr-import-settings

test("instr-class import-settings copies the chosen items from a class the page offers, in 2 requests", async () => {
  net(OLD).folders = ["lab1", "other"];
  const start = counts();
  const { code, out, stdout } = await run(["import-settings", OLD, "--folders", "--qa", "--class", PROF]);
  assert.equal(code, 0, stdout);
  assert.deepEqual(delta(start), { [PAGE]: 1, [IMPORT]: 1 });
  assert.deepEqual(lastParams(IMPORT), { nid_to: PROF, nid_from: OLD, clone_qa: true, clone_folders: true });
  assert.equal(out.outcome, "accepted");
  assert.deepEqual(out.changed, [
    { what: "Q&A Settings", sent: `from class ${OLD}` },
    { what: "Folders", sent: `from class ${OLD}` },
  ]);
  assert.ok((net(PROF).folders as string[]).includes("lab1"));
});

test("instr-class import-settings refuses a class the page does not offer, an account with no class to import from, and no item", async () => {
  const student = await run(["import-settings", STUDENT, "--qa", "--class", PROF]);
  assert.equal(student.code, 2, student.stdout);
  assert.match(student.stdout, new RegExp(`the page does not offer class ${STUDENT} to import from: it offers ${LINKED} \\(LMS 400: Sample Linked Course, Spring 2027\\), ${TA} \\(CS 101: Sample Computing, Spring 2027\\), ${OLD} \\(DEN 200: deneme 200, Fall 2026\\)`));
  site.user.networks = (site.user.networks as Net[]).filter((one) => one.id === PROF);
  const alone = await run(["import-settings", OLD, "--qa", "--class", PROF]);
  assert.equal(alone.code, 2, alone.stdout);
  assert.match(alone.stdout, /the account teaches no other class of this term or before, so the page has no Import Settings/);
  const nothing = await run(["import-settings", OLD, "--class", PROF]);
  assert.equal(nothing.code, 2, nothing.stdout);
  assert.match(nothing.stdout, /Please select items to import/);
});

// ---------------------------------------------------------------------------------------------
// instr-lti

test("instr-class lti-unlink unlinks the LMS course and reads the links back; lti-sync syncs the roster and prints the last sync", async () => {
  const unlink = await run(["lti-unlink", LMS_COURSE, "--class", LINKED]);
  assert.equal(unlink.code, 0, unlink.stdout);
  assert.deepEqual(lastParams(UNLINK), { network_id: LINKED, lti_id: LMS_COURSE });
  assert.deepEqual(unlink.out.changed, [{ what: "lms_courses", before: `${LMS_COURSE} (Sample LMS course)`, after: "none" }]);
  site.reset();
  const sync = await run(["lti-sync", "--class", LINKED]);
  assert.equal(sync.code, 0, sync.stdout);
  assert.deepEqual(lastParams(SYNC), { nid: LINKED });
  assert.equal(sync.out.changed.length, 1);
  assert.equal(sync.out.changed[0].what, "last_synced");
});

test("instr-class lti-unlink and lti-sync of a class with no LMS link are refused before anything is sent", async () => {
  const start = counts();
  const unlink = await run(["lti-unlink", LMS_COURSE, "--class", PROF]);
  assert.equal(unlink.code, 1, unlink.stdout);
  assert.match(unlink.stdout, /is not linked to an LMS course/);
  const sync = await run(["lti-sync", "--class", PROF]);
  assert.equal(sync.code, 2, sync.stdout);
  assert.deepEqual(delta(start), { [PAGE]: 2 });
});

// ---------------------------------------------------------------------------------------------
// instr-network-settings, instr-network-badge

test("instr-class network prints the Piazza Network settings: the intro post Not Published and the Top Student badge, in 1 request", async () => {
  const start = counts();
  const { code, out, stdout } = await run(["network", "--class", PROF]);
  assert.equal(code, 0, stdout);
  assert.deepEqual(delta(start), { [PAGE]: 1 });
  assert.equal(out.intro_post_to_students, "Not Published");
  assert.equal(out.intro_post, "Create an intro note to students to inform them of Piazza Network and how it works.");
  assert.equal(out.top_student_badge, "Enabled");
  assert.match(out.badge_note, /^If enabled: this badge gets assigned to the top 10% of student contributors/);
  assert.deepEqual(out.actions.map((one: Net) => one.command), ["pz-axi instr-class intro-post --class kfakeicls0001", "pz-axi instr-class badge off --class kfakeicls0001"]);
});

test("instr-class network of a class with the intro note published links the note; a student class is refused", async () => {
  Object.assign(net(PROF).config, { seen_message: ["welcomePostNetworkSection"], piazza_network_post: 12, disable_top: true });
  const { code, out, stdout } = await run(["network", "--class", PROF]);
  assert.equal(code, 0, stdout);
  assert.equal(out.intro_post_to_students, "Published");
  assert.equal(out.intro_post, `View intro note to students to inform them of Piazza Network and how it works: https://piazza.com/class/${PROF}/post/12`);
  assert.equal(out.top_student_badge, "Disabled");
  const student = await run(["network", "--class", STUDENT]);
  assert.equal(student.code, 1, student.stdout);
  assert.match(student.stdout, /FORBIDDEN/);
});

test("instr-class badge off saves disable_top and reads it back from config; badge on when on is a no-op; another word is refused", async () => {
  const { code, out, stdout } = await run(["badge", "off", "--class", PROF]);
  assert.equal(code, 0, stdout);
  assert.deepEqual(lastParams(UPDATE), { id: PROF, disable_top: true });
  assert.deepEqual(out.changed, [{ what: "top_student_badge", before: "Enabled", after: "Disabled" }]);
  assert.equal(net(PROF).config.disable_top, true);
  site.reset();
  const noop = await run(["badge", "on", "--class", PROF]);
  assert.equal(noop.out.outcome, "no-op", noop.stdout);
  const word = await run(["badge", "yes", "--class", PROF]);
  assert.equal(word.code, 2, word.stdout);
});

// ---------------------------------------------------------------------------------------------
// instr-network-intro-post

test("instr-class intro-post posts the page's note to the class, marks the section Published and prints the note, in 4 requests", async () => {
  const start = counts();
  const { code, out, stdout } = await run(["intro-post", "--class", PROF]);
  assert.equal(code, 0, stdout);
  assert.deepEqual(delta(start), { [PAGE]: 2, [POST]: 1, [SEEN]: 1 });
  const sent = lastParams(POST) as Net;
  assert.deepEqual({ ...sent, content: undefined }, { type: "note", nid: PROF, subject: "The Piazza Network", folders: ["other"], content: undefined });
  assert.match(sent.content, /^Dear students,\n\nPlease find below a note from the Piazza Team regarding Piazza Network/);
  assert.match(sent.content, /Questions\? Contact team@piazza\.com$/);
  assert.deepEqual(lastParams(SEEN), { nid: PROF, message: "welcomePostNetworkSection" });
  assert.deepEqual(out.changed, [
    { what: "section", before: "Not Published", after: "Published" },
    { what: "note", before: "none", after: "@10" },
  ]);
  assert.deepEqual(out.help, ["Run `pz-axi post-write delete 10 --class kfakeicls0001` to delete the note (the section stays Published)"]);
  const view = await run(["network", "--class", PROF]);
  assert.equal(view.out.intro_post, `View intro note to students to inform them of Piazza Network and how it works: https://piazza.com/class/${PROF}/post/10`);
});

test("instr-class intro-post of a class whose note is published is a no-op after 1 request; --dry-run sends nothing; an empty --text is refused", async () => {
  net(PROF).config.seen_message = ["welcomePostNetworkSection"];
  const start = counts();
  const noop = await run(["intro-post", "--class", PROF]);
  assert.equal(noop.code, 0, noop.stdout);
  assert.equal(noop.out.outcome, "no-op");
  assert.deepEqual(delta(start), { [PAGE]: 1 });
  const dry = await run(["intro-post", "--text", "deneme hoca instr-class intro", "--class", PROF, "--dry-run"]);
  assert.equal(dry.code, 0, dry.stdout);
  assert.deepEqual(dry.out.would_send.body.params, { type: "note", nid: PROF, subject: "The Piazza Network", folders: ["other"], content: "deneme hoca instr-class intro" });
  assert.deepEqual(delta(start), { [PAGE]: 1 });
  const empty = await run(["intro-post", "--text", "", "--class", PROF]);
  assert.equal(empty.code, 2, empty.stdout);
});

// ---------------------------------------------------------------------------------------------
// instr-setup, instr-setup-welcome-post

test("instr-class setup prints the setup page's steps in order with what each shows now, and the syllabus blurb, in 1 request", async () => {
  const start = counts();
  const { code, out, stdout } = await run(["setup", "--class", PROF]);
  assert.equal(code, 0, stdout);
  assert.deepEqual(delta(start), { [PAGE]: 1 });
  assert.equal(out.view, `the setup page of class ${PROF} (Configure Your Class DEN 300), its steps in order`);
  assert.deepEqual(out.steps.map((one: Net) => one.step), [
    "(Optional) Import settings from a previous class",
    "Confirm basic class information",
    "Enroll students and instructors, or share your class signup link",
    "Configure your class Q&A settings",
    "Configure Class Folders",
    "Navigate between 'Manage Class', 'Q & A', 'Resources', 'Statistics'",
    "Introduce Piazza to your students",
    "Read tips & tricks for a successful Piazza class",
  ]);
  assert.equal(out.steps[1].now, "Start date: not set; Instructor Self-Signup: Disabled");
  assert.equal(out.steps[2].now, "Signup Link: https://piazza.com/example.edu/spring2027/den300; Access Code: none (Add access code)");
  assert.equal(out.steps[6].now, "Welcome post added!");
  assert.equal(out.steps[3].now, "Posting Anonymously: Enabled; Private Posts: Enabled; Collaborative Post Editing for Students: Enabled");
  assert.equal(out.steps[0].about, "Save time by copying your course configuration from an existing Piazza class.");
  assert.equal(out.steps[7].command, "pz-axi post-read view 3 --class kfakeicls0001");
  assert.match(out.syllabus_blurb, /Find our class signup link at: https:\/\/piazza\.com\/example\.edu\/spring2027\/den300$/);
  assert.deepEqual(out.actions.map((one: Net) => one.action), ["Finish Setup and Continue to Class Q&A, or I\u2019ll do this later", "open Manage Class"]);
});

test("instr-class setup of a class without a welcome post and without another class to import from starts at the basic information and offers welcome-post; a student class is refused", async () => {
  site.user.networks = (site.user.networks as Net[]).filter((one) => one.id === PROF || one.id === STUDENT);
  net(PROF).config.seen_message = [];
  // Anonymous to classmates only: the page's switch reads Disabled ("full" is Enabled).
  net(PROF).anonymity = "stud";
  const { code, out, stdout } = await run(["setup", "--class", PROF]);
  assert.equal(code, 0, stdout);
  assert.equal(out.steps[0].step, "Confirm basic class information");
  assert.match(out.steps[2].now, /^Posting Anonymously: Disabled; /);
  assert.equal(out.steps[5].now, "Add a welcome post: not added yet (Add Post)");
  assert.equal(out.steps[5].command, "pz-axi instr-class welcome-post --class kfakeicls0001");
  // No anonymous posts at all: the page hides the switch.
  net(PROF).anonymity = "no";
  const none = await run(["setup", "--class", PROF]);
  assert.match(none.out.steps[2].now, /^Private Posts: /);
  const student = await run(["setup", "--class", STUDENT]);
  assert.equal(student.code, 1, student.stdout);
});

test("instr-class welcome-post of a class whose setup shows Welcome post added! is a no-op after 1 request", async () => {
  const start = counts();
  const { code, out, stdout } = await run(["welcome-post", "--class", PROF]);
  assert.equal(code, 0, stdout);
  assert.equal(out.outcome, "no-op");
  assert.match(out.result, /the section already shows Welcome post added!/);
  assert.deepEqual(delta(start), { [PAGE]: 1 });
});

test("instr-class welcome-post posts the page's note signed with the account's name, line breaks as <br/>, then marks the section done", async () => {
  net(PROF).config.seen_message = [];
  const dry = await run(["welcome-post", "--class", PROF, "--dry-run"]);
  assert.match(dry.out.would_send.body.params.content, /-<your name, read when sent>$/);
  const { code, out, stdout } = await run(["welcome-post", "--class", PROF]);
  assert.equal(code, 0, stdout);
  const sent = lastParams(POST) as Net;
  assert.equal(sent.subject, "Welcome to Piazza!");
  assert.deepEqual(sent.folders, ["other"]);
  assert.match(sent.content, /^Students,<br\/><br\/>Welcome to Piazza! We'll be conducting all class-related discussion here this term\./);
  assert.match(sent.content, new RegExp(`<br/><br/>-${NAME}$`));
  assert.deepEqual(lastParams(SEEN), { nid: PROF, message: "welcomePostSection" });
  assert.deepEqual(out.changed, [
    { what: "section", before: "Add a welcome post", after: "Welcome post added!" },
    { what: "note", before: "none", after: "@10" },
  ]);
});

// ---------------------------------------------------------------------------------------------
// instr-class-menu, instr-user-menu

test("instr-class menu lists the account's active classes in the menu's order with new posts, status and role, and its three buttons, in 1 request", async () => {
  const start = counts();
  const { code, out, stdout } = await run(["menu", "--class", PROF]);
  assert.equal(code, 0, stdout);
  assert.deepEqual(delta(start), { [PAGE]: 1 });
  assert.equal(out.count, "4 of 4 classes");
  assert.deepEqual(out.classes.map((one: Net) => [one.id, one.new_posts, one.status, one.role]), [
    [PROF, 2, "active", "professor"],
    [STUDENT, 1, "active", "student"],
    [TA, 0, "active", "ta"],
    [LINKED, 0, "active", "professor"],
  ]);
  assert.equal(out.this_class, `${PROF} (DEN 300: deneme 300, Spring 2027)`);
  assert.equal(out.hidden, "1 inactive class");
  assert.equal(out.tabs, "active classes (this one), Show inactive classes: `pz-axi instr-class menu --inactive`");
  assert.equal(out.open, "`pz-axi feed --class <id>`");
  assert.deepEqual(out.buttons.map((one: Net) => one.button), ["Create a New Class", "Join Another Class", "Clone This Class"]);
});

test("instr-class menu --inactive adds the inactive classes; with every class inactive the menu says it has none", async () => {
  const all = await run(["menu", "--inactive", "--class", PROF]);
  assert.equal(all.code, 0, all.stdout);
  assert.deepEqual(all.out.classes.map((one: Net) => one.id), [PROF, STUDENT, TA, LINKED, OLD]);
  assert.equal(all.out.classes[4].status, "inactive");
  for (const one of site.user.networks as Net[]) one.status = "inactive";
  const none = await run(["menu", "--class", PROF]);
  assert.equal(none.code, 0, none.stdout);
  assert.equal(none.out.classes, "0 classes in this account");
});

test("instr-class user-menu lists the gear menu's items in order for a professor, with the licence portal and the mode switches as they read now", async () => {
  const start = counts();
  const { code, out, stdout } = await run(["user-menu", "--class", PROF]);
  assert.equal(code, 0, stdout);
  assert.deepEqual(delta(start), { [PAGE]: 1 });
  assert.equal(out.signed_in_as, NAME);
  assert.deepEqual(out.actions.map((one: Net) => one.action), ["Account Settings", "Theme", "Enable Dark Mode", "Enable Compact Mode", "Piazza License Portal", "Report Bug", "Create a New Class", "Join Another Class", "Clone This Class", "Log Out"]);
  assert.deepEqual(out.web_pages.map((one: Net) => one.item), ["Support", "Piazza Homepage"]);
  assert.equal(out.actions[2].command, "pz-axi account theme dark");
});

test("instr-class user-menu of a TA has no licence portal, a school administrator sees Admin Dashboard, dark mode offers Light Mode; a student class is refused", async () => {
  const config = site.user.config as Net;
  config.dark_mode = true;
  config.feed.compact_mode = 1;
  (site.user.feed_prefetch as Net).can_access_school_admin = true;
  const { code, out, stdout } = await run(["user-menu", "--class", TA]);
  assert.equal(code, 0, stdout);
  const items = out.actions.map((one: Net) => one.action);
  assert.ok(!items.includes("Piazza License Portal"));
  assert.equal(out.web_pages[2].item, "Admin Dashboard");
  assert.deepEqual(items.slice(2, 4), ["Enable Light Mode", "Exit Compact Mode"]);
  const student = await run(["user-menu", "--class", STUDENT]);
  assert.equal(student.code, 1, student.stdout);
});

// ---------------------------------------------------------------------------------------------
// instr-create-class, instr-clone-class

test("instr-class create-class sends the create page's request at the class's school and prints the new class, in 2 requests; the dry run reads nothing", async () => {
  const start = counts();
  const dry = await run(["create-class", "--number", "DEN 400", "--name", "deneme 400", "--term", "Fall 2027", "--enrollment", "40", "--class", PROF, "--dry-run"]);
  assert.equal(dry.code, 0, dry.stdout);
  assert.equal(dry.out.would_send.body.params.school, `<the school of class ${PROF}, read when sent>`);
  assert.deepEqual(delta(start), {});
  const { code, out, stdout } = await run(["create-class", "--number", "DEN 400", "--name", "deneme 400", "--term", "Fall 2027", "--enrollment", "40", "--class", PROF]);
  assert.equal(code, 0, stdout);
  assert.deepEqual(delta(start), { [PAGE]: 1, [CREATE]: 1 });
  assert.deepEqual(lastParams(CREATE), { name: "deneme 400", course_number: "DEN 400", term: "Fall 2027", enrollment: "40", funnel_event: true, school: SCHOOL });
  assert.equal(out.outcome, "applied");
  assert.deepEqual(out.changed, [{ what: "new_class", after: site.created[0]?.id }]);
});

test("instr-class create-class refuses a missing field and an enrollment beyond the page's limit", async () => {
  const missing = await run(["create-class", "--number", "DEN 400", "--name", "deneme 400", "--class", PROF]);
  assert.equal(missing.code, 2, missing.stdout);
  assert.match(missing.stdout, /Please fill in all the fields/);
  const big = await run(["create-class", "--number", "DEN 400", "--name", "deneme 400", "--term", "Fall 2027", "--enrollment", "1000001", "--class", PROF]);
  assert.equal(big.code, 2, big.stdout);
  assert.match(big.stdout, /cannot be larger than 1000000/);
});

test("instr-class clone-class sends the clone page's request with the page's defaults from the class, and the new class shows in the menu", async () => {
  const { code, out, stdout } = await run(["clone-class", "--term", "Fall 2027", "--start-date", "09/01/2027", "--folders", "--resources", "--class", PROF]);
  assert.equal(code, 0, stdout);
  const id = site.cloned[0]?.id as string;
  assert.deepEqual(lastParams(CLONE), {
    new_course_name: "deneme 300",
    new_course_number: "DEN 300",
    anonymity: "full",
    old_course_id: PROF,
    status: "active",
    new_term: "Fall 2027",
    join_code: STORED_CODE,
    private_posts: "yes",
    start_date: "09/01/2027",
    auto_join: "all,no-profs",
    enrollment: "30",
    good: false,
    favorites: false,
    notes: false,
    clone_tags: 1,
    clone_content: "none",
    clone_resources: true,
    clone_info: false,
  });
  assert.deepEqual(out.changed, [{ what: "new_class", after: `https://piazza.com/class/${id}` }]);
  const menu = await run(["menu", "--class", PROF]);
  assert.ok(menu.out.classes.some((one: Net) => one.id === id));
});

test("instr-class clone-class refuses a missing term or start date and a date not in the page's MM/DD/YYYY; a dry run reads nothing", async () => {
  const noTerm = await run(["clone-class", "--start-date", "09/01/2027", "--class", PROF]);
  assert.equal(noTerm.code, 2, noTerm.stdout);
  const iso = await run(["clone-class", "--term", "Fall 2027", "--start-date", "2027-09-01", "--class", PROF]);
  assert.equal(iso.code, 2, iso.stdout);
  assert.match(iso.stdout, /MM\/DD\/YYYY/);
  const start = counts();
  const dry = await run(["clone-class", "--term", "Fall 2027", "--start-date", "09/01/2027", "--class", PROF, "--dry-run"]);
  assert.equal(dry.code, 0, dry.stdout);
  assert.equal(dry.out.would_send.body.params.join_code, "<this class's join_code, read when sent>");
  assert.deepEqual(delta(start), {});
});

// ---------------------------------------------------------------------------------------------
// instr-demo-link, instr-licence-portal

test("instr-class demo-link prints Share Your Class with the demo link and the page's warning, in 1 request; a class without one says so", async () => {
  const start = counts();
  const { code, out, stdout } = await run(["demo-link", "--class", PROF]);
  assert.equal(code, 0, stdout);
  assert.deepEqual(delta(start), { [PAGE]: 1 });
  assert.equal(out.demo_link, `https://piazza.com/demo_login?nid=${PROF}&auth=${DEMO_AUTH}`);
  assert.equal(out.warning, `Opening this link in the same browser will log you out as ${EMAIL}`);
  delete net(PROF).auth;
  const none = await run(["demo-link", "--class", PROF]);
  assert.equal(none.code, 1, none.stdout);
  assert.match(none.stdout, /gives class kfakeicls0001 no demo link/);
});

test("instr-class licence-portal prints the portal's prices by licence type and size, the school's terms and no licences, in 1 request", async () => {
  const start = counts();
  const { code, out, stdout } = await run(["licence-portal", "--class", PROF]);
  assert.equal(code, 0, stdout);
  assert.deepEqual(delta(start), { [PORTAL]: 1 });
  assert.equal(out.class, "deneme 300 (Spring 2027): Contribution-supported");
  assert.deepEqual(out.prices, [
    { license_type: "Individual instructor license", size: "400 student max class size", price: "$379 per term" },
    { license_type: "Individual instructor license", size: "700 student max class size", price: "$429 per term" },
    { license_type: "Individual instructor license", size: "Unlimited class size", price: "$479 per term" },
    { license_type: "Multiple instructor licenses", size: "each instructor license, regardless of class size", price: "$379 per term" },
    { license_type: "Department/Small-Institute license", size: "Up to 2,000 students", price: "$2000" },
    { license_type: "Department/Small-Institute license", size: "Up to 3,000 students", price: "$3000" },
  ]);
  assert.deepEqual(out.terms, ["Spring 2027", "Summer 2027", "Fall 2027"]);
  assert.equal(out.licenses_purchased, "0 licences bought by this account");
  assert.equal(out.licenses_granted, "0 licences granted to this account");
  assert.equal(out.available_licenses, 0);
});

test("instr-class licence-portal lists a licence the account bought; a signed-out visit asks for a session", async () => {
  ((site.portal.info.licensing as Net).licenses_purchased as Net)["kfakelic0001"] = { term: "Spring 2027", type: "individual_400", nid: PROF };
  const { code, out, stdout } = await run(["licence-portal", "--class", PROF]);
  assert.equal(code, 0, stdout);
  assert.deepEqual(out.licenses_purchased, [{ licence: "kfakelic0001", term: "Spring 2027", type: "individual_400", nid: PROF }]);
  world.fake.override(PORTAL, { status: 302, headers: { location: "/" }, body: "" }, 1);
  const out2 = await run(["licence-portal", "--class", PROF]);
  assert.notEqual(out2.code, 0, out2.stdout);
  assert.match(out2.stdout, /AUTH_REQUIRED/);
});

// ---------------------------------------------------------------------------------------------
// Dry runs of the rows that are never sent live

test("the writes that would shut the test class, cost money or add a class print their request with --dry-run and send nothing", async () => {
  const start = counts();
  const cases: Array<[string[], string, unknown]> = [
    [["status", "inactive", "--block-access"], "class-update", { id: PROF, status: "inactive", config: { inactive_private: false, inactive_block: true } }],
    [["lock", "allow-private"], "class-update", { id: PROF, status: "inactive", config: { inactive_private: true, inactive_block: false } }],
    [["lock-schedule", "add", "--from", "2027-01-10 14:00", "--to", "2027-01-10 16:00", "--timezone", "GMT+3:00"], "class-update", { id: PROF, config: { locks: ["<the scheduled locks the class has, read when sent>", { timezone: "P03", i: Date.UTC(2027, 0, 10, 11, 0), i_to: Date.UTC(2027, 0, 10, 13, 0) }] } }],
    [["lock-schedule", "delete", "1"], "class-update", { id: PROF, config: { locks: "<the scheduled locks the class has, without lock 1, read when sent>" } }],
    [["licence", "instructor"], "class-update", { id: PROF, licensing: { type: "instructor" } }],
    [["licence-code", "deneme-code"], "instr-class-licence-code", { access_code: "deneme-code", nid: PROF }],
    [["import-settings", OLD, "--info"], "instr-class-import", { nid_to: PROF, nid_from: OLD, clone_info: true }],
    [["lti-unlink", LMS_COURSE], "instr-class-lti-unlink", { network_id: PROF, lti_id: LMS_COURSE }],
    [["lti-sync"], "instr-class-lti-sync", { nid: PROF }],
    [["self-signup", "on"], "class-update", { id: PROF, auto_join: "<the class's auto_join as the page saves it (free-email when kept, code, no-profs), computed from the class when sent>" }],
  ];
  for (const [args, operation, params] of cases) {
    const { code, out, stdout } = await run([...args, "--class", PROF, "--dry-run"]);
    assert.equal(code, 0, stdout);
    assert.equal(out.dry_run, "nothing was sent", args.join(" "));
    assert.equal(out.would_send.operation, operation, args.join(" "));
    assert.deepEqual(out.would_send.body.params, params, args.join(" "));
  }
  assert.deepEqual(delta(start), {});
});
