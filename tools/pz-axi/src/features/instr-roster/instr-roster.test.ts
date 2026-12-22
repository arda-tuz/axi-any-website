import assert from "node:assert/strict";
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, beforeEach, test } from "node:test";
import { openWorld, type TestWorld } from "../../../test/e2e/harness.ts";
import { ALONE, ME, MY_EMAIL, PROF, STUDENT, SYNC, type RosterState } from "./fake.ts";

/**
 * End-to-end tests of `pz-axi instr-roster`: the CLI runs as a subprocess against the fake Piazza
 * of fake.ts, and the tests read what an agent reads. parity.md names them by title.
 */
let world: TestWorld;
let site: RosterState;
let scratch: string;

const PAGE = "class-manage";
const USERS = "network.get_all_users";
const UPDATE = "instr-roster.network.update";
const RESEND = "instr-roster.network.resend_activate";
const CSV = "instr-roster.download_roster";
const IDS = [PAGE, USERS, UPDATE, RESEND, CSV];
const WRITES = [UPDATE, RESEND];

before(async () => {
  world = await openWorld();
  site = world.stateOf<RosterState>("instr-roster");
  await world.signIn();
  // In a run of every group, other groups' fixtures of the same requests (the Manage Class page, network.update) load first: these win.
  for (const id of IDS) world.fake.select(id, 1_000_000);
  scratch = mkdtempSync(join(tmpdir(), "instr-roster-"));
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
  const result = await world.run(["instr-roster", ...args, "--json"]);
  let out: Record<string, any> = {};
  try {
    out = result.json() as Record<string, any>;
  } catch {
    // An error the CLI prints as text: the test looks at stdout.
  }
  return { code: result.code, out, stdout: result.stdout };
};
type Row = Record<string, any>;
const roster = (nid: string): Row[] => site.members[nid] as Row[];
const net = (nid: string): Row => (site.user.networks as Row[]).find((one) => one.id === nid) as Row;

/** One roster change: the page and the roster read at once, then the change; its answer gives the state after. */
async function changes(args: string[], params: unknown) {
  const start = counts();
  const { code, out, stdout } = await run(args);
  assert.equal(code, 0, stdout);
  assert.deepEqual(delta(start), { [PAGE]: 1, [USERS]: 1, [UPDATE]: 1 });
  assert.deepEqual(lastParams(UPDATE), params);
  assert.equal(out.outcome, "applied", stdout);
  return out;
}

// ---------------------------------------------------------------------------------------------
// The rosters

test("instr-roster students lists the Students Roster in the page's order, last name first, with the enrolled bar and who has not activated, in 2 requests", async () => {
  const start = counts();
  const { code, out, stdout } = await run(["students", "--class", PROF]);
  assert.equal(code, 0, stdout);
  assert.deepEqual(delta(start), { [PAGE]: 1, [USERS]: 1 });
  assert.equal(out.view, `Students Roster of class ${PROF}, the page's order: by last name, names shown "Last, First"`);
  assert.equal(out.enrolled, "3 enrolled out of 40 (estimated)");
  assert.equal(out.not_activated, "1 student has not activated his/her account. Resend activation email?");
  assert.equal(out.about, "The following students are enrolled in your class. Those who've activated their accounts will have names alongside their email addresses.");
  assert.match(out.enrolment, /^Have all of your students been enrolled yet\?.*Once added, they receive a Welcome email/);
  // "Ogrenci, Zeynep" and "Veli, ali" sort case-insensitively; the student without a name comes last; the one marked `us` is not listed.
  assert.deepEqual(out.students, [
    { id: "kfakeusr0002", name: "Ogrenci, Zeynep", email: "zeynep@example.edu", activated: "yes" },
    { id: "kfakeusr0004", name: "Veli, ali", email: "ali@example.edu", activated: "yes" },
    { id: "kfakeusr0003", name: "-", email: "pending@example.edu", activated: "no" },
  ]);
  assert.equal(out.count, "3 of 3 students");
  assert.ok(out.help.some((line: string) => line.includes(`instr-roster resend-activation --class ${PROF}`)));
});

test("instr-roster students --sort first keeps the names as they are; a class without students says so; a class the account studies in is refused", async () => {
  const first = await run(["students", "--sort", "first", "--class", PROF]);
  assert.deepEqual(first.out.students.map((one: Row) => one.name), ["ali Veli", "Zeynep Ogrenci", "-"]);
  const alone = await run(["students", "--class", ALONE]);
  assert.equal(alone.code, 0, alone.stdout);
  assert.equal(alone.out.enrolled, "0 enrolled out of 1 (estimated)");
  assert.equal(alone.out.students, "0 students in class kfakerst0003");
  assert.equal(alone.out.not_activated, undefined);
  const sync = await run(["students", "--class", SYNC]);
  assert.match(sync.out.enrolment, /Enrollment only allowed through LTI when automatic roster sync is enabled$/);
  assert.deepEqual(sync.out.help, ["The roster comes from the LMS: the page has no enrolment form and the lists cannot be edited"]);
  const student = await run(["students", "--class", STUDENT]);
  assert.equal(student.code, 1, student.stdout);
  assert.equal(student.out.code, "FORBIDDEN");
  assert.match(student.out.error, /the account is a student of class kfakerst0002/);
});

test("instr-roster instructors lists the Instructor Roster with each role and N Currently Enrolled, the account's two addresses as the site keeps them", async () => {
  const start = counts();
  const { code, out, stdout } = await run(["instructors", "--class", PROF]);
  assert.equal(code, 0, stdout);
  assert.deepEqual(delta(start), { [PAGE]: 1, [USERS]: 1 });
  assert.equal(out.enrolled, "2 Currently Enrolled");
  assert.equal(out.about, "The following instructors are enrolled in your class. Those who've activated their accounts will have names alongside their email addresses.");
  assert.deepEqual(out.instructors, [
    { id: ME, name: "Instructor, Sample", email: "instructor@example.edu, sample.instructor@example.org", role: "professor" },
    { id: "kfakeusr0001", name: "Yardimci, Deniz Assistant", email: "ta@example.edu", role: "ta" },
  ]);
  assert.match(out.enrolment, /^Make sure all instructors are enrolled in the course\./);
});

test("instr-roster download saves the CSV under the site's name in 1 request, never overwriting: the same file is a no-op, a changed one is saved beside it", async () => {
  const dir = join(scratch, "csv");
  const start = counts();
  const { code, out, stdout } = await run(["download", "--out", dir, "--class", PROF]);
  assert.equal(code, 0, stdout);
  assert.deepEqual(delta(start), { [CSV]: 1 });
  assert.deepEqual(world.fake.sent(CSV).at(-1)?.query, { order: "lastname" });
  assert.equal(out.result, "saved");
  assert.equal(out.file, join(dir, "piazza-den410_roster.csv"));
  assert.equal(out.rows, "5 members: 3 Student, 1 Instructor, 1 TA");
  const text = readFileSync(out.file, "utf8");
  assert.match(text, /^name,email,role,groups\n/);
  assert.match(text, /"Ogrenci, Zeynep",zeynep@example.edu,Student,/);
  const again = await run(["download", "--out", dir, "--class", PROF]);
  assert.equal(again.out.result, "already downloaded: the same file is in the folder (no-op)");
  roster(PROF).push({ ...roster(PROF)[2], id: "kfakeusr0009", name: "Yeni Kisi", email: "yeni@example.edu" });
  const changed = await run(["download", "--out", dir, "--sort", "first", "--class", PROF]);
  assert.equal(changed.out.file, join(dir, "piazza-den410_roster (1).csv"));
  assert.deepEqual(world.fake.sent(CSV).at(-1)?.query, {});
  assert.deepEqual(readdirSync(dir).sort(), ["piazza-den410_roster (1).csv", "piazza-den410_roster.csv"]);
  // A class the account does not teach answers a web page: refused, nothing saved.
  const wrong = await run(["download", "--out", join(scratch, "none"), "--class", STUDENT]);
  assert.equal(wrong.code, 1, wrong.stdout);
  assert.equal(wrong.out.code, "PZ_ERROR");
  assert.match(wrong.out.error, /is not the roster/);
});

// ---------------------------------------------------------------------------------------------
// The estimate

test("instr-roster estimate saves enrollment and reads it back in 3 requests; the same size is a no-op; a size that is not a whole number above 0 is refused", async () => {
  const start = counts();
  const { code, out, stdout } = await run(["estimate", "2", "--class", ALONE]);
  assert.equal(code, 0, stdout);
  assert.deepEqual(delta(start), { [PAGE]: 2, [UPDATE]: 1 });
  assert.deepEqual(lastParams(UPDATE), { id: ALONE, enrollment: 2 });
  assert.equal(out.outcome, "applied", stdout);
  assert.deepEqual(out.changed, [{ what: "estimated_class_size", before: "1", after: "2" }]);
  assert.deepEqual(out.help, [`Run \`pz-axi instr-roster estimate 1 --class ${ALONE}\` to put back 1`, `Run \`pz-axi instr-roster students --class ${ALONE}\` to check`].slice(0, out.help.length));
  assert.equal(net(ALONE).enrollment, 2);
  const same = await run(["estimate", "2", "--class", ALONE]);
  assert.equal(same.out.outcome, "no-op");
  for (const bad of ["0", "2.5", "many"]) {
    const refused = await run(["estimate", bad, "--class", ALONE]);
    assert.equal(refused.code, 2, refused.stdout);
    assert.match(refused.out.error, /a whole number of at least 1/);
  }
});

// ---------------------------------------------------------------------------------------------
// Enrolling students

test("instr-roster enroll sends add_students with no_downgrade at the first request and prints each address's standing from the answer; --file parses a file as the page does", async () => {
  const out = await changes(["enroll", "New.Student@example.com;", "zeynep@example.edu", "--class", PROF], { id: PROF, no_downgrade: true, add_students: "New.Student@example.com,zeynep@example.edu" });
  assert.deepEqual(out.changed, [{ what: "New.Student@example.com", before: "not in the class", after: "student (not activated)" }]);
  assert.match(out.result, /Your invites have been sent!/);
  assert.equal(out.target, `class ${PROF} (DEN 410): Enroll Students, Add Students`);
  const file = join(scratch, "list.csv");
  writeFileSync(file, "name,email\nDeneme Bir,deneme1@example.com\n\"Iki, Deneme\" <deneme2@example.com>\nno address here\n");
  const fromFile = await changes(["enroll", "--file", file, "--class", PROF], { id: PROF, no_downgrade: true, add_students: "deneme1@example.com,deneme2@example.com" });
  assert.match(fromFile.result, /Your students have been enrolled successfully/);
  assert.equal(fromFile.target, `class ${PROF} (DEN 410): Enroll Students, upload a file`);
});

test("instr-roster enroll refuses with the page's alerts and under LMS roster sync; an address list already in the class is a no-op after the reads", async () => {
  const none = await run(["enroll", "not-an-address", "--class", PROF]);
  assert.equal(none.code, 2, none.stdout);
  assert.equal(none.out.error, "Please enter one or more email address");
  const empty = join(scratch, "empty.txt");
  writeFileSync(empty, "nothing to see\n");
  const file = await run(["enroll", "--file", empty, "--class", PROF]);
  assert.equal(file.out.error, "File does not contain any emails");
  const both = await run(["enroll", "a@example.com", "--file", empty, "--class", PROF]);
  assert.equal(both.code, 2);
  const sync = await run(["enroll", "a@example.com", "--class", SYNC]);
  assert.equal(sync.code, 1, sync.stdout);
  assert.equal(sync.out.code, "FORBIDDEN");
  assert.match(sync.out.error, /Enrollment only allowed through LTI/);
  const start = counts();
  const same = await run(["enroll", "ZEYNEP@example.edu", MY_EMAIL, "--class", PROF]);
  assert.equal(same.out.outcome, "no-op", same.stdout);
  assert.match(same.out.result ?? same.out.reason ?? same.stdout, /already in class/);
  assert.deepEqual(delta(start), { [PAGE]: 1, [USERS]: 1 });
});

test("instr-roster add-drop asks the site which addresses it would add and which students drop, and the help line carries them into add-drop-confirm, which sends both in one request", async () => {
  const start = counts();
  const check = await run(["add-drop", "zeynep@example.edu", "newcomer@example.com", "--class", PROF]);
  assert.equal(check.code, 0, check.stdout);
  assert.deepEqual(delta(start), { [PAGE]: 1, [USERS]: 1, [UPDATE]: 1 });
  assert.deepEqual(lastParams(UPDATE), { id: PROF, add_drop: true, no_downgrade: true, add_students: "newcomer@example.com,zeynep@example.edu" });
  assert.deepEqual(check.out.changed, [
    { what: "would_add", after: "newcomer@example.com" },
    { what: "would_drop", after: "ali@example.edu (kfakeusr0004), pending@example.edu (kfakeusr0003)" },
  ]);
  assert.deepEqual(check.out.help.slice(0, 1), [`Run \`pz-axi instr-roster add-drop-confirm --add newcomer@example.com --drop kfakeusr0004,kfakeusr0003 --class ${PROF}\` to add and drop them, leaving out any you would not ("Add/drop selected students")`]);
  // Nothing changed yet.
  assert.equal(roster(PROF).length, 6);
  const out = await changes(["add-drop-confirm", "--add", "newcomer@example.com", "--drop", "kfakeusr0004,pending@example.edu", "--class", PROF], { id: PROF, no_downgrade: true, add_students: "newcomer@example.com", remove_users: ["kfakeusr0004", "kfakeusr0003"] });
  assert.match(out.result, /Success! You've added 1 new student\(s\) and removed 2 student\(s\)\./);
  assert.deepEqual(out.changed, [
    { what: "newcomer@example.com", before: "not in the class", after: "student (not activated)" },
    { what: "ali@example.edu", before: "student", after: "not in the class" },
    { what: "pending@example.edu", before: "student (not activated)", after: "not in the class" },
  ]);
  const matching = await run(["add-drop", "zeynep@example.edu", "newcomer@example.com", "--class", PROF]);
  assert.deepEqual(matching.out.help.slice(0, 1), ["Nothing to add or drop: the roster matches the class's students"]);
  const instructor = await run(["add-drop-confirm", "--drop", "ta@example.edu", "--class", PROF]);
  assert.equal(instructor.code, 2, instructor.stdout);
  assert.match(instructor.out.error, /is an instructor of class kfakerst0001 \(ta\): Add\/Drop drops students only/);
});

// ---------------------------------------------------------------------------------------------
// Un-enrolling, activation emails

test("instr-roster remove un-enrolls the students named by address or id, names the page's question when every student is selected, and refuses an instructor", async () => {
  const out = await changes(["remove", "ALI@example.edu", "--class", PROF], { id: PROF, remove_users: ["kfakeusr0004"] });
  assert.deepEqual(out.changed, [{ what: "ali@example.edu", before: "student", after: "not in the class" }]);
  const dry = await run(["remove", "zeynep@example.edu", "kfakeusr0003", "--class", PROF, "--dry-run"]);
  assert.match(dry.out.effect ?? JSON.stringify(dry.out), /The page asks first: "Un-enroll student\(s\)\?/);
  const wrong = await run(["remove", "ta@example.edu", "--class", PROF]);
  assert.equal(wrong.code, 2, wrong.stdout);
  assert.match(wrong.out.error, /is an instructor \(ta\) of class kfakerst0001: use `pz-axi instr-roster remove-instructor`/);
  const unknown = await run(["remove", "nobody@example.com", "--class", PROF]);
  assert.equal(unknown.out.code, "NOT_FOUND");
});

test("instr-roster resend-activation re-sends the welcome email to the students who have not activated, and is refused when there is none", async () => {
  const start = counts();
  const { code, out, stdout } = await run(["resend-activation", "--class", PROF]);
  assert.equal(code, 0, stdout);
  assert.deepEqual(delta(start), { [PAGE]: 1, [USERS]: 1, [RESEND]: 1 });
  assert.deepEqual(lastParams(RESEND), { id: PROF });
  assert.equal(out.outcome, "accepted", stdout);
  assert.equal(out.result, `sent the activation email again to 1 student (the page then says "Activation email resent to 1 student."): the site accepted the request`);
  assert.deepEqual(out.changed, [{ what: "activation_email", sent: "re-sent to 1 student" }]);
  assert.deepEqual(site.resent, [PROF]);
  const none = await run(["resend-activation", "--class", ALONE]);
  assert.equal(none.code, 1, none.stdout);
  assert.equal(none.out.code, "NOT_FOUND");
  assert.match(none.out.error, /has activated an account: the page shows no "Resend activation email\?" link/);
});

// ---------------------------------------------------------------------------------------------
// Instructors

test("instr-roster enroll-instructors sends add_inst and add_ta as the modal does, and says when an address is already in the class with another role", async () => {
  const out = await changes(["enroll-instructors", "--professor", "prof@example.com", "--ta", "newta@example.com,zeynep@example.edu", "--class", PROF], { id: PROF, add_inst: "prof@example.com", add_ta: "newta@example.com,zeynep@example.edu" });
  assert.deepEqual(out.changed, [
    { what: "prof@example.com", before: "not in the class", after: "professor" },
    { what: "newta@example.com", before: "not in the class", after: "ta" },
    { what: "zeynep@example.edu", before: "student", after: "ta" },
  ]);
  const dry = await run(["enroll-instructors", "--professor", "ta@example.edu", "--class", PROF, "--dry-run"]);
  assert.match(dry.out.effect ?? JSON.stringify(dry.out), /Already in the class with another role: ta@example.edu \(ta\); the page has no other way to change a role, and what the site does here was never tried/);
  const both = await run(["enroll-instructors", "--professor", "x@example.com", "--ta", "x@example.com", "--class", PROF]);
  assert.equal(both.code, 2);
  assert.match(both.out.error, /a professor or a TA, not both/);
  const same = await run(["enroll-instructors", "--ta", "ta@example.edu", "--class", PROF]);
  assert.equal(same.out.outcome, "no-op");
});

test("instr-roster remove-instructor un-enrolls an instructor, and says so when it is the account itself and the only instructor", async () => {
  const out = await changes(["remove-instructor", "ta@example.edu", "--class", PROF], { id: PROF, remove_users: ["kfakeusr0001"] });
  assert.deepEqual(out.changed, [{ what: "ta@example.edu", before: "ta", after: "not in the class" }]);
  const self = await run(["remove-instructor", MY_EMAIL, "--class", ALONE, "--dry-run"]);
  assert.equal(self.code, 0, self.stdout);
  assert.match(self.out.effect ?? JSON.stringify(self.out), /You are about to un-enroll the only instructor\(s\) in this class.*This is the signed-in account/);
  const student = await run(["remove-instructor", "zeynep@example.edu", "--class", PROF]);
  assert.equal(student.code, 2);
});

test("the roster writes print their request with --dry-run and send nothing: enroll, add-drop, add-drop-confirm, remove, resend-activation, enroll-instructors, remove-instructor, estimate", async () => {
  const cases: Array<[string[], Record<string, unknown>]> = [
    [["enroll", "deneme@example.com"], { id: PROF, no_downgrade: true, add_students: "deneme@example.com" }],
    [["add-drop", "deneme@example.com"], { id: PROF, add_drop: true, no_downgrade: true, add_students: "deneme@example.com" }],
    [["add-drop-confirm", "--add", "deneme@example.com", "--drop", "kfakeusr0002"], { id: PROF, no_downgrade: true, add_students: "deneme@example.com", remove_users: ["kfakeusr0002"] }],
    [["remove", "kfakeusr0002"], { id: PROF, remove_users: ["kfakeusr0002"] }],
    [["resend-activation"], { id: PROF }],
    [["enroll-instructors", "--ta", "deneme@example.com"], { id: PROF, add_ta: "deneme@example.com" }],
    [["remove-instructor", "kfakeusr0001"], { id: PROF, remove_users: ["kfakeusr0001"] }],
    [["estimate", "5"], { id: PROF, enrollment: 5 }],
  ];
  for (const [args, params] of cases) {
    const start = counts();
    const { code, out, stdout } = await run([...args, "--class", PROF, "--dry-run"]);
    assert.equal(code, 0, stdout);
    assert.equal(out.dry_run, "nothing was sent", stdout);
    assert.deepEqual(out.would_send.body.params, params, args.join(" "));
    for (const id of WRITES) assert.equal(delta(start)[id], undefined, `${args[0]} sent ${id}`);
  }
  assert.equal(roster(PROF).length, 6);
  assert.deepEqual(site.resent, []);
});
