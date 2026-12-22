import assert from "node:assert/strict";
import { existsSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { after, before, beforeEach, test } from "node:test";
import { openWorld, type TestWorld } from "../../../test/e2e/harness.ts";
import { BROKEN, EMPTY, STUDY, TEACH, type ResourcesState } from "./fake.ts";

/**
 * End-to-end tests of `pz-axi resources`: the CLI runs as a subprocess against the fake Piazza of
 * fake.ts, and the tests read what an agent reads. parity.md names them by title.
 */
let world: TestWorld;
let site: ResourcesState;

const ACCOUNT = "page-account";
const PAGE = "course-page";
const FILE = "resources.file";
const HEAD = "resources.file-head";
const SYLLABUS = "resources.syllabus";
const STORE = "resources.syllabus-file";
const IDS = [ACCOUNT, PAGE, FILE, HEAD, SYLLABUS, STORE];

before(async () => {
  world = await openWorld();
  site = world.stateOf<ResourcesState>("resources");
  await world.signIn();
});

beforeEach(() => {
  site.reset();
  // `restore` drops the overrides of the test before, and the selections with them.
  world.fake.restore();
  // In a run of every group, other groups' fixtures of the same pages (the account settings page) load first: these win.
  // The syllabus fixture answers 302, outside 2xx, so it answers only while selected.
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
  const result = await world.run(["resources", ...args, "--json"]);
  let out: Record<string, any> = {};
  try {
    out = result.json() as Record<string, any>;
  } catch {
    // An error the CLI prints as text: the test looks at stdout.
  }
  return { code: result.code, out, stdout: result.stdout };
};
type Row = Record<string, any>;
/** The rows of one section in the flat list. */
const inSection = (out: Row, section: string): Row[] => (out.resources as Row[]).filter((one) => one.section === section);
const titles = (out: Row, section: string): string[] => inSection(out, section).map((one) => one.title);
const net = (nid: string): Row => (site.user.networks as Row[]).find((one) => one.id === nid) as Row;

// ---------------------------------------------------------------------------------------------
// resources-list

test("resources list shows the Resources tab's sections in the page's order, each in its own order (the instructor's, date added, a date field, file name) and cut at its page size, in 2 requests the first time and 1 once the address is kept", async () => {
  let start = counts();
  const { code, out, stdout } = await run(["list", "--class", STUDY]);
  assert.equal(code, 0, stdout);
  assert.deepEqual(delta(start), { [ACCOUNT]: 1, [PAGE]: 1 });
  assert.equal(out.view, `Resources tab of the course page of class ${STUDY}, sections in the page's order, each in its own order`);
  assert.match(out.as_of, /^\d{4}-\d{2}-\d{2} \d{2}:\d{2} UTC$/);
  assert.equal(out.class, "NET 403: Sample Networks; Sample University - Summer 2026");
  assert.equal(out.your_role, undefined);
  assert.equal(out.syllabus, `sample-syllabus.docx (\`pz-axi resources view syllabus --class ${STUDY}\` opens it)`);
  assert.equal(out.page, "https://piazza.com/example.edu/summer2026/net403/resources");
  assert.match(out.tabs, /^sections Lecture Notes, Homework, Readings, Links, Exams: `pz-axi resources list --section "<section>" --class kfakeres00001`; course page: Course Information: `pz-axi resources info --class kfakeres00001`, .*Resources \(this one\)/);
  assert.equal(out.count, "11 of 12 resources");
  assert.equal(out.showing, "each section as far as the page shows it: 1 more in Homework");
  assert.deepEqual(out.sections, [
    { section: "Lecture Notes", resources: "4 of 4 resources", order: "the instructor's order", date_column: "-" },
    { section: "Homework", resources: "2 of 3 resources", order: "date added, newest to oldest", date_column: "-" },
    { section: "Readings", resources: "3 of 3 resources", order: "the 'Reading Date' field, newest to oldest", date_column: "Reading Date" },
    { section: "Links", resources: "2 of 2 resources", order: "file name, 0-9,aA-zZ", date_column: "-" },
    { section: "Exams", resources: '0 resources: the page says "Nothing has been added to the Exams section, yet. Stay tuned!"', order: out.sections[4].order, date_column: out.sections[4].date_column },
  ]);
  // The saved ordering names r2 and r1; r3 and r4 are not in it and go to its front, the later the earlier.
  assert.deepEqual(titles(out, "Lecture Notes"), ["Lecture 0.pdf", "Lecture 3 & notes.pdf", "Lecture 2.pdf", "Lecture 1.pdf"]);
  assert.deepEqual(out.resources[0], { id: "kfakeresr004", section: "Lecture Notes", title: "Lecture 0.pdf", kind: "file", date: "-", added: "2026-06-20 10:00 UTC", link: "-" });
  assert.deepEqual(titles(out, "Homework"), ["Homework 3.pdf", "Homework 2"]);
  assert.deepEqual(inSection(out, "Readings").map((one) => [one.title, one.date]), [["Reading C.pdf", "Jun 10, 2026"], ["Reading A.pdf", "Jun 3, 2026"], ["Reading B.pdf", "none"]]);
  assert.deepEqual(inSection(out, "Links").map((one) => [one.title, one.kind, one.link]), [["Archive", "link", "https://example.edu/archive"], ["Course site", "link", "https://example.edu/course?a=1&b=2"]]);
  assert.equal(out.open, `\`pz-axi resources view <id> --class ${STUDY}\``);
  assert.deepEqual(out.help, [
    `Run \`pz-axi resources list --class ${STUDY} --all\` for every resource (the page's "See all": 3 in Homework)`,
    `Run \`pz-axi resources download --out <folder> --class ${STUDY}\` to save all files, a folder per section`,
  ]);
  // Opening the course page makes the class the account's last class, as in a browser.
  assert.equal(site.user.last_network, STUDY);

  start = counts();
  const again = await run(["list", "--class", STUDY, "--all", "--section", "homework"]);
  assert.equal(again.code, 0, again.stdout);
  assert.deepEqual(delta(start), { [PAGE]: 1 });
  assert.equal(again.out.count, "3 of 3 resources");
  assert.equal(again.out.showing, "all 3 rows: this is the whole list");
  assert.equal(again.out.sections.length, 1);
  assert.match(again.out.tabs, /^all sections: `pz-axi resources list --class kfakeres00001`; sections Lecture Notes, Homework \(this one\), Readings, /);
  assert.deepEqual(titles(again.out, "Homework"), ["Homework 3.pdf", "Homework 2", "Homework 1.pdf"]);
});

test("resources list of a class whose Resources tab has no sections says so; the instructor's view adds each resource's visibility and the instructor's empty text", async () => {
  const empty = await run(["list", "--class", EMPTY]);
  assert.equal(empty.code, 0, empty.stdout);
  assert.equal(empty.out.sections, `0 resource sections: the Resources tab of class ${EMPTY} is empty`);
  assert.equal(empty.out.syllabus, "none (the page shows no Syllabus)");
  assert.equal(empty.out.count, undefined);
  const teach = await run(["list", "--class", TEACH]);
  assert.equal(teach.code, 0, teach.stdout);
  assert.equal(teach.out.your_role, "professor: the page shows you its edit controls (pz-axi instr-resources)");
  assert.deepEqual((teach.out.resources as Row[]).map((one) => [one.title, one.visibility]), [["Answer key.pdf", "Instructors"], ["Week 1.pdf", "All"]]);
  assert.equal(teach.out.sections[1].resources, '0 resources: the page says "Nothing has been added to the Exams section, yet."');
});

test("resources list of a class that is not the account's is NOT_FOUND after the account settings page alone; a section the tab lacks is NOT_FOUND with the tab's sections", async () => {
  const start = counts();
  const other = await run(["list", "--class", "kfakeres00099"]);
  assert.equal(other.code, 1, other.stdout);
  assert.match(other.stdout, /NOT_FOUND/);
  assert.match(other.stdout, /class kfakeres00099 is not one of this account's classes/);
  assert.deepEqual(delta(start), { [ACCOUNT]: 1 });
  const section = await run(["list", "--class", STUDY, "--section", "Projects"]);
  assert.equal(section.code, 1, section.stdout);
  assert.match(section.stdout, /has no section 'Projects'/);
  assert.match(section.stdout, /Its sections: 'Lecture Notes', 'Homework', 'Readings', 'Links', 'Exams'/);
});

test("resources list looks the address up again when the kept one no longer leads to the class (Piazza answers HTTP 500 for a renamed course number), and fails with PZ_ERROR when the page never opens", async () => {
  assert.equal((await run(["list", "--class", STUDY])).code, 0);
  net(STUDY).short_number = "net404";
  let start = counts();
  const renamed = await run(["list", "--class", STUDY]);
  assert.equal(renamed.code, 0, renamed.stdout);
  assert.deepEqual(delta(start), { [PAGE]: 2, [ACCOUNT]: 1 });
  assert.equal(renamed.out.count, "11 of 12 resources");
  start = counts();
  const broken = await run(["list", "--class", BROKEN]);
  assert.equal(broken.code, 1, broken.stdout);
  assert.match(broken.stdout, /PZ_ERROR/);
  assert.match(broken.stdout, /the course page of class kfakeres00004 \(https:\/\/piazza\.com\/example\.edu\/spring2027\/net999\/resources\) did not open: Piazza answered HTTP 500/);
  // The kept address first, then the account settings page's, and that address once more a moment later, before it gives up.
  assert.deepEqual(delta(start), { [PAGE]: 3, [ACCOUNT]: 1 });
});

// ---------------------------------------------------------------------------------------------
// resources-course-info

test("resources info prints Description, General Information and the 8 newest announcements in the page's order with its dates and cut texts; --all and --full show the rest", async () => {
  const start = counts();
  const { code, out, stdout } = await run(["info", "--class", STUDY]);
  assert.equal(code, 0, stdout);
  assert.deepEqual(delta(start), { [ACCOUNT]: 1, [PAGE]: 1 });
  assert.equal(out.view, `Course Information tab of the course page of class ${STUDY}`);
  assert.equal(out.description, "Graphs and networks & their uses.");
  assert.deepEqual(out.general_information, [
    { label: "Lecture Location", text: "Room 101" },
    { label: "Lab", text: "Building B, second floor" },
  ]);
  assert.equal(out.announcements_view, "announcements, newest first, as the page orders them");
  assert.equal(out.count, "8 of 10 announcements");
  assert.equal(out.showing, "rows 1 to 8 of 10; this is the top, 2 below");
  // By the poster's clock: @10 was posted from a clock behind @9's.
  assert.equal(out.open, `\`pz-axi post-read view <id> --class ${STUDY}\``);
  assert.deepEqual((out.announcements as Row[]).map((one) => one.id), ["@9", "@10", "@8", "@7", "@6", "@5", "@4", "@3"]);
  assert.deepEqual(out.announcements[0], { id: "@9", title: "Announcement 9", date: "06/12/26 - 4:00 PM", posted: "2026-06-09 07:00 UTC", text: "Text of announcement 9." });
  assert.equal(out.announcements[3].date, "06/09/26 - 12:00 AM");
  assert.equal(out.announcements[4].date, "06/08/26 - 11:59 PM");
  assert.equal(out.announcements[7].title, "Room & time");
  assert.match(out.announcements[4].text, /^The project report is due at the end of the term\. .*\n\.\.\. \(truncated, \d+ chars total\)$/s);
  assert.deepEqual(out.help, [
    `Run \`pz-axi resources info --class ${STUDY} --all\` for all 10 announcements (the page's "Show all")`,
    `Run \`pz-axi resources info --class ${STUDY} --full\` for the complete texts (the longest has 599 chars)`,
  ]);
  const all = await run(["info", "--class", STUDY, "--all", "--full"]);
  assert.equal(all.code, 0, all.stdout);
  assert.equal(all.out.count, "10 of 10 announcements");
  assert.deepEqual((all.out.announcements as Row[]).slice(-2).map((one) => one.id), ["@2", "@1"]);
  assert.equal(all.out.announcements[4].text.length, 599);
  assert.equal(all.out.help, undefined);
});

test("resources info of a class without description, information or announcements prints the page's empty texts, the student's and the instructor's", async () => {
  const empty = await run(["info", "--class", EMPTY]);
  assert.equal(empty.code, 0, empty.stdout);
  assert.equal(empty.out.description, 'none: the page says "No description, yet. Stay tuned!"');
  assert.equal(empty.out.general_information, 'none: the page says "No information, yet. Stay tuned!"');
  assert.equal(empty.out.announcements, '0 announcements: the page says "No announcements, yet. Stay tuned!"');
  assert.equal(empty.out.count, undefined);
  assert.equal(empty.out.help, undefined);
  const teach = await run(["info", "--class", TEACH]);
  assert.equal(teach.out.description, 'none: the page says "No description, yet."');
  assert.equal(teach.out.general_information, 'none: the page says "No information, yet."');
  assert.equal(teach.out.announcements, '0 announcements: the page says "No announcements, yet."');
});

test("resources info with a session the site no longer accepts is AUTH_REQUIRED (the course page sends the visitor to the start page)", async () => {
  world.fake.override(PAGE, { status: 302, headers: { location: "/" }, body: "" }, 1);
  const { code, stdout } = await run(["info", "--class", STUDY]);
  assert.equal(code, 1, stdout);
  assert.match(stdout, /AUTH_REQUIRED/);
});

// ---------------------------------------------------------------------------------------------
// resources-staff

test("resources staff lists Staff Office Hours in the page's order with when, where and pictures, '--' when not given, and leaves out staff without a name, in 1 request once the address is kept", async () => {
  await run(["list", "--class", STUDY]);
  const start = counts();
  const { code, out, stdout } = await run(["staff", "--class", STUDY]);
  assert.equal(code, 0, stdout);
  assert.deepEqual(delta(start), { [PAGE]: 1 });
  assert.equal(out.view, `Staff tab of the course page of class ${STUDY}: Staff Office Hours, in the page's order`);
  assert.equal(out.count, "2 of 2 staff members");
  assert.deepEqual(out.staff, [
    { name: "Sample Professor", role: "professor", when: "Mon 10:00 & Wed 14:00", where: "Room 5", photo: "none (the default picture)" },
    { name: "Sample Assistant", role: "ta", when: "--", where: "--", photo: "https://cdn-uploads.piazza.com/photos/kfakeresp002/kfakeresphoto.jpg" },
  ]);
  assert.equal(out.help, undefined);
});

test("resources staff of a class whose staff have no names lists nobody; the instructor's view names the command that changes the office hours", async () => {
  for (const one of net(EMPTY).profs as Row[]) one.name = "";
  const empty = await run(["staff", "--class", EMPTY]);
  assert.equal(empty.code, 0, empty.stdout);
  assert.equal(empty.out.staff, `0 staff members: the Staff tab of class ${EMPTY} lists nobody`);
  const teach = await run(["staff", "--class", TEACH]);
  assert.deepEqual(teach.out.staff, [{ name: "Sample Professor", role: "professor", when: "--", where: "--" }]);
  assert.deepEqual(teach.out.actions, [{ action: "Edit your own office hours", command: `pz-axi instr-resources office-hours --when "<when>" --where "<where>" --class ${TEACH}` }]);
});

test("resources staff of a class whose course page does not open is PZ_ERROR", async () => {
  const { code, stdout } = await run(["staff", "--class", BROKEN]);
  assert.equal(code, 1, stdout);
  assert.match(stdout, /PZ_ERROR/);
});

// ---------------------------------------------------------------------------------------------
// resources-view

test("resources view opens a row of the list: a file is saved in the tool's folder and its path printed, with its section and its neighbours; a second time it asks for the page alone; a replaced file is fetched again", async () => {
  const list = await run(["list", "--class", STUDY]);
  const id = (list.out.resources as Row[]).find((one) => one.title === "Homework 2")?.id as string;
  let start = counts();
  const { code, out, stdout } = await run(["view", id, "--class", STUDY]);
  assert.equal(code, 0, stdout);
  assert.deepEqual(delta(start), { [PAGE]: 1, [HEAD]: 1, [FILE]: 1 });
  assert.equal(out.in, "Resources: Homework");
  assert.match(out.file, /^\/.*Homework\/Homework 2\.docx$/);
  assert.equal(readFileSync(out.file, "utf8"), "bytes of homework 2\n");
  assert.deepEqual([out.type, out.size], ["docx", "20 B"]);
  assert.equal(out.page, "https://piazza.com/example.edu/summer2026/net403/resources");
  assert.equal(out.place.row, "6 of the 11 shown");
  assert.match(out.place.above, /Homework 3\.pdf$/);
  assert.match(out.place.below, /Reading C\.pdf$/);
  assert.deepEqual((out.actions as Row[]).map((one) => one.command), [`pz-axi resources download ${id} --out <folder> --class ${STUDY}`, `pz-axi resources list --section "Homework" --class ${STUDY}`]);
  start = counts();
  assert.equal((await run(["view", id, "--class", STUDY])).out.file, out.file);
  assert.deepEqual(delta(start), { [PAGE]: 1 });
  const held = (site.resources[STUDY] as Row[]).find((one) => one.id === id) as Row;
  held.updated = "2026-07-01T10:00:00Z";
  site.files[id] = "new bytes\n";
  const replaced = await run(["view", "homework 2", "--class", STUDY]);
  assert.equal(readFileSync(replaced.out.file, "utf8"), "new bytes\n");
});

test("resources view of a link gives its address, and the command for the post it leads to; an instructor gets the resource's edit controls; a file that is gone and an unknown resource say so", async () => {
  const links = (site.resources[STUDY] as Row[]).filter((one) => one.config.resource_type === "link");
  const link = links[0] as Row;
  const start = counts();
  const plain = await run(["view", link.id, "--class", STUDY]);
  assert.equal(plain.code, 0, plain.stdout);
  assert.deepEqual(delta(start), { [ACCOUNT]: 1, [PAGE]: 1 });
  assert.match(plain.out.address, /^https:\/\/example\.edu\//);
  assert.equal(plain.out.file, undefined);
  link.content = `https://piazza.com/class/${STUDY}/post/12`;
  const toPost = await run(["view", link.id, "--class", STUDY]);
  assert.deepEqual(toPost.out.actions[0], { action: "open the post it leads to", command: `pz-axi post-read view 12 --class ${STUDY}` });
  const teach = await run(["view", "Answer key.pdf", "--class", TEACH]);
  assert.equal(teach.out.visibility, "Instructors");
  assert.ok((teach.out.actions as Row[]).some((one) => /instr-resources visibility \S+ all --class/.test(one.command)), teach.stdout);
  delete site.files.kfakeresh001;
  const gone = await run(["view", "kfakeresh001", "--class", STUDY]);
  assert.equal(gone.code, 1, gone.stdout);
  assert.match(gone.out.file, /^not opened: /);
  const missing = await run(["view", "Lecture", "--class", STUDY]);
  assert.equal(missing.code, 1, missing.stdout);
  assert.match(missing.stdout, /has no resource 'Lecture'[\s\S]*Titles like it: /);
});

test("resources view syllabus saves the syllabus and prints its path; a class without one says so", async () => {
  const { code, out, stdout } = await run(["view", "syllabus", "--class", STUDY]);
  assert.equal(code, 0, stdout);
  assert.equal(readFileSync(out.file, "utf8"), "bytes of the syllabus\n");
  const none = await run(["view", "syllabus", "--class", EMPTY]);
  assert.match(none.out.file, /^none: class /);
});

// ---------------------------------------------------------------------------------------------
// resources-download

test("resources download saves every file of the Resources tab under its title (with the stored file's extension when the title has none), a folder per section, lists the links apart, and a second run is a no-op", async () => {
  const outDir = join(world.work, "course");
  let start = counts();
  const { code, out, stdout } = await run(["download", "--class", STUDY, "--out", outDir]);
  assert.equal(code, 0, stdout);
  // "Homework 2" has no extension: one HEAD for the stored file's.
  assert.deepEqual(delta(start), { [ACCOUNT]: 1, [PAGE]: 1, [HEAD]: 1, [FILE]: 10 });
  assert.equal(out.result, "10 saved");
  assert.equal(out.folder, outDir);
  assert.deepEqual((out.files as Row[]).map((one) => one.file), [
    "Lecture Notes/Lecture 0.pdf",
    "Lecture Notes/Lecture 3 & notes.pdf",
    "Lecture Notes/Lecture 2.pdf",
    "Lecture Notes/Lecture 1.pdf",
    "Homework/Homework 3.pdf",
    "Homework/Homework 2.docx",
    "Homework/Homework 1.pdf",
    "Readings/Reading C.pdf",
    "Readings/Reading A.pdf",
    "Readings/Reading B.pdf",
  ]);
  assert.deepEqual(out.files[5], { file: "Homework/Homework 2.docx", section: "Homework", status: "downloaded", size: "20 B" });
  assert.deepEqual(out.links_not_files, [
    { title: "Archive", section: "Links", address: "https://example.edu/archive" },
    { title: "Course site", section: "Links", address: "https://example.edu/course?a=1&b=2" },
  ]);
  assert.equal(out.manifest, "manifest.json");
  assert.equal(readFileSync(join(outDir, "Lecture Notes", "Lecture 3 & notes.pdf"), "utf8"), "bytes of lecture 3\n");
  assert.equal(readFileSync(join(outDir, "Homework", "Homework 2.docx"), "utf8"), "bytes of homework 2\n");
  start = counts();
  const again = await run(["download", "--class", STUDY, "--out", outDir]);
  assert.equal(again.code, 0, again.stdout);
  assert.equal(again.out.result, "all 10 already downloaded (no-op)");
  // The manifest names the file: no HEAD again.
  assert.deepEqual(delta(start), { [PAGE]: 1 });
  assert.equal(again.out.files[5].file, "Homework/Homework 2.docx");
  const some = await run(["download", "Reading B.pdf", "kfakeresh001", "--class", STUDY, "--out", join(world.work, "some")]);
  assert.equal(some.code, 0, some.stdout);
  assert.deepEqual((some.out.files as Row[]).map((one) => one.file), ["Homework/Homework 1.pdf", "Readings/Reading B.pdf"]);
});

test("resources download of a class without files says so and saves nothing; a section of links only lists its links", async () => {
  const outDir = join(world.work, "empty");
  const empty = await run(["download", "--class", EMPTY, "--out", outDir]);
  assert.equal(empty.code, 0, empty.stdout);
  assert.equal(empty.out.files, `none: no file on the Resources tab of class ${EMPTY}`);
  assert.equal(existsSync(outDir), false);
  const links = await run(["download", "--class", STUDY, "--section", "Links", "--out", outDir]);
  assert.equal(links.out.files, `none: no file in the Links section of class ${STUDY} (only links, listed below)`);
  assert.equal(links.out.links_not_files.length, 2);
  assert.equal(existsSync(outDir), false);
});

test("resources download reports a file the site no longer has as failed, saves the others and exits 1; a resource the tab lacks is NOT_FOUND", async () => {
  delete site.files.kfakeresh001;
  const { code, out, stdout } = await run(["download", "--class", STUDY, "--section", "Homework", "--out", join(world.work, "partial")]);
  assert.equal(code, 1, stdout);
  assert.equal(out.result, "2 of 3 saved, 1 failed");
  assert.equal((out.files as Row[]).find((one) => one.file === "Homework/Homework 1.pdf")?.status, "failed");
  assert.match(out.help[0], /Run the same command again/);
  const missing = await run(["download", "Homework 9.pdf", "--class", STUDY]);
  assert.equal(missing.code, 1, missing.stdout);
  assert.match(missing.stdout, /has no resource 'Homework 9\.pdf'/);
});

// ---------------------------------------------------------------------------------------------
// resources-syllabus

test("resources syllabus follows the redirect to the file store and saves the syllabus under its name; a second run is a no-op", async () => {
  const outDir = join(world.work, "syllabus");
  let start = counts();
  const { code, out, stdout } = await run(["syllabus", "--class", STUDY, "--out", outDir]);
  assert.equal(code, 0, stdout);
  assert.deepEqual(delta(start), { [ACCOUNT]: 1, [PAGE]: 1, [SYLLABUS]: 1, [STORE]: 1 });
  assert.equal(out.view, `syllabus of class ${STUDY}`);
  assert.equal(out.syllabus, "sample-syllabus.docx");
  assert.equal(out.result, "saved");
  assert.equal(out.file, "sample-syllabus.docx");
  assert.equal(out.size, "22 B");
  assert.equal(readFileSync(join(outDir, "sample-syllabus.docx"), "utf8"), "bytes of the syllabus\n");
  start = counts();
  const again = await run(["syllabus", "--class", STUDY, "--out", outDir]);
  assert.equal(again.out.result, "already downloaded (no-op)");
  assert.deepEqual(delta(start), { [PAGE]: 1 });
});

test("resources syllabus of a class without one says so after the course page alone", async () => {
  const start = counts();
  const { code, out, stdout } = await run(["syllabus", "--class", EMPTY, "--out", join(world.work, "none")]);
  assert.equal(code, 0, stdout);
  assert.equal(out.syllabus, `none: class ${EMPTY} has no syllabus (the course page shows no Syllabus)`);
  assert.deepEqual(delta(start), { [ACCOUNT]: 1, [PAGE]: 1 });
  assert.equal(existsSync(join(world.work, "none")), false);
});

test("resources syllabus that the file store refuses is not saved and exits 1", async () => {
  delete site.syllabi[STUDY];
  const { code, out, stdout } = await run(["syllabus", "--class", STUDY, "--out", join(world.work, "refused")]);
  assert.equal(code, 1, stdout);
  assert.match(out.result, /^not saved: /);
  assert.equal(existsSync(join(world.work, "refused", "sample-syllabus.docx")), false);
});

// ---------------------------------------------------------------------------------------------- What the blind review found

const TABLE = '<table style="width: 90%;"><tbody><tr><td><strong>Quiz</strong></td><td>Mean</td><td>Max</td></tr><tr><td>Quiz 1</td><td>7,5</td><td>10</td></tr><tr><td>Quiz 2</td><td></td><td>10</td></tr></tbody></table>';

test("resources info: a table in the course description keeps its columns", async () => {
  const net = (site.user.networks as Record<string, any>[]).find((one) => one.id === STUDY)!;
  net.course_description = `<p>Dates:</p>${TABLE}`;
  const info = await run(["info", "--class", STUDY]);
  assert.equal(info.code, 0, info.stdout);
  assert.ok(info.stdout.includes("| Quiz 1 | 7,5 | 10 |\\n| Quiz 2 |  | 10 |"), info.stdout);
});

test("resources download of a title the tab lacks names the titles like it", async () => {
  const near = await run(["download", "Lecture", "--class", STUDY, "--out", world.work]);
  assert.equal(near.code, 1, near.stdout);
  assert.match(near.stdout, /Titles like it: 'Lecture \d[^']*', 'Lecture/);
});

test("resources list says how to name each of two sections with one title", async () => {
  const net = (site.user.networks as Record<string, any>[]).find((one) => one.id === STUDY)!;
  net.config.resource_sections[1].title = "Lecture Notes";
  const list = await run(["list", "--class", STUDY]);
  assert.equal(list.out.sections[1].section, "Lecture Notes (key:homework)", list.stdout);
  assert.match(list.out.tabs, /sections key:lecture notes, key:homework, |sections key:[^,]+, key:homework, /);
  const both = await run(["list", "--class", STUDY, "--section", "lecture notes"]);
  assert.equal(both.code, 2, both.stdout);
  assert.match(both.stdout, /has 2 sections called 'Lecture Notes'/);
});
