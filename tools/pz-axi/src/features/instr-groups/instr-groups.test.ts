import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, beforeEach, test } from "node:test";
import { openWorld, rpcError, type TestWorld } from "../../../test/e2e/harness.ts";
import { CLOSED_REQUEST, EMPTY, GROUP_A, GROUP_B, GROUP_SYNC, ME, MY_EMAIL, MY_REQUEST, OTHER_REQUEST, PROF, STUDENT, SYNC, TEAMMATE_POST, type GroupsState } from "./fake.ts";

/**
 * End-to-end tests of `pz-axi instr-groups`: the CLI runs as a subprocess against the fake Piazza
 * of fake.ts, and the tests read what an agent reads. parity.md names them by title.
 */
let world: TestWorld;
let site: GroupsState;
let scratch: string;

const PAGE = "class-manage";
const USERS = "network.get_all_users";
const SAVE = "instr-groups.network.set_class_sections";
const MEMBERS = "instr-groups.network.manage_users_to_sections";
const IMPORT = "instr-groups.network.set_users_to_sections";
const REQUESTS = "instr-groups.network.get_groups";
const CLOSE_ALL = "instr-groups.network.close_all_groups";
const FEED = "instr-groups.network.get_my_feed";
const PUBLIC = "instr-groups.content.make_public";
const PRIVATE = "instr-groups.content.make_private";
const IDS = [PAGE, USERS, SAVE, MEMBERS, IMPORT, REQUESTS, CLOSE_ALL, FEED, PUBLIC, PRIVATE];
const WRITES = [SAVE, MEMBERS, IMPORT, CLOSE_ALL, PUBLIC, PRIVATE];
const NEW_ID = new RegExp(`^[0-9a-z]{11}_${PROF}$`);

