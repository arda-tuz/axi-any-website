import assert from "node:assert/strict";
import { rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { after, before, beforeEach, test } from "node:test";
import { openWorld, type TestWorld } from "../../../test/e2e/harness.ts";
import { BARE, ME, STUDENT, TA, TEACH, type InstrResourcesState } from "./fake.ts";

/**
 * End-to-end tests of `pz-axi instr-resources`: the CLI runs as a subprocess against the fake
 * Piazza of fake.ts, and the tests read what an agent reads and what the site got. parity.md names
 * them by title.
 */
let world: TestWorld;
let site: InstrResourcesState;

const ACCOUNT = "page-account";
const PAGE = "course-page";
const UPDATE = "instr-resources.network.update";
const SECTIONS = "instr-resources.network.update_resource_sections";
const CREATE = "instr-resources.content.create";
const EDIT = "instr-resources.content.update";
const CONFIG = "instr-resources.content.set_config";
const DELETE = "instr-resources.content.delete";
const UNANNOUNCE = "instr-resources.content.unannounce";
const ADD = "instr-resources.add_resource";
const REPLACE = "instr-resources.update_resource";
const UPLOAD = "instr-resources.overwrite_syllabus";
const UNLOAD = "instr-resources.delete_syllabus";
const IDS = [ACCOUNT, PAGE, UPDATE, SECTIONS, CREATE, EDIT, CONFIG, DELETE, UNANNOUNCE, ADD, REPLACE, UPLOAD, UNLOAD];

before(async () => {
  world = await openWorld();
  site = world.stateOf<InstrResourcesState>("instr-resources");
  await world.signIn();
});

beforeEach(() => {
  site.reset();
  // `restore` drops the overrides of the test before, and the selections with them.
  world.fake.restore();
  // In a run of every group, other groups' fixtures of the same pages and methods load first: these win.
  for (const id of IDS) world.fake.select(id, 1_000_000);
  // Each test starts with no kept course page address, so that its request counts are its own.
  rmSync(join(world.state, "cache", "account.json"), { force: true });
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
const delta = (start: Record<string, number>): Record<string, number> => Object.fromEntries(Object.entries(counts()).map(([id, n]) => [id, n - (start[id] ?? 0)]).filter(([, n]) => n !== 0));
const run = async (args: string[]) => {
  const result = await world.run(["instr-resources", ...args, "--json"]);
  let out: Record<string, any> = {};
  try {
    out = result.json() as Record<string, any>;
  } catch {
    // An error the CLI prints as text: the test looks at stdout.
  }
  return { code: result.code, out, stdout: result.stdout };
};
/** The params of the last request a fixture got. */
const lastParams = (id: string): Record<string, any> => {
  const body = world.fake.sent(id).at(-1)?.body as Record<string, any> | undefined;
  return (body?.params ?? body ?? {}) as Record<string, any>;
};
const network = (nid: string): Record<string, any> => (site.user.networks as Record<string, any>[]).find((one) => one.id === nid) ?? {};
const sectionsOf = (nid: string): Record<string, any>[] => network(nid).config.resource_sections as Record<string, any>[];
const resourceOf = (id: string): Record<string, any> | undefined => Object.values(site.resources).flat().find((one) => one.id === id) as Record<string, any> | undefined;
const file = (name: string, text: string): string => {
  const path = join(world.work, name);
  writeFileSync(path, text);
  return path;
};

// ---------------------------------------------------------------------------------------------
// instr-resources-page

test("instr-resources page shows the course page as its instructor edits it: syllabus, sections with their settings, every resource with its visibility, and the commands of the edit controls", async () => {
  let start = counts();
  const { code, out, stdout } = await run(["page", "--class", TEACH]);
  assert.equal(code, 0, stdout);
  // The first time in a day the address comes from the account settings page.
  assert.deepEqual(delta(start), { [ACCOUNT]: 1, [PAGE]: 1 });
  assert.match(out.view, /course page of class kfakeires0001 as its instructor edits it/);
  assert.equal(out.class, "DEN 410: Sample Course; Sample University - Spring 2027");
  assert.equal(out.your_role, "professor: the page shows you its edit controls");
  assert.equal(out.syllabus, "sample-syllabus.pdf");
  assert.match(out.course_information, /description: Sample course & its page\.; General Information: 1 block; announcements on the page: 2/);
  assert.equal(out.staff, "2 staff members, 1 with office hours");
  assert.equal(out.page_settings, "Show 50 by default; public course page: announcements off, sections none");
  assert.equal(out.count, "6 of 6 resources");
  assert.equal(out.open, "`pz-axi resources view <id> --class kfakeires0001`");
  assert.deepEqual(out.sections[0], { n: 1, section: "Lecture Notes", key: "lecture notes", date_column: "Lecture Date", order: "the instructor's order", shows: "50 by default", resources: 3 });
  assert.equal(out.sections[1].order, "date added, newest to oldest");
  // The instructors-only resource is on the instructor's page, first in its section (its ordering lacks it).
  assert.deepEqual(out.resources.slice(0, 3).map((row: any) => [row.id, row.visibility, row.date]), [["kfakeiresr005", "Instructors", "none"], ["kfakeiresr002", "All", "none"], ["kfakeiresr001", "All", "Nov 2, 2026"]]);
  assert.equal(out.resources.find((row: any) => row.id === "kfakeiresr004").date, "-");
  assert.match(out.help.join("\n"), /instr-resources link-add <url> --section "<section>" --class kfakeires0001/);
  // A second command reads the kept address: one request.
  start = counts();
  assert.equal((await run(["--class", TEACH])).code, 0);
  assert.deepEqual(delta(start), { [PAGE]: 1 });
});

test("instr-resources page of a class with an empty course page says so and offers Add Section, Add Syllabus and the description", async () => {
  const { code, out } = await run(["page", "--class", BARE]);
  assert.equal(code, 0);
  assert.equal(out.syllabus, "none (the page offers Add Syllabus)");
  assert.equal(out.sections, "0 resource sections: the Resources tab of class kfakeires0002 is empty");
  assert.match(out.course_information, /description: none \(Add a Class Description\)/);
  assert.equal(out.page_settings, "Show 50 by default (no section holds a size yet); public course page: announcements off, sections none");
  assert.match(out.help[0], /instr-resources section-add --class kfakeires0002 --title "<title>"/);
});

test("instr-resources page of a class the account only studies is FORBIDDEN after one page request", async () => {
  const start = counts();
  const { code, stdout } = await run(["page", "--class", STUDENT]);
  assert.notEqual(code, 0);
  assert.match(stdout, /FORBIDDEN/);
  assert.match(stdout, /student of class kfakeires0003/);
  assert.deepEqual(delta(start), { [ACCOUNT]: 1, [PAGE]: 1 });
});

// ---------------------------------------------------------------------------------------------
// instr-course-description

test("instr-resources description sets the class description as the page saves it (trimmed, no carriage returns), prints before and after from the page read again, and --clear removes it", async () => {
  let start = counts();
  const set = await run(["description", "--class", TEACH, "--text", "  deneme\r\nikinci satır  "]);
  assert.equal(set.code, 0, set.stdout);
  assert.deepEqual(delta(start), { [ACCOUNT]: 1, [PAGE]: 2, [UPDATE]: 1 });
  assert.deepEqual(lastParams(UPDATE), { id: TEACH, course_description: "deneme\nikinci satır" });
  assert.equal(set.out.outcome, "applied");
  assert.deepEqual(set.out.changed, [{ what: "description", before: "Sample course & its page.", after: "deneme\nikinci satır" }]);
  start = counts();
  const clear = await run(["description", "--class", TEACH, "--clear"]);
  assert.equal(clear.code, 0);
  assert.deepEqual(lastParams(UPDATE), { id: TEACH, course_description: "" });
  assert.deepEqual(clear.out.changed, [{ what: "description", before: "deneme\nikinci satır", after: "none" }]);
  assert.deepEqual(delta(start), { [PAGE]: 2, [UPDATE]: 1 });
});

test("instr-resources description --clear of a class without one is a no-op that sends nothing, and --dry-run prints the save", async () => {
  const start = counts();
  const { code, out } = await run(["description", "--class", BARE, "--clear"]);
  assert.equal(code, 0);
  assert.equal(out.outcome, "no-op");
  assert.equal(out.result, "the class has no description (no-op)");
  const dry = await run(["description", "--class", BARE, "--text", "deneme", "--dry-run"]);
  assert.equal(dry.out.dry_run, "nothing was sent");
  assert.deepEqual(dry.out.would_send.body.params, { id: BARE, course_description: "deneme" });
  assert.deepEqual(delta(start), { [ACCOUNT]: 1, [PAGE]: 2 });
});

test("instr-resources description refuses --text with --clear and a class the account only studies, sending nothing", async () => {
  const both = await run(["description", "--class", TEACH, "--text", "x", "--clear"]);
  assert.notEqual(both.code, 0);
  assert.match(both.stdout, /VALIDATION_ERROR/);
  const start = counts();
  const student = await run(["description", "--class", STUDENT, "--text", "deneme"]);
  assert.match(student.stdout, /FORBIDDEN/);
  assert.equal(delta(start)[UPDATE], undefined);
});

// ---------------------------------------------------------------------------------------------
// instr-course-general-info

test("instr-resources general-info adds, changes and removes a block, sending the whole list as the page does", async () => {
  const add = await run(["general-info", "new", "--class", TEACH, "--label", "deneme", "--text", "deneme metin"]);
  assert.equal(add.code, 0, add.stdout);
  assert.deepEqual(lastParams(UPDATE).general_information, [{ label: "Lecture Location", text: "Room 101" }, { label: "deneme", text: "deneme metin" }]);
  assert.deepEqual(add.out.changed, [{ what: "block 2", before: "-", after: "deneme: deneme metin" }]);
  const edit = await run(["general-info", "1", "--class", TEACH, "--text", "Room 202"]);
  assert.deepEqual(edit.out.changed, [{ what: "block 1", before: "Lecture Location: Room 101", after: "Lecture Location: Room 202" }]);
  const drop = await run(["general-info", "2", "--class", TEACH, "--remove"]);
  assert.deepEqual(lastParams(UPDATE).general_information, [{ label: "Lecture Location", text: "Room 202" }]);
  assert.deepEqual(drop.out.changed, [{ what: "block 2", before: "deneme: deneme metin", after: "-" }]);
});

test("instr-resources general-info adds the first block of a class without any, and names no block that is not there", async () => {
  const first = await run(["general-info", "new", "--class", BARE, "--label", "Grading"]);
  assert.equal(first.code, 0, first.stdout);
  assert.deepEqual(first.out.changed, [{ what: "block 1", before: "-", after: "Grading: " }, { what: "blocks", before: "none", after: "-" }]);
  const start = counts();
  const missing = await run(["general-info", "5", "--class", TEACH, "--remove"]);
  assert.notEqual(missing.code, 0);
  assert.match(missing.stdout, /NOT_FOUND/);
  assert.match(missing.stdout, /has 1 General Information blocks, so no block 5/);
  assert.equal(delta(start)[UPDATE], undefined);
});

// ---------------------------------------------------------------------------------------------
// instr-staff-office-hours

test("instr-resources office-hours sets the account's own when and where, sending the whole map with every staff member, and clears them again", async () => {
  const set = await run(["office-hours", "--class", TEACH, "--when", "deneme saat", "--where", "deneme yer"]);
  assert.equal(set.code, 0, set.stdout);
  assert.deepEqual(lastParams(UPDATE), { id: TEACH, office_hours: { [ME]: { time: "deneme saat", location: "deneme yer" }, [TA]: { time: "", location: "" } } });
  assert.deepEqual(set.out.changed, [{ what: "When?", before: "Mon 10:00", after: "deneme saat" }, { what: "Where?", before: "Room 5", after: "deneme yer" }]);
  const clear = await run(["office-hours", "--class", TEACH, "--staff", "Sample Assistant", "--when", "Fri 9:00"]);
  assert.deepEqual(clear.out.changed, [{ what: "When?", before: "--", after: "Fri 9:00" }]);
  assert.match(clear.out.target, /office hours of Sample Assistant/);
  // A class whose map lacks a staff member: the page sends one for each of them.
  delete (network(BARE).office_hours as Record<string, unknown>)[ME];
  await run(["office-hours", "--class", BARE, "--when", ""]);
  assert.deepEqual(lastParams(UPDATE).office_hours, { [ME]: { time: "", location: "" }, [TA]: { time: "", location: "" } });
});

test("instr-resources office-hours names nobody who is not on the Staff tab, and an unchanged entry is a no-op", async () => {
  const start = counts();
  const nobody = await run(["office-hours", "--class", TEACH, "--staff", "Somebody Else", "--when", "x"]);
  assert.match(nobody.stdout, /NOT_FOUND/);
  const same = await run(["office-hours", "--class", TEACH, "--when", "Mon 10:00"]);
  assert.equal(same.out.outcome, "no-op");
  assert.equal(delta(start)[UPDATE], undefined);
});

// ---------------------------------------------------------------------------------------------
// instr-announcement-remove

test("instr-resources announcement-remove takes an announcement off the course page through /main/api; the post stays", async () => {
  const start = counts();
  const { code, out, stdout } = await run(["announcement-remove", "@7", "--class", TEACH]);
  assert.equal(code, 0, stdout);
  assert.deepEqual(delta(start), { [ACCOUNT]: 1, [PAGE]: 2, [UNANNOUNCE]: 1 });
  assert.deepEqual(lastParams(UNANNOUNCE), { cid: "kfakeiresp007" });
  assert.equal(world.fake.sent(UNANNOUNCE).at(-1)?.path, "/main/api");
  assert.deepEqual(out.changed, [{ what: "@7", before: "Midterm room (11/09/26 - 10:30 AM)", after: "-" }]);
  assert.match(out.result, /@7 "Midterm room" taken off the course page; the post stays/);
});

test("instr-resources announcement-remove on a course page without announcements, or of a number it does not show, is NOT_FOUND and sends nothing", async () => {
  const start = counts();
  const none = await run(["announcement-remove", "@3", "--class", BARE]);
  assert.match(none.stdout, /NOT_FOUND/);
  assert.match(none.stdout, /It shows no announcements/);
  const other = await run(["announcement-remove", "99", "--class", TEACH]);
  assert.match(other.stdout, /Its announcements: @7, @5/);
  assert.equal(delta(start)[UNANNOUNCE], undefined);
});

// ---------------------------------------------------------------------------------------------
// instr-course-page-settings

test("instr-resources page-settings sets the page size and what the public course page shows, each read back from the class", async () => {
  const size = await run(["page-settings", "--class", TEACH, "--page-size", "10"]);
  assert.equal(size.code, 0, size.stdout);
  // The whole visibility_settings goes with the size: without it the site keeps nothing (seen live).
  assert.deepEqual(lastParams(UPDATE), { id: TEACH, resource_page_size: 10, visibility_settings: { announcements: false, resource_sections: {} } });
  assert.deepEqual(size.out.changed, [{ what: "page size", before: "Show 50 by default", after: "Show 10 by default" }]);
  assert.deepEqual(sectionsOf(TEACH).map((one) => [one.page_size, one.disabled_pagination, one.visibility]), [[10, false, null], [10, false, null], [10, false, null]]);
  const all = await run(["page-settings", "--class", TEACH, "--page-size", "all"]);
  assert.deepEqual(lastParams(UPDATE).resource_page_size, 1000);
  assert.equal(all.out.changed[0].after, "Show all by default");
  assert.equal(sectionsOf(TEACH)[2]?.disabled_pagination, true);
  const pub = await run(["page-settings", "--class", TEACH, "--public-announcements", "on", "--public-section", "Links=on"]);
  // The size the sections hold goes along: without one the site would set them to 0.
  assert.deepEqual(lastParams(UPDATE), { id: TEACH, resource_page_size: 1000, visibility_settings: { announcements: true, resource_sections: { kfakeiressec1: true } } });
  assert.equal(sectionsOf(TEACH)[0]?.page_size, 1000);
  assert.deepEqual(pub.out.changed, [{ what: "public: announcements", before: "off", after: "on" }, { what: "public: Links", before: "off", after: "on" }]);
  const back = await run(["page-settings", "--class", TEACH, "--public-announcements", "off", "--public-section", "Links=off"]);
  assert.deepEqual(lastParams(UPDATE).visibility_settings, { announcements: false, resource_sections: { kfakeiressec1: false } });
  assert.equal(back.out.outcome, "applied");
  assert.equal(sectionsOf(TEACH)[2]?.visibility, false);
  // Sections that keep 0 (the site's value after a save without a size): no size goes, the 0 stays, and the page says what Manage Class shows.
  for (const one of sectionsOf(TEACH)) Object.assign(one, { page_size: 0, disabled_pagination: false });
  const zero = await run(["page-settings", "--class", TEACH, "--public-announcements", "on"]);
  assert.equal(zero.code, 0, zero.stdout);
  assert.deepEqual(lastParams(UPDATE), { id: TEACH, visibility_settings: { announcements: true, resource_sections: { kfakeiressec1: false } } });
  assert.equal(sectionsOf(TEACH)[0]?.page_size, 0);
  const page = await run(["page", "--class", TEACH]);
  assert.equal(page.out.page_settings, "Show 50 by default (the site keeps 0, which Manage Class's menu shows as Show 10); public course page: announcements on, sections none");
  assert.equal(page.out.sections[0].shows, "50 by default");
});

test("instr-resources page-settings refuses a page size for a class without sections (nothing to keep it in); with nothing to change it is a usage error, and an unknown section is NOT_FOUND", async () => {
  let start = counts();
  const bare = await run(["page-settings", "--class", BARE, "--page-size", "10"]);
  assert.equal(bare.code, 1, bare.stdout);
  assert.match(bare.stdout, /NOT_FOUND/);
  assert.match(bare.stdout, /class kfakeires0002 has no resource section: the site keeps the page size in each section/);
  assert.equal(delta(start)[UPDATE], undefined);
  // Without sections the public announcements still change.
  const pub = await run(["page-settings", "--class", BARE, "--public-announcements", "on"]);
  assert.equal(pub.code, 0, pub.stdout);
  assert.deepEqual(lastParams(UPDATE), { id: BARE, visibility_settings: { announcements: true, resource_sections: {} } });
  // A new section holds no size: the save sends 50, what Manage Class's menu shows and sends then (without one the site would store 0).
  assert.equal((await run(["section-add", "--class", BARE, "--title", "deneme"])).code, 0);
  assert.equal(sectionsOf(BARE)[0]?.page_size, undefined);
  const fresh = await run(["page-settings", "--class", BARE, "--public-announcements", "off"]);
  assert.equal(fresh.code, 0, fresh.stdout);
  assert.equal(lastParams(UPDATE).resource_page_size, 50);
  assert.equal(sectionsOf(BARE)[0]?.page_size, 50);
  start = counts();
  const nothing = await run(["page-settings", "--class", TEACH]);
  assert.match(nothing.stdout, /VALIDATION_ERROR/);
  const unknown = await run(["page-settings", "--class", TEACH, "--public-section", "Nope=on"]);
  assert.match(unknown.stdout, /NOT_FOUND/);
  assert.equal(delta(start)[UPDATE], undefined);
});

// ---------------------------------------------------------------------------------------------
// instr-resource-sections

test("instr-resources section-add, section-edit, section-move and section-delete send the whole section list as the page holds it, and print the sections the site saved", async () => {
  const add = await run(["section-add", "--class", TEACH, "--title", "deneme bolum"]);
  assert.equal(add.code, 0, add.stdout);
  const sent = lastParams(SECTIONS).info as Record<string, any>[];
  assert.equal(sent.length, 4);
  // The held list: the page's ordering of Lecture Notes (r005, missing from the saved one, first).
  assert.deepEqual(sent[0]?.ordering, ["kfakeiresr005", "kfakeiresr002", "kfakeiresr001"]);
  assert.deepEqual({ ...sent[3], name: "<time>" }, { has_date: true, date_title: "Date", needs_id: true, name: "<time>", title: "deneme bolum", ordering: [] });
  const made = sectionsOf(TEACH)[3]?.name;
  assert.match(String(made), /^kfakeiressec/);
  assert.deepEqual(add.out.changed, [{ what: `section ${made}`, before: "-", after: "place 4: deneme bolum; date column 'Date'; the instructor's order; 0 resources" }]);
  const edit = await run(["section-edit", "deneme bolum", "--class", TEACH, "--title", "deneme bolum 2", "--date", "off"]);
  assert.equal(edit.code, 0, edit.stdout);
  assert.deepEqual(edit.out.changed, [{ what: `section ${made}`, before: "place 4: deneme bolum; date column 'Date'; the instructor's order; 0 resources", after: "place 4: deneme bolum 2; date column none; the instructor's order; 0 resources" }]);
  const moved = await run(["section-move", "deneme bolum 2", "--class", TEACH, "--to", "1"]);
  assert.equal(moved.code, 0, moved.stdout);
  assert.deepEqual(sectionsOf(TEACH).map((one) => one.title), ["deneme bolum 2", "Lecture Notes", "Homework", "Links"]);
  assert.equal(moved.out.changed[0].after, "place 1: deneme bolum 2; date column none; the instructor's order; 0 resources");
  assert.equal(moved.out.changed.length, 4);
  const gone = await run(["section-delete", "deneme bolum 2", "--class", TEACH]);
  assert.equal(gone.code, 0, gone.stdout);
  assert.deepEqual(sectionsOf(TEACH).map((one) => one.title), ["Lecture Notes", "Homework", "Links"]);
  assert.equal(gone.out.result, 'section "deneme bolum 2" deleted');
});

test("instr-resources section-add makes the first section of an empty course page", async () => {
  const start = counts();
  const { code, out, stdout } = await run(["section-add", "--class", BARE, "--title", "deneme", "--no-date"]);
  assert.equal(code, 0, stdout);
  assert.deepEqual(delta(start), { [ACCOUNT]: 1, [PAGE]: 1, [SECTIONS]: 1 });
  assert.equal((lastParams(SECTIONS).info as unknown[]).length, 1);
  assert.match(out.changed[0].what, /^section kfakeiressec\d+$/);
  assert.match(out.changed[0].after, /^place 1: deneme; date column none/);
  assert.equal(out.changed.length, 1);
});

test("instr-resources section writes refuse an unknown section and a date column without a title, sending nothing", async () => {
  const start = counts();
  const unknown = await run(["section-edit", "Nope", "--class", TEACH, "--title", "x"]);
  assert.match(unknown.stdout, /NOT_FOUND/);
  assert.match(unknown.stdout, /Its sections: 'Lecture Notes', 'Homework', 'Links'/);
  const noTitle = await run(["section-add", "--class", TEACH, "--title", "x", "--date-title", " "]);
  assert.match(noTitle.stdout, /Date Title missing/);
  assert.equal(delta(start)[SECTIONS], undefined);
  // A section that still holds resources goes as well: the dry run says beforehand, the result afterwards, which ones it leaves behind.
  const planned = await run(["section-delete", "Homework", "--class", TEACH, "--dry-run"]);
  assert.match(planned.stdout, /its 2 resources are then on no section the page shows: /);
  assert.equal(delta(start)[SECTIONS], undefined);
});

// ---------------------------------------------------------------------------------------------
// instr-resource-link

test("instr-resources link-add creates the link and puts it first in its section's ordering, printing the section as the site saved it", async () => {
  const start = counts();
  const { code, out, stdout } = await run(["link-add", "https://example.com/deneme", "--section", "Links", "--class", TEACH, "--title", "deneme link", "--visibility", "instructors"]);
  assert.equal(code, 0, stdout);
  assert.deepEqual(delta(start), { [ACCOUNT]: 1, [PAGE]: 1, [CREATE]: 1, [SECTIONS]: 1 });
  assert.deepEqual(world.fake.sent(CREATE).at(-1)?.body, { method: "content.create", params: { type: "resource", nid: TEACH, subject: "deneme link", content: "https://example.com/deneme", config: { section: "kfakeiressec1", date: "", resource_type: "link", visibility: "instructors" } } });
  const id = out.id as string;
  assert.deepEqual((lastParams(SECTIONS).info as Record<string, any>[])[2]?.ordering, [id, "kfakeiresr004"]);
  assert.deepEqual(out.changed, [
    { what: `deneme link (${id})`, before: "-", after: "place 1: link, Instructors" },
    { what: "Course site (kfakeiresr004)", before: "place 1: link, All", after: "place 2: link, All" },
  ]);
  // Without --title the title is the address, as on the page.
  await run(["link-add", "https://example.com/deneme-2", "--section", "Links", "--class", TEACH]);
  assert.equal(lastParams(CREATE).subject, "https://example.com/deneme-2");
});

test("instr-resources link-add refuses what is not a web address and a section the course page does not have, sending nothing", async () => {
  const start = counts();
  const bad = await run(["link-add", "example", "--section", "Links", "--class", TEACH]);
  assert.match(bad.stdout, /not a web address/);
  const none = await run(["link-add", "https://example.com/x", "--section", "Links", "--class", BARE]);
  assert.match(none.stdout, /NOT_FOUND/);
  assert.match(none.stdout, /has no sections/);
  assert.equal(delta(start)[CREATE], undefined);
});

// ---------------------------------------------------------------------------------------------
// instr-resource-file

test("instr-resources file-add uploads each file, saves the section's ordering once with the new ids first, and prints the titles as the site keeps them", async () => {
  const a = file("deneme a.txt", "deneme a\n");
  const b = file("deneme-b.txt", "deneme b\n");
  const start = counts();
  const { code, out, stdout } = await run(["file-add", a, b, "--section", "Lecture Notes", "--class", TEACH, "--title", "deneme dosya"]);
  assert.equal(code, 0, stdout);
  assert.deepEqual(delta(start), { [ACCOUNT]: 1, [PAGE]: 1, [ADD]: 2, [SECTIONS]: 1 });
  const sent = world.fake.sent(ADD).at(-1)?.body as Record<string, any>;
  assert.equal(sent.name, "deneme dosya");
  assert.equal(sent.section, "lecture notes");
  assert.equal(sent.visibility, "all");
  assert.equal(sent.file.filename, "deneme-b.txt");
  assert.match(out.result, /2 files added: "deneme_dosya" \(kfakeiresr\d+\), "deneme_dosya" \(kfakeiresr\d+\)/);
  const ordering = (lastParams(SECTIONS).info as Record<string, any>[])[0]?.ordering as string[];
  assert.equal(ordering.length, 5);
  assert.deepEqual(ordering.slice(2), ["kfakeiresr005", "kfakeiresr002", "kfakeiresr001"]);
});

test("instr-resources file-add of a file that is not there is an IO_ERROR, and a section the page does not have is NOT_FOUND, sending nothing", async () => {
  const start = counts();
  const missing = await run(["file-add", join(world.work, "yok.txt"), "--section", "Lecture Notes", "--class", TEACH]);
  assert.match(missing.stdout, /IO_ERROR/);
  const none = await run(["file-add", file("x.txt", "x"), "--section", "Nope", "--class", TEACH]);
  assert.match(none.stdout, /NOT_FOUND/);
  assert.equal(delta(start)[ADD], undefined);
});

// ---------------------------------------------------------------------------------------------
// The resource actions on an empty Resources tab (instr-resource-file, -visibility, -edit, -update, -date, -sort, -post-note, -delete)

test("instr-resources resource actions on a course page without sections or resources say the tab is empty and send nothing but the page", async () => {
  const start = counts();
  const bare = ["--class", BARE];
  const actions = [
    ["rename", "kfakeiresr001", "--title", "deneme"],
    ["update", "kfakeiresr001", "--url", "https://example.com/deneme"],
    ["date", "kfakeiresr001", "--on", "2026-12-21"],
    ["visibility", "kfakeiresr001", "all"],
    ["move", "kfakeiresr001", "--to", "1"],
    ["post-note", "kfakeiresr001", "--folders", "other"],
    ["delete", "kfakeiresr001"],
  ];
  for (const action of actions) {
    const { code, stdout } = await run([...action, ...bare]);
    assert.equal(code, 1, `${action[0]}: ${stdout}`);
    assert.match(stdout, /NOT_FOUND/, action[0]);
    assert.match(stdout, /the Resources tab of class kfakeires0002 has no resources, so none 'kfakeiresr001'/, action[0]);
    assert.match(stdout, /has no sections either: `pz-axi instr-resources section-add --class kfakeires0002 --title <title>` adds one/, action[0]);
  }
  for (const action of [["file-add", file("deneme.txt", "deneme"), "--section", "Lecture Notes"], ["sort", "Lecture Notes", "--manual"]]) {
    const { code, stdout } = await run([...action, ...bare]);
    assert.equal(code, 1, `${action[0]}: ${stdout}`);
    assert.match(stdout, /the Resources tab of class kfakeires0002 has no section 'Lecture Notes'/, action[0]);
  }
  // The first command looked the address up; every one read the page and nothing else.
  assert.deepEqual(delta(start), { [ACCOUNT]: 1, [PAGE]: 9 });
});

// ---------------------------------------------------------------------------------------------
// instr-resource-visibility

test("instr-resources visibility makes a resource instructors-only and back, read back from the page", async () => {
  const start = counts();
  const hide = await run(["visibility", "kfakeiresr002", "instructors", "--class", TEACH]);
  assert.equal(hide.code, 0, hide.stdout);
  assert.deepEqual(delta(start), { [ACCOUNT]: 1, [PAGE]: 2, [CONFIG]: 1 });
  assert.deepEqual(lastParams(CONFIG), { cid: "kfakeiresr002", key: "visibility", val: "instructors" });
  assert.deepEqual(hide.out.changed, [{ what: "visibility", before: "All", after: "Instructors" }]);
  const show = await run(["visibility", "Week 2.pdf", "all", "--class", TEACH]);
  assert.deepEqual(show.out.changed, [{ what: "visibility", before: "Instructors", after: "All" }]);
});

test("instr-resources visibility that is already so is a no-op, and an unknown resource is NOT_FOUND", async () => {
  const start = counts();
  const same = await run(["visibility", "kfakeiresr005", "instructors", "--class", TEACH]);
  assert.equal(same.out.outcome, "no-op");
  const unknown = await run(["visibility", "kfakeiresr999", "all", "--class", TEACH]);
  assert.match(unknown.stdout, /NOT_FOUND/);
  assert.equal(delta(start)[CONFIG], undefined);
});

// ---------------------------------------------------------------------------------------------
// instr-resource-edit, instr-resource-update, instr-resource-date

test("instr-resources rename sends the resource as the page holds it with the new title (a link's address decoded) and prints the title the site answered", async () => {
  const start = counts();
  const { code, out, stdout } = await run(["rename", "kfakeiresr004", "--class", TEACH, "--title", "deneme link 2"]);
  assert.equal(code, 0, stdout);
  assert.deepEqual(delta(start), { [ACCOUNT]: 1, [PAGE]: 1, [EDIT]: 1 });
  assert.deepEqual(lastParams(EDIT), { subject: "deneme link 2", created: "2026-11-04T10:00:00Z", id: "kfakeiresr004", config: { resource_type: "link", section: "kfakeiressec1", visibility: "all", date: "" }, updated: "2026-11-04T10:00:00Z", content: "https://example.edu/course?a=1&b=2", cid: "kfakeiresr004" });
  assert.equal(out.changed[0].what, "title");
  assert.equal(out.changed[0].after, "deneme link 2");
  assert.equal(resourceOf("kfakeiresr004")?.subject, "deneme link 2");
});

test("instr-resources rename refuses an empty title and a title two resources share, and the same title is a no-op", async () => {
  const start = counts();
  const empty = await run(["rename", "kfakeiresr004", "--class", TEACH, "--title", " "]);
  assert.match(empty.stdout, /Resource name missing/);
  const second = (site.resources[TEACH] as Record<string, any>[])[1] as Record<string, any>;
  second.subject = "Week 1.pdf";
  const twice = await run(["rename", "Week 1.pdf", "--class", TEACH, "--title", "x"]);
  assert.match(twice.stdout, /2 resources are called 'Week 1.pdf': name one by its id/);
  const same = await run(["rename", "kfakeiresr003", "--class", TEACH, "--title", "Homework 1.pdf"]);
  assert.equal(same.out.outcome, "no-op");
  assert.equal(delta(start)[EDIT], undefined);
});

test("instr-resources update replaces a link's address (read back from the page) and a file's content (its title becomes the file's name)", async () => {
  const link = await run(["update", "kfakeiresr004", "--class", TEACH, "--url", "https://example.com/deneme-b2"]);
  assert.equal(link.code, 0, link.stdout);
  assert.equal(lastParams(EDIT).content, "https://example.com/deneme-b2");
  assert.deepEqual(link.out.changed.slice(0, 1), [{ what: "address", before: "https://example.edu/course?a=1&b=2", after: "https://example.com/deneme-b2" }]);
  const start = counts();
  const path = file("deneme-hoca-b2.txt", "deneme b2\n");
  const replaced = await run(["update", "kfakeiresr002", "--class", TEACH, "--file", path]);
  assert.equal(replaced.code, 0, replaced.stdout);
  assert.deepEqual(delta(start), { [PAGE]: 1, [REPLACE]: 1 });
  const sent = world.fake.sent(REPLACE).at(-1)?.body as Record<string, any>;
  assert.deepEqual({ nid: sent.nid, cid: sent.cid, name: sent.name, file: sent.file.filename }, { nid: TEACH, cid: "kfakeiresr002", name: "deneme-hoca-b2.txt", file: "deneme-hoca-b2.txt" });
  assert.deepEqual(replaced.out.changed[0], { what: "title", before: "Week 2.pdf", after: "deneme-hoca-b2.txt" });
});

test("instr-resources update refuses a file for a link and an address for a file", async () => {
  const start = counts();
  const wrong = await run(["update", "kfakeiresr002", "--class", TEACH, "--url", "https://example.com/x"]);
  assert.match(wrong.stdout, /is a file: replace it with --file/);
  const other = await run(["update", "kfakeiresr004", "--class", TEACH, "--file", file("y.txt", "y")]);
  assert.match(other.stdout, /is a link: replace its address with --url/);
  assert.equal(delta(start)[EDIT], undefined);
  assert.equal(delta(start)[REPLACE], undefined);
});

test("instr-resources date dates a resource as the date picker writes it and clears it again", async () => {
  const set = await run(["date", "kfakeiresr002", "--class", TEACH, "--on", "2026-12-15"]);
  assert.equal(set.code, 0, set.stdout);
  assert.deepEqual(lastParams(EDIT).config, { resource_type: "file", section: "lecture notes", visibility: "all", date: "Dec 15, 2026" });
  assert.deepEqual(set.out.changed.find((one: any) => one.what === "date"), { what: "date", before: "none", after: "Dec 15, 2026" });
  const clear = await run(["date", "kfakeiresr002", "--class", TEACH, "--clear"]);
  assert.deepEqual(clear.out.changed.find((one: any) => one.what === "date"), { what: "date", before: "Dec 15, 2026", after: "none" });
});

test("instr-resources date refuses a resource of a section without a date column and what is not a date", async () => {
  const start = counts();
  const column = await run(["date", "kfakeiresr004", "--class", TEACH, "--on", "2026-12-15"]);
  assert.match(column.stdout, /has no date column/);
  const bad = await run(["date", "kfakeiresr002", "--class", TEACH, "--on", "2026-02-30"]);
  assert.match(bad.stdout, /not a date/);
  assert.equal(delta(start)[EDIT], undefined);
});

// ---------------------------------------------------------------------------------------------
// instr-resource-sort

test("instr-resources sort sorts a section on a field and order the way the page merges order_settings, back to manual, and move sets the instructor's order", async () => {
  const byName = await run(["sort", "Lecture Notes", "--class", TEACH, "--by", "file-name"]);
  assert.equal(byName.code, 0, byName.stdout);
  assert.deepEqual((lastParams(SECTIONS).info as Record<string, any>[])[0]?.order_settings, { sort_auto: true, sort_criteria: "alphabetical" });
  assert.deepEqual(byName.out.changed, [
    { what: "order", before: "the instructor's order", after: "file name, 0-9,aA-zZ" },
    { what: "resources", before: "Answer key.pdf | Week 2.pdf | Week 1.pdf", after: "Answer key.pdf | Week 1.pdf | Week 2.pdf" },
  ]);
  const oldest = await run(["sort", "Homework", "--class", TEACH, "--order", "oldest-first"]);
  assert.deepEqual((lastParams(SECTIONS).info as Record<string, any>[])[1]?.order_settings, { sort_auto: true, sort_criteria: "date_added", sort_reverse: true });
  assert.equal(oldest.out.changed[0].after, "date added, oldest to newest");
  const manual = await run(["sort", "Lecture Notes", "--class", TEACH, "--manual"]);
  assert.deepEqual((lastParams(SECTIONS).info as Record<string, any>[])[0]?.order_settings, { sort_auto: false, sort_criteria: "alphabetical" });
  assert.equal(manual.out.changed[0].after, "the instructor's order");
  const moved = await run(["move", "kfakeiresr001", "--class", TEACH, "--to", "1"]);
  assert.equal(moved.code, 0, moved.stdout);
  assert.deepEqual((lastParams(SECTIONS).info as Record<string, any>[])[0]?.ordering, ["kfakeiresr001", "kfakeiresr005", "kfakeiresr002"]);
  assert.deepEqual(moved.out.changed, [{ what: "own order", before: "Answer key.pdf | Week 2.pdf | Week 1.pdf", after: "Week 1.pdf | Answer key.pdf | Week 2.pdf" }]);
});

test("instr-resources sort refuses the date column of a section without one, and sorting as it is sorted is a no-op", async () => {
  const start = counts();
  const none = await run(["sort", "Links", "--class", TEACH, "--by", "date-field"]);
  assert.match(none.stdout, /has no date column to sort on/);
  const same = await run(["sort", "Homework", "--class", TEACH, "--by", "date-added"]);
  assert.equal(same.out.outcome, "no-op");
  assert.equal(delta(start)[SECTIONS], undefined);
});

// ---------------------------------------------------------------------------------------------
// instr-resource-post-note

test("instr-resources post-note fills in the note as New Post does (an announcement with prof_override), --dry-run sends nothing, and --not-announcement posts a plain note", async () => {
  const start = counts();
  const dry = await run(["post-note", "kfakeiresr001", "--class", TEACH, "--folders", "other", "--dry-run"]);
  assert.equal(dry.code, 0, dry.stdout);
  assert.equal(dry.out.dry_run, "nothing was sent");
  const params = dry.out.would_send.body.params;
  assert.equal(params.subject, "Week 1.pdf has been added to class resources page under Lecture Notes");
  assert.equal(
    params.content,
    'The teaching staff has posted a new Lecture Notes resource. <br/><br/>Title: Week 1.pdf<br/><a href="https://piazza.com/class_profile/get_resource/kfakeires0001/kfakeiresr001" target="_blank" rel="noreferrer">https://piazza.com/class_profile/get_resource/kfakeires0001/kfakeiresr001</a><br /><br/>Lecture date: Nov 2, 2026<br/><br/>You can view it on the course page: <a href="/example.edu/spring2027/den410/resources" target="_blank" rel="noreferrer">/example.edu/spring2027/den410/resources</a><br /><br/>',
  );
  assert.deepEqual({ ...params, subject: "", content: "", client_time: "" }, { nid: TEACH, type: "note", subject: "", content: "", anonymous: "no", client_time: "", status: "active", config: { is_announcement: 1 }, folders: ["other"], prof_override: true });
  assert.match(params.client_time, /^\d{1,2}\/\d{1,2}\/\d{4}, \d{1,2}:\d{2}:\d{2} [AP]M$/);
  assert.equal(dry.out.note, "an announcement reaches every member of the class");
  assert.equal(delta(start)[CREATE], undefined);
  // A homework resource: "Due date"; a plain note has no announcement config and no prof_override.
  // Its long title makes the filled-in summary longer than New Post allows: refused, then given with --summary.
  (resourceOf("kfakeiresr003") as Record<string, any>).subject = `deneme ${"uzun ".repeat(9)}baslik`;
  const long = await run(["post-note", "kfakeiresr003", "--class", TEACH, "--folders", "hw1", "--not-announcement"]);
  assert.equal(long.code, 2, long.stdout);
  assert.match(long.stdout, /VALIDATION_ERROR/);
  assert.match(long.stdout, /Please enter a summary with no more than 100 characters\. \(the one Post a note fills in has 112: give a shorter one with --summary <text>\)/);
  assert.equal(delta(start)[CREATE], undefined);
  const plain = await run(["post-note", "kfakeiresr003", "--class", TEACH, "--folders", "hw1", "--not-announcement", "--summary", " deneme kisa ozet "]);
  assert.equal(plain.code, 0, plain.stdout);
  const sent = lastParams(CREATE);
  assert.deepEqual(sent.config, {});
  assert.equal(sent.prof_override, undefined);
  assert.match(sent.content, /Due date: Nov 20, 2026<br\/>/);
  assert.equal(sent.subject, "deneme kisa ozet");
  assert.equal(plain.out.result, "note @30 posted");
  assert.equal(plain.out.changed[0].after, `@30 "deneme kisa ozet" (${site.posts[0]?.id}) in hw1`);
  assert.equal(site.announcements[TEACH]?.length, 2);
  // Posted as the page sets it, it is on the course page's announcements.
  const announced = await run(["post-note", "kfakeiresr004", "--class", TEACH, "--folders", "other"]);
  assert.match(announced.out.result, /posted as an announcement/);
  assert.match(lastParams(CREATE).content, /<a href="https:\/\/example.edu\/course\?a=1&amp;b=2" target="_blank" rel="noreferrer">/);
  assert.equal(site.announcements[TEACH]?.length, 3);
});

test("instr-resources post-note needs a folder of the class", async () => {
  const start = counts();
  const none = await run(["post-note", "kfakeiresr001", "--class", TEACH]);
  assert.match(none.stdout, /at least one folder/);
  const unknown = await run(["post-note", "kfakeiresr001", "--class", TEACH, "--folders", "nope"]);
  assert.match(unknown.stdout, /NOT_FOUND/);
  assert.match(unknown.stdout, /Its folders: hw1, hw2, other/);
  assert.equal(delta(start)[CREATE], undefined);
});

// ---------------------------------------------------------------------------------------------
// instr-resource-delete

test("instr-resources delete deletes the resource and saves its section's ordering without it", async () => {
  const start = counts();
  const { code, out, stdout } = await run(["delete", "kfakeiresr002", "--class", TEACH]);
  assert.equal(code, 0, stdout);
  assert.deepEqual(delta(start), { [ACCOUNT]: 1, [PAGE]: 1, [DELETE]: 1, [SECTIONS]: 1 });
  assert.deepEqual(lastParams(DELETE), { cid: "kfakeiresr002" });
  assert.deepEqual((lastParams(SECTIONS).info as Record<string, any>[])[0]?.ordering, ["kfakeiresr005", "kfakeiresr001"]);
  assert.deepEqual(out.changed, [
    { what: "Week 1.pdf (kfakeiresr001)", before: "place 3: file, All, Nov 2, 2026", after: "place 2: file, All, Nov 2, 2026" },
    { what: "Week 2.pdf (kfakeiresr002)", before: "place 2: file, All", after: "-" },
  ]);
  assert.equal(resourceOf("kfakeiresr002"), undefined);
});

test("instr-resources delete of a resource the page does not show is NOT_FOUND and sends nothing; --dry-run prints both requests", async () => {
  const start = counts();
  const unknown = await run(["delete", "kfakeiresr999", "--class", TEACH]);
  assert.match(unknown.stdout, /NOT_FOUND/);
  const dry = await run(["delete", "kfakeiresr003", "--class", TEACH, "--dry-run"]);
  assert.equal(dry.out.would_send.length, 2);
  assert.deepEqual(dry.out.would_send[0].body.params, { cid: "kfakeiresr003" });
  assert.equal(delta(start)[DELETE], undefined);
  assert.equal(delta(start)[SECTIONS], undefined);
});

// ---------------------------------------------------------------------------------------------
// instr-syllabus

test("instr-resources syllabus-upload replaces the syllabus (the site's {error: false} answer is its success) and syllabus-delete removes it, each read back from the page", async () => {
  const start = counts();
  const up = await run(["syllabus-upload", file("deneme-syllabus.txt", "deneme syllabus\n"), "--class", TEACH]);
  assert.equal(up.code, 0, up.stdout);
  assert.deepEqual(delta(start), { [ACCOUNT]: 1, [PAGE]: 2, [UPLOAD]: 1 });
  const sent = world.fake.sent(UPLOAD).at(-1)?.body as Record<string, any>;
  assert.deepEqual({ name: sent.name, nid: sent.nid, file: sent.file.filename }, { name: "deneme-syllabus.txt", nid: TEACH, file: "deneme-syllabus.txt" });
  assert.deepEqual(up.out.changed, [{ what: "syllabus", before: "sample-syllabus.pdf", after: "deneme-syllabus.txt" }]);
  const down = await run(["syllabus-delete", "--class", TEACH]);
  assert.equal(down.code, 0, down.stdout);
  assert.deepEqual(down.out.changed, [{ what: "syllabus", before: "deneme-syllabus.txt", after: "none" }]);
  assert.equal(network(TEACH).syllabus, "");
});

test("instr-resources syllabus-delete of a class without a syllabus is a no-op, and a syllabus file that is not there is an IO_ERROR", async () => {
  const start = counts();
  const none = await run(["syllabus-delete", "--class", BARE]);
  assert.equal(none.out.outcome, "no-op");
  const missing = await run(["syllabus-upload", join(world.work, "yok.pdf"), "--class", BARE]);
  assert.match(missing.stdout, /IO_ERROR/);
  assert.equal(delta(start)[UNLOAD], undefined);
  assert.equal(delta(start)[UPLOAD], undefined);
});

// ---------------------------------------------------------------------------------------------- What the blind review found

test("instr-resources: two sections of one title are never taken by the first: the command lists both keys, and a key names one", async () => {
  const net = (site.user.networks as Record<string, any>[]).find((one) => one.id === TEACH)!;
  net.config.resource_sections[1].title = "Lecture Notes";
  const start = world.fake.sent("instr-resources.content.create").length;
  const add = ["link-add", "https://example.edu/x", "--title", "deneme", "--class", TEACH, "--section"];
  const both = await run([...add, "Lecture Notes"]);
  assert.equal(both.code, 2, both.stdout);
  assert.match(both.stdout, /has 2 sections called 'Lecture Notes'/);
  assert.match(both.stdout, /key:lecture notes is number 1.*key:homework is number 2/s);
  assert.equal(world.fake.sent("instr-resources.content.create").length, start);
  const one = await run([...add, "key:homework"]);
  assert.equal(one.out.outcome, "applied", one.stdout);
  assert.equal(lastParams("instr-resources.content.create").config.section, "homework");
  const page = await run(["page", "--class", TEACH]);
  assert.ok(page.out.resources.some((row: Record<string, any>) => row.section === "key:homework"), page.stdout);
});

test("instr-resources file-add: a title with signs the site drops is refused with what would be left, and a file's own name is read back as the site keeps it", async () => {
  const start = world.fake.sent("instr-resources.add_resource").length;
  const refused = await run(["file-add", file("deneme.txt", "x"), "--section", "key:homework", "--class", TEACH, "--title", "deneme a<b c>d"]);
  assert.equal(refused.code, 2, refused.stdout);
  assert.equal(refused.out.error, 'the site drops the signs < > from a new file\'s title: "deneme a<b c>d" would become "deneme_ab_cd"');
  assert.match(refused.out.help[0], /instr-resources rename <id>/);
  assert.equal(world.fake.sent("instr-resources.add_resource").length, start);
  const own = await run(["file-add", file("deneme b(1) & c.txt", "x"), "--section", "key:homework", "--class", TEACH]);
  assert.equal(own.out.outcome, "applied", own.stdout);
  assert.match(own.out.result, /"deneme_b1__c\.txt"/);
});

test("instr-resources description: text with `<` and `&` reaches the readers whole", async () => {
  const described = await run(["description", "--text", "a<b & c>d, List<String>", "--class", TEACH]);
  assert.equal(described.out.outcome, "applied", described.stdout);
  assert.ok(described.stdout.includes("a<b & c>d, List<String>"), described.stdout);
});

// Last: it takes a section with resources away from the class all tests share.
test("instr-resources section-delete deletes a section that still holds resources at once, and names what it leaves behind", async () => {
  const { code, out, stdout } = await run(["section-delete", "Homework", "--class", TEACH]);
  assert.equal(code, 0, stdout);
  assert.ok(!sectionsOf(TEACH).some((one) => one.title === "Homework"));
  assert.match(out.help[0], /^On no section the page shows now: \S+: .+; \S+: .+instr-resources delete <id>/);
});