before(async () => {
  world = await openWorld();
  site = world.stateOf<GroupsState>("instr-groups");
  await world.signIn();
  // In a run of every group, other groups' fixtures of the same requests (the Manage Class page, get_all_users, ...) load first: these win.
  for (const id of IDS) world.fake.select(id, 1_000_000);
  scratch = mkdtempSync(join(tmpdir(), "instr-groups-"));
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
const lastParams = (id: string): any => (world.fake.sent(id).at(-1)?.body as { params?: unknown } | undefined)?.params;
const run = async (args: string[]) => {
  const result = await world.run(["instr-groups", ...args, "--json"]);
  let out: Record<string, any> = {};
  try {
    out = result.json() as Record<string, any>;
  } catch {
    // An error the CLI prints as text: the test looks at stdout.
  }
  return { code: result.code, out, stdout: result.stdout };
};
type Row = Record<string, any>;
const sections = (nid: string): Row => (site.user.networks as Row[]).find((one) => one.id === nid)?.config.class_sections;
const memberOf = (nid: string, id: string): Row => (site.members[nid] as Row[]).find((one) => one.id === id) as Row;
const file = (name: string, text: string): string => {
  const path = join(scratch, name);
  writeFileSync(path, text);
  return path;
};

// ---------------------------------------------------------------------------------------------
// Reads

test("instr-groups list shows Manage Class Groups in the page's order with (N students, M instructors) and the allow-join choice, in 2 requests", async () => {
  const start = counts();
  const { code, out, stdout } = await run(["list", "--class", PROF]);
  assert.equal(code, 0, stdout);
  assert.deepEqual(delta(start), { [PAGE]: 1, [USERS]: 1 });
  assert.equal(out.class, "DEN 510: deneme 510");
  assert.equal(out.allow_students_to_join, "No");
  assert.match(out.about, /^Students can look up their group membership under Resources > Groups\./);
  // The member marked `us` is not counted; the no-break space is the page's.
  assert.deepEqual(out.groups, [
    { id: GROUP_A, name: "deneme-grup-a", members: "(1 student,\u00a02 instructors)" },
    { id: GROUP_B, name: "Section 2", members: "(1 student,\u00a01 instructor)" },
  ]);
  assert.equal(out.count, "2 of 2 groups");
  assert.ok(out.help.some((line: string) => line.includes(`instr-groups allow-join yes --class ${PROF}`)));
});

test("instr-groups list of a class without groups says so with the page's words; a class the account studies in is refused; LMS sync is named", async () => {
  const none = await run(["list", "--class", EMPTY]);
  assert.equal(none.code, 0, none.stdout);
  assert.equal(none.out.groups, `0 groups in class ${EMPTY}`);
  assert.match(none.out.enable, /^Enable Group Based Discussion: Group Based Discussion allows instructors and students to post to a subset of students/);
  const student = await run(["list", "--class", STUDENT]);
  assert.equal(student.code, 1, student.stdout);
  assert.equal(student.out.code, "FORBIDDEN");
  assert.match(student.out.error, /Manage Class \(Create Groups\) is shown only to its instructors/);
  const sync = await run(["list", "--class", SYNC]);
  assert.equal(sync.out.allow_students_to_join, "Yes");
  assert.match(sync.out.about, /^Students can assign themselves to a particular group/);
  assert.ok(sync.out.help.some((line: string) => line.startsWith("The roster is synced from the LMS")));
});

test("instr-groups members lists the group's instructors and students with the page's headings; a group is named by id or name, an unknown or shared name is refused", async () => {
  const start = counts();
  const { code, out, stdout } = await run(["members", "deneme-grup-a", "--class", PROF]);
  assert.equal(code, 0, stdout);
  assert.deepEqual(delta(start), { [PAGE]: 1, [USERS]: 1 });
  assert.equal(out.id, GROUP_A);
  assert.deepEqual(out.instructors, [
    { name: "Sample Instructor", email: MY_EMAIL, role: "professor", id: ME },
    { name: "Deniz Yardimci", email: "ta@example.edu", role: "ta", id: "kfakeusr0011" },
  ]);
  assert.deepEqual(out.students, [{ name: "Zeynep Ogrenci", email: "zeynep@example.edu", id: "kfakeusr0012" }]);
  assert.equal(out.students_heading, "The following students are in this group.");
  const byId = await run(["members", GROUP_B, "--class", PROF]);
  assert.equal(byId.out.group, "Section 2");
  const caseless = await run(["members", "section 2", "--class", PROF]);
  assert.equal(caseless.out.id, GROUP_B);
  const unknown = await run(["members", "nope", "--class", PROF]);
  assert.equal(unknown.out.code, "NOT_FOUND");
  assert.match(unknown.out.error, /has no group "nope"; its groups: "deneme-grup-a", "Section 2"/);
  sections(PROF).section_list.push({ id: `ddddddddddd_${PROF}`, name: "Section 2" });
  const shared = await run(["members", "Section 2", "--class", PROF]);
  assert.equal(shared.code, 2, shared.stdout);
  assert.match(shared.out.error, new RegExp(`2 groups of class ${PROF} are named "Section 2": name one by its id \\(${GROUP_B}, ddddddddddd_${PROF}\\)`));
});

// ---------------------------------------------------------------------------------------------
// The list of groups

test("instr-groups create sends the whole list with the new group last, allow_enroll as the class has it, and reads it back in 3 requests; the site seats the instructors in it", async () => {
  const start = counts();
  const { code, out, stdout } = await run(["create", "  deneme-yeni ", "--class", PROF]);
  assert.equal(code, 0, stdout);
  assert.deepEqual(delta(start), { [PAGE]: 2, [SAVE]: 1 });
  const sent = lastParams(SAVE);
  assert.equal(sent.nid, PROF);
  assert.equal(sent.class_sections.allow_enroll, 0);
  assert.deepEqual(sent.class_sections.section_list.slice(0, 2), [{ id: GROUP_A, name: "deneme-grup-a" }, { id: GROUP_B, name: "Section 2" }]);
  const made = sent.class_sections.section_list[2];
  assert.equal(made.name, "deneme-yeni");
  assert.match(made.id, NEW_ID);
  assert.equal(out.outcome, "applied", stdout);
  assert.deepEqual(out.changed, [{ what: made.id, before: "-", after: "deneme-yeni" }]);
  assert.ok(out.help.some((line: string) => line.includes(`instr-groups delete ${made.id} --class ${PROF}`)));
  // The site seats the class's instructors in a new group (seen live): the list counts them.
  const listed = await run(["list", "--class", PROF]);
  assert.deepEqual(listed.out.groups.at(-1), { id: made.id, name: "deneme-yeni", members: "(0 students,\u00a02 instructors)" });
  // A class that never had allow_enroll gets none.
  await run(["create", "deneme-ilk", "--class", EMPTY]);
  assert.deepEqual(Object.keys(lastParams(SAVE).class_sections), ["section_list"]);
});

test("instr-groups create --numbered makes <name> 1 to <name> n; the page's name checks and the 1 to 100 range are refused before any request", async () => {
  const out = (await run(["create", "deneme-takim", "--numbered", "3", "--class", PROF])).out;
  assert.deepEqual(out.changed.map((one: Row) => one.after), ["deneme-takim 1", "deneme-takim 2", "deneme-takim 3"]);
  assert.deepEqual(lastParams(SAVE).class_sections.section_list.map((one: Row) => one.name), ["deneme-grup-a", "Section 2", "deneme-takim 1", "deneme-takim 2", "deneme-takim 3"]);
  const start = counts();
  const empty = await run(["create", "   ", "--class", PROF]);
  assert.equal(empty.code, 2, empty.stdout);
  assert.equal(empty.out.error, "Group name must not be empty");
  const long = await run(["create", "deneme-".padEnd(31, "x"), "--class", PROF]);
  assert.match(long.out.error, /^Group name must not be longer than 30 characters \("deneme-x+" has 31\)$/);
  for (const n of ["0", "101"]) {
    const refused = await run(["create", "deneme", "--numbered", n, "--class", PROF]);
    assert.match(refused.out.error, /--numbered takes 1 to 100/);
  }
  assert.deepEqual(delta(start), {});
});

test("instr-groups rename changes only that entry of the whole list; the name it has is a no-op after 1 request, as the page sends nothing", async () => {
  const start = counts();
  const { code, out, stdout } = await run(["rename", GROUP_B, "deneme-iki", "--class", PROF]);
  assert.equal(code, 0, stdout);
  assert.deepEqual(delta(start), { [PAGE]: 2, [SAVE]: 1 });
  assert.deepEqual(lastParams(SAVE), { nid: PROF, class_sections: { section_list: [{ id: GROUP_A, name: "deneme-grup-a" }, { id: GROUP_B, name: "deneme-iki" }], allow_enroll: 0 } });
  assert.deepEqual(out.changed, [{ what: GROUP_B, before: "Section 2", after: "deneme-iki" }]);
  const again = counts();
  const same = await run(["rename", "deneme-iki", "deneme-iki", "--class", PROF]);
  assert.equal(same.out.outcome, "no-op", same.stdout);
  assert.deepEqual(delta(again), { [PAGE]: 1 });
});

test("instr-groups delete leaves the groups out of the whole list in one request, with the page's question per group in the effect", async () => {
  await run(["create", "deneme-sil", "--numbered", "2", "--class", PROF]);
  const made = sections(PROF).section_list.slice(2).map((one: Row) => one.id);
  const dry = await run(["delete", ...made, "--class", PROF, "--dry-run"]);
  assert.match(dry.out.effect, /the page asks first: Are you sure you want to delete group "deneme-sil 1"\? Are you sure you want to delete group "deneme-sil 2"\? and sends the whole list without them$/);
  const start = counts();
  const { code, out, stdout } = await run(["delete", ...made, "--class", PROF]);
  assert.equal(code, 0, stdout);
  assert.deepEqual(delta(start), { [PAGE]: 2, [SAVE]: 1 });
  assert.deepEqual(lastParams(SAVE).class_sections.section_list, [{ id: GROUP_A, name: "deneme-grup-a" }, { id: GROUP_B, name: "Section 2" }]);
  assert.deepEqual(out.changed.map((one: Row) => [one.before, one.after]), [["deneme-sil 1", "-"], ["deneme-sil 2", "-"]]);
});

test("instr-groups allow-join yes sends allow_enroll 1 with the list as it is and reads it back; the value it has is a no-op; anything but yes or no is refused", async () => {
  const start = counts();
  const { code, out, stdout } = await run(["allow-join", "yes", "--class", PROF]);
  assert.equal(code, 0, stdout);
  assert.deepEqual(delta(start), { [PAGE]: 2, [SAVE]: 1 });
  assert.deepEqual(lastParams(SAVE), { nid: PROF, class_sections: { section_list: [{ id: GROUP_A, name: "deneme-grup-a" }, { id: GROUP_B, name: "Section 2" }], allow_enroll: 1 } });
  assert.deepEqual(out.changed, [{ what: "allow_students_to_join", before: "No", after: "Yes" }]);
  assert.deepEqual(out.help, [`Run \`pz-axi instr-groups allow-join no --class ${PROF}\` to put it back`]);
  const same = await run(["allow-join", "YES", "--class", PROF]);
  assert.equal(same.out.outcome, "no-op");
  const off = await run(["allow-join", "no", "--class", PROF]);
  assert.equal(lastParams(SAVE).class_sections.allow_enroll, 0);
  assert.deepEqual(off.out.changed, [{ what: "allow_students_to_join", before: "Yes", after: "No" }]);
  const bad = await run(["allow-join", "maybe", "--class", PROF]);
  assert.equal(bad.code, 2);
  assert.match(bad.out.error, /say yes or no/);
});

test("a save of the list the site refuses is an error with the site's sentence, and the list stays as it was", async () => {
  world.fake.override(SAVE, rpcError("Invalid class sections"), 1);
  const { code, out, stdout } = await run(["rename", GROUP_A, "deneme-yok", "--class", PROF]);
  assert.equal(code, 1, stdout);
  assert.match(out.error, /Invalid class sections/);
  assert.equal(sections(PROF).section_list[0].name, "deneme-grup-a");
});

// ---------------------------------------------------------------------------------------------
// Members

test("instr-groups members-add sends the students' box without is_prof and the instructors' box with is_prof 1 (me: the account's address), and prints each address's standing from the answer", async () => {
  const start = counts();
  const student = await run(["members-add", "Section 2", "can@example.edu", "--as", "student", "--class", PROF]);
  assert.equal(student.code, 0, student.stdout);
  assert.deepEqual(delta(start), { [PAGE]: 1, [USERS]: 1, [MEMBERS]: 1 });
  assert.deepEqual(lastParams(MEMBERS), { nid: PROF, section: GROUP_B, add_emails: "can@example.edu" });
  assert.deepEqual(student.out.changed, [{ what: "can@example.edu", before: "student, not in the group", after: "student in the group" }]);
  assert.equal(student.out.target, `class ${PROF} (DEN 510): Manage Class Groups, group "Section 2" (${GROUP_B}), Add Students`);
  const dry = await run(["members-add", "Section 2", MY_EMAIL, "--as", "instructor", "--class", PROF, "--dry-run"]);
  assert.match(dry.out.effect, /The page asks first: "Enroll as class instructors\?" "You are about to enroll these users as instructors in this group\. They will become instructors for this class if they are not already\."/);
  // `me` is the signed-in account's address.
  const prof = await run(["members-add", GROUP_B, "me", "--as", "instructor", "--class", PROF]);
  assert.deepEqual(lastParams(MEMBERS), { nid: PROF, section: GROUP_B, add_emails: MY_EMAIL, is_prof: 1 });
  assert.deepEqual(prof.out.changed, [{ what: MY_EMAIL, before: "professor, not in the group", after: "professor in the group" }]);
  assert.deepEqual(memberOf(PROF, ME).class_sections, [GROUP_A, GROUP_B]);
});

test("instr-groups members-add says what the page says when an address could not be added, is a no-op when every address is in the group, and needs --as", async () => {
  const { out, stdout } = await run(["members-add", "deneme-grup-a", "nobody@example.com", "can@example.edu", "--as", "student", "--class", PROF]);
  assert.equal(out.outcome, "applied", stdout);
  assert.equal(out.site_says, '"Some users were not enrolled": "Successfully added 1 users to group deneme-grup-a" "The following addresses could not be added: nobody@example.com" "Please enroll users via your LMS before adding them to groups."');
  assert.match(out.result ?? "", /added can@example.edu, nobody@example.com to the group "deneme-grup-a"/);
  const start = counts();
  const same = await run(["members-add", "deneme-grup-a", "zeynep@example.edu", "--as", "student", "--class", PROF]);
  assert.equal(same.out.outcome, "no-op", same.stdout);
  assert.deepEqual(delta(start), { [PAGE]: 1, [USERS]: 1 });
  const none = await run(["members-add", "deneme-grup-a", "zeynep@example.edu", "--class", PROF]);
  assert.equal(none.code, 2);
  assert.match(none.out.error, /--as student \(Add Students\) or --as instructor/);
  const sync = await run(["members-add", GROUP_SYNC, "sync@example.edu", "--as", "instructor", "--class", SYNC, "--dry-run"]);
  assert.doesNotMatch(sync.out.effect, /Enroll as class instructors/);
  assert.match(sync.out.effect, /Already in the class with another role: sync@example.edu \(student\); the page says they become instructors of the class/);
});

test("instr-groups members-remove sends remove_ids, gives the page's question when every instructor of the group goes, and refuses a member outside the group", async () => {
  const start = counts();
  const { code, out, stdout } = await run(["members-remove", "deneme-grup-a", "zeynep@example.edu", "--class", PROF]);
  assert.equal(code, 0, stdout);
  assert.deepEqual(delta(start), { [PAGE]: 1, [USERS]: 1, [MEMBERS]: 1 });
  assert.deepEqual(lastParams(MEMBERS), { nid: PROF, section: GROUP_A, remove_ids: ["kfakeusr0012"] });
  assert.deepEqual(out.changed, [{ what: "zeynep@example.edu", before: "student in the group", after: "student, not in the group" }]);
  const dry = await run(["members-remove", "deneme-grup-a", "me", "ta@example.edu", "--class", PROF, "--dry-run"]);
  assert.deepEqual(dry.out.would_send.body.params, { nid: PROF, section: GROUP_A, remove_ids: [ME, "kfakeusr0011"] });
  assert.match(dry.out.effect, /The page asks first: "Un-enroll instructor\(s\)\?" "You are un-enrolling all instructors from this group\. You will no longer see any student activity\."/);
  assert.match(dry.out.effect, /This is the signed-in account: it no longer reads or posts in the group/);
  const outside = await run(["members-remove", "deneme-grup-a", "ali@example.edu", "--class", PROF]);
  assert.equal(outside.out.code, "NOT_FOUND");
  assert.match(outside.out.error, /ali@example.edu is not in the group "deneme-grup-a"/);
});

// ---------------------------------------------------------------------------------------------
// Groups from a CSV file

test("instr-groups csv reads the file as the page does and sends every change at once with allow_enroll 0; update mode keeps the groups the file does not name", async () => {
  const path = file("groups.csv", "email,group\nzeynep@example.edu, Section 2 ,deneme-grup-a\nali@example.edu,deneme-yeni\n\nnobody@example.com,Section 2\n");
  const dry = await run(["csv", path, "--class", PROF, "--dry-run"]);
  assert.equal(dry.code, 0, dry.stdout);
  assert.match(dry.out.effect, /^Review group assignment changes: groups added: "deneme-yeni"; zeynep@example.edu: joins "Section 2"; ali@example.edu: joins "deneme-yeni", leaves "Section 2"; not in the class, skipped: nobody@example.com; students the file leaves out: can@example.edu$/);
  const start = counts();
  const { code, out, stdout } = await run(["csv", path, "--class", PROF]);
  assert.equal(code, 0, stdout);
  assert.deepEqual(delta(start), { [PAGE]: 2, [USERS]: 2, [IMPORT]: 1 });
  const sent = lastParams(IMPORT);
  const fresh = sent.class_sections.section_list[0];
  assert.equal(fresh.name, "deneme-yeni");
  assert.match(fresh.id, NEW_ID);
  assert.deepEqual(sent, {
    nid: PROF,
    class_sections: { allow_enroll: 0, section_list: [fresh, { id: GROUP_A, name: "deneme-grup-a" }, { id: GROUP_B, name: "Section 2" }] },
    diffs: [
      { id: "kfakeusr0012", add: [GROUP_B], del: [] },
      { id: "kfakeusr0013", add: [fresh.id], del: [GROUP_B] },
    ],
  });
  assert.equal(out.outcome, "applied", stdout);
  assert.deepEqual(out.changed.find((one: Row) => one.what === "ali@example.edu"), { what: "ali@example.edu", before: "Section 2", after: "deneme-yeni" });
});

test("instr-groups csv --mode create drops the groups no line names and puts every instructor the file leaves out in every group; a file naming no member is refused", async () => {
  sections(PROF).allow_enroll = 1;
  const path = file("create.csv", "zeynep@example.edu,deneme-yeni\n");
  const dry = await run(["csv", path, "--mode", "create", "--class", PROF, "--dry-run"]);
  assert.match(dry.out.target, /Create new groups and group assignments \(resets all existing groups and group assignments\)/);
  assert.match(dry.out.effect, /^Review group assignments: groups added: "deneme-yeni"; groups removed: "deneme-grup-a", "Section 2"; zeynep@example.edu: joins "deneme-yeni", leaves "deneme-grup-a"; instructor@example.edu: joins "deneme-yeni", leaves "deneme-grup-a"; ta@example.edu: joins "deneme-yeni", leaves "deneme-grup-a", "Section 2"; students the file leaves out: ali@example.edu, can@example.edu; instructors the file leaves out, put in every group: instructor@example.edu, ta@example.edu; the page sends allow_enroll 0: "Allow students to join groups:" becomes No$/);
  const sent = dry.out.would_send.body.params;
  assert.deepEqual(sent.class_sections.section_list.map((one: Row) => one.name), ["deneme-yeni"]);
  assert.deepEqual(sent.diffs.map((one: Row) => one.id), ["kfakeusr0012", ME, "kfakeusr0011"]);
  const nobody = await run(["csv", file("none.csv", "name,group\nnobody@example.com,x\n"), "--class", PROF]);
  assert.equal(nobody.code, 2, nobody.stdout);
  assert.match(nobody.out.error, /names no member of class kfakegrp0001: nothing to assign \(not in the class: nobody@example.com\)/);
  const missing = await run(["csv", join(scratch, "nope.csv"), "--class", PROF]);
  assert.match(missing.out.error, /^Failed to load file data: cannot read/);
});

// ---------------------------------------------------------------------------------------------
// The teammate-search post

test("instr-groups teammates-close-all reads the requests, closes them in one request and gives the reopen line for the account's own request only", async () => {
  const start = counts();
  const { code, out, stdout } = await run(["teammates-close-all", "--class", PROF]);
  assert.equal(code, 0, stdout);
  assert.deepEqual(delta(start), { [PAGE]: 1, [REQUESTS]: 1, [CLOSE_ALL]: 1 });
  assert.deepEqual(lastParams(CLOSE_ALL), { network_id: PROF });
  assert.deepEqual(out.changed, [
    { what: OTHER_REQUEST, before: "Open", after: "Closed" },
    { what: MY_REQUEST, before: "Open", after: "Closed" },
  ]);
  assert.deepEqual(out.help, [`Run \`pz-axi class-extra teammate-status ${MY_REQUEST} open --class ${PROF}\` to open the account's request ${MY_REQUEST} again`, "1 other request can be opened again only by its author (the page gives instructors no switch)"]);
  const again = counts();
  const none = await run(["teammates-close-all", "--class", PROF]);
  assert.equal(none.out.outcome, "no-op", none.stdout);
  assert.deepEqual(delta(again), { [PAGE]: 1, [REQUESTS]: 1 });
  assert.ok(site.requests[PROF]?.every((one) => one.status === 0));
  assert.equal(site.requests[PROF]?.find((one) => one._id === CLOSED_REQUEST)?.status, 0);
});

test("instr-groups teammates-visibility finds the teammate post in the feed without opening it, sends make_public or make_private and reads the audience back", async () => {
  const start = counts();
  const { code, out, stdout } = await run(["teammates-visibility", "public", "--class", PROF]);
  assert.equal(code, 0, stdout);
  // The post is on the feed's second page (170 posts a page), read twice: before and after.
  assert.deepEqual(delta(start), { [PAGE]: 1, [FEED]: 4, [PUBLIC]: 1 });
  assert.deepEqual(lastParams(PUBLIC), { cid: TEAMMATE_POST });
  assert.deepEqual(world.fake.sent(FEED).slice(-4).map((one) => (one.body as Row).params.offset), [0, 170, 0, 170]);
  assert.equal(out.target, `post @5 "Search for Teammates!" (${TEAMMATE_POST}) of class ${PROF} (DEN 510), Instructors`);
  assert.deepEqual(out.changed, [{ what: "audience", before: "private: This post is currently private and visible only to instructors.", after: "public: This post is currently public to your students." }]);
  const same = await run(["teammates-visibility", "public", "--class", PROF]);
  assert.equal(same.out.outcome, "no-op");
  const back = await run(["teammates-visibility", "private", "--post", "@5", "--class", PROF]);
  assert.deepEqual(lastParams(PRIVATE), { cid: TEAMMATE_POST });
  assert.equal(back.out.changed[0].after, "private: This post is currently private and visible only to instructors.");
});

test("instr-groups teammates-visibility asks for --post when the class has no single note titled Search for Teammates!, and refuses a post it does not have", async () => {
  const two = await run(["teammates-visibility", "public", "--class", EMPTY]);
  assert.equal(two.code, 2, two.stdout);
  assert.match(two.out.error, /2 notes of class kfakegrp0003 are titled "Search for Teammates!" \(@9, @5\): name the teammate post with --post/);
  const chosen = await run(["teammates-visibility", "public", "--post", "5", "--class", EMPTY, "--dry-run"]);
  assert.equal(chosen.code, 0, chosen.stdout);
  assert.match(chosen.out.target, /^post @5 "Search for Teammates!"/);
  const none = await run(["teammates-visibility", "public", "--class", SYNC]);
  assert.match(none.out.error, /has no note titled "Search for Teammates!"/);
  const missing = await run(["teammates-visibility", "public", "--post", "@999", "--class", PROF]);
  assert.equal(missing.out.code, "NOT_FOUND");
});

test("the group writes print their request with --dry-run and send nothing: create, rename, delete, allow-join, members-add, members-remove, csv, teammates-close-all, teammates-visibility", async () => {
  const path = file("dry.csv", "can@example.edu,Section 2\n");
  const cases: Array<[string[], (params: any) => void]> = [
    [["create", "deneme-kuru"], (p) => assert.equal(p.class_sections.section_list.at(-1).name, "deneme-kuru")],
    [["rename", GROUP_A, "deneme-kuru"], (p) => assert.equal(p.class_sections.section_list[0].name, "deneme-kuru")],
    [["delete", GROUP_B], (p) => assert.deepEqual(p.class_sections.section_list, [{ id: GROUP_A, name: "deneme-grup-a" }])],
    [["allow-join", "yes"], (p) => assert.equal(p.class_sections.allow_enroll, 1)],
    [["members-add", GROUP_B, "deneme@example.com", "--as", "student"], (p) => assert.deepEqual(p, { nid: PROF, section: GROUP_B, add_emails: "deneme@example.com" })],
    [["members-remove", GROUP_A, "zeynep@example.edu"], (p) => assert.deepEqual(p, { nid: PROF, section: GROUP_A, remove_ids: ["kfakeusr0012"] })],
    [["csv", path], (p) => assert.deepEqual(p.diffs, [{ id: "kfakeusr0014", add: [GROUP_B], del: [] }])],
    [["teammates-close-all"], (p) => assert.deepEqual(p, { network_id: PROF })],
    [["teammates-visibility", "public"], (p) => assert.deepEqual(p, { cid: TEAMMATE_POST })],
  ];
  for (const [args, check] of cases) {
    const start = counts();
    const { code, out, stdout } = await run([...args, "--class", PROF, "--dry-run"]);
    assert.equal(code, 0, stdout);
    assert.equal(out.dry_run, "nothing was sent", stdout);
    check(out.would_send.body.params);
    for (const id of WRITES) assert.equal(delta(start)[id], undefined, `${args[0]} sent ${id}`);
  }
  assert.equal(sections(PROF).section_list.length, 2);
  assert.ok(site.requests[PROF]?.some((one) => one.status === 1));
});
