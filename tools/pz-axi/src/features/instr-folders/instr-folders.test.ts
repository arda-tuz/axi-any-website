import assert from "node:assert/strict";
import { after, before, beforeEach, test } from "node:test";
import { openWorld, rpcError, type TestWorld } from "../../../test/e2e/harness.ts";
import { EMPTY, FOLDERS, NESTED, OFF, PROF, SEP, STUDENT, type FolderState } from "./fake.ts";

/**
 * End-to-end tests of `pz-axi instr-folders`: the CLI runs as a subprocess against the fake Piazza
 * of fake.ts, and the tests read what an agent reads. parity.md names them by title.
 */
let world: TestWorld;
let site: FolderState;

const PAGE = "class-manage";
const UPDATE = "instr-folders.network.update";
const RENAME = "instr-folders.network.rename_folder";
const IDS = [PAGE, UPDATE, RENAME];

before(async () => {
  world = await openWorld();
  site = world.stateOf<FolderState>("instr-folders");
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
  const result = await world.run(["instr-folders", ...args, "--json"]);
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

/** One whole-list save: 3 requests, the list sent, applied. */
async function saves(args: string[], nid: string, folders: string[]) {
  const start = counts();
  const { code, out, stdout } = await run([...args, "--class", nid]);
  assert.equal(code, 0, stdout);
  assert.deepEqual(delta(start), { [PAGE]: 2, [UPDATE]: 1 });
  assert.deepEqual(lastParams(UPDATE), { id: nid, folders });
  assert.equal(out.outcome, "applied", stdout);
  assert.deepEqual(net(nid).folders, folders);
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
  assert.equal(delta(start)[RENAME], undefined);
}

// ---------------------------------------------------------------------------------------------
// instr-folders

test("instr-folders show lists the Folders switch and every folder in the page's order with its place and number of subfolders, in 1 request", async () => {
  const start = counts();
  const { code, out, stdout } = await run(["show", "--class", PROF]);
  assert.equal(code, 0, stdout);
  assert.deepEqual(delta(start), { [PAGE]: 1 });
  assert.equal(out.view, `Manage Folders of class ${PROF}, the folders in the page's order, each before its subfolders`);
  assert.equal(out.folders_switch, "Enabled");
  assert.equal(out.count, "7 of 7 folders");
  assert.deepEqual(out.folders.map((one: Net) => one.folder), FOLDERS);
  assert.deepEqual(out.folders[6], { folder: "other", level: 0, place: "folder 7", subfolders: 0 });
  assert.match(out.about, /^Folders are a way of keeping your class content organized\./);
  assert.deepEqual(out.help, [
    `Run \`pz-axi instr-folders add <name> --class ${PROF}\` to add a folder after the last one (\`--numbered --from 1 --to 4\` makes <name>1 to <name>4)`,
    `Run \`pz-axi instr-folders subfolder <folder> <name> --class ${PROF}\` to add a subfolder (two levels at most; a subfolder is named parent/child)`,
    `Run \`pz-axi instr-folders rename <folder> <new name> --class ${PROF}\`, \`pz-axi instr-folders move <folder> <position> --class ${PROF}\` or \`pz-axi instr-folders delete <folder>... --class ${PROF}\` to change folders`,
    `Run \`pz-axi instr-folders disable --class ${PROF}\` to turn folders off for the class`,
  ]);
});

test("instr-folders show nests subfolders under their parent as the page builds them, a parent listed after its subfolder first, and a class without folders says so", async () => {
  const { code, out, stdout } = await run(["show", "--class", NESTED]);
  assert.equal(code, 0, stdout);
  // "notes" has an entry of its own after "exam", so it keeps that place; its subfolder comes with it.
  assert.deepEqual(
    out.folders.map((one: Net) => [one.folder, one.level, one.place]),
    [
      ["lab", 0, "folder 1"],
      ["lab/week1", 1, "subfolder 1 of lab"],
      ["lab/week1/part-a", 2, "subfolder 1 of lab/week1"],
      ["lab/week2", 1, "subfolder 2 of lab"],
      ["exam", 0, "folder 2"],
      ["notes", 0, "folder 3"],
      ["notes/slides", 1, "subfolder 1 of notes"],
      ["other", 0, "folder 4"],
    ],
  );
  assert.equal(out.folders[0].subfolders, 2);
  net(NESTED).folders = [`orphan${SEP}child`, "other"];
  const orphan = await run(["show", "--class", NESTED]);
  // A parent with no entry of its own comes first, as on the page.
  assert.deepEqual(orphan.out.folders.map((one: Net) => one.folder), ["orphan", "orphan/child", "other"]);
  const empty = await run(["show", "--class", EMPTY]);
  assert.equal(empty.code, 0, empty.stdout);
  assert.equal(empty.out.folders, "0 folders in this class");
});

test("instr-folders show of a class with Folders off says the page shows no folder editing; a class the account studies in and an unknown class are refused", async () => {
  const off = await run(["--class", OFF]);
  assert.equal(off.code, 0, off.stdout);
  assert.equal(off.out.folders_switch, "Disabled");
  assert.match(off.out.note, /the page shows no folder editing/);
  assert.deepEqual(off.out.help, [`Run \`pz-axi instr-folders enable --class ${OFF}\` to turn folders on again`]);
  const student = await run(["show", "--class", STUDENT]);
  assert.equal(student.code, 1, student.stdout);
  assert.match(student.stdout, /FORBIDDEN/);
  const unknown = await run(["show", "--class", "kfakefld0099"]);
  assert.equal(unknown.code, 1, unknown.stdout);
  assert.match(unknown.stdout, /NOT_FOUND/);
});

// ---------------------------------------------------------------------------------------------
// instr-folder-add

test("instr-folders add sends the whole list with the new folder at the end, its name cleaned as the page does, and prints its place, in 3 requests", async () => {
  const out = await saves(["add", "  Deneme Yeni Klasor "], PROF, [...FOLDERS, "deneme_yeni_klasor"]);
  assert.deepEqual(out.changed, [{ what: "deneme_yeni_klasor", before: "-", after: "folder 8" }]);
  assert.deepEqual(out.help, [`Run \`pz-axi instr-folders delete deneme_yeni_klasor --class ${PROF}\` to delete it again`]);
});

test("instr-folders add --numbered makes the page's numbered folders, 1 to 4 unless told", async () => {
  await saves(["add", "deneme", "--numbered", "--from", "2", "--to", "3"], PROF, [...FOLDERS, "deneme2", "deneme3"]);
  site.reset();
  const four = await saves(["add", "deneme", "--numbered"], PROF, [...FOLDERS, "deneme1", "deneme2", "deneme3", "deneme4"]);
  assert.equal(four.changed.length, 4);
});

test("instr-folders add refuses with the page's alerts: an empty name, wrong numbers, a name a folder has; and a class with Folders off", async () => {
  await refused(["add", "  ", "--class", PROF], /^Please enter folder name$/);
  await refused(["add", "deneme", "--numbered", "--from", "5", "--to", "2", "--class", PROF], /^Please enter correct from and to numbers$/);
  await refused(["add", "deneme", "--numbered", "--from", "x", "--class", PROF], /^Please enter correct from and to numbers$/);
  await refused(["add", "hw", "--numbered", "--from", "2", "--to", "5", "--class", PROF], /^Folder name 'hw2' already exists$/);
  await refused(["add", "deneme", "--from", "2", "--class", PROF], /--from and --to go with --numbered/);
  await refused(["add", "deneme", "--class", OFF], /Folders is Disabled in class kfakefld0003: the page shows no folder editing/);
});

// ---------------------------------------------------------------------------------------------
// instr-folder-subfolder

test("instr-folders subfolder adds parent∕name right after the parent's last subfolder, and one level deeper under a subfolder", async () => {
  const out = await saves(["subfolder", "hw1", "deneme-alt"], PROF, ["hw1", `hw1${SEP}deneme-alt`, ...FOLDERS.slice(1)]);
  assert.deepEqual(out.changed, [{ what: "hw1/deneme-alt", before: "-", after: "subfolder 1 of hw1" }]);
  assert.deepEqual(out.help, [`Run \`pz-axi instr-folders delete hw1/deneme-alt --class ${PROF}\` to delete it again`]);
  await saves(["subfolder", "lab", "week3"], NESTED, ["lab", `lab${SEP}week1`, `lab${SEP}week1${SEP}part-a`, `lab${SEP}week2`, `lab${SEP}week3`, "exam", "notes", `notes${SEP}slides`, "other"]);
  site.reset();
  await saves(["subfolder", `lab${SEP}week2`, "part-a", "--numbered", "--from", "1", "--to", "2"], NESTED, [
    "lab",
    `lab${SEP}week1`,
    `lab${SEP}week1${SEP}part-a`,
    `lab${SEP}week2`,
    `lab${SEP}week2${SEP}part-a1`,
    `lab${SEP}week2${SEP}part-a2`,
    "exam",
    "notes",
    `notes${SEP}slides`,
    "other",
  ]);
});

test("instr-folders subfolder is refused under a subfolder of a subfolder, for a name a sibling has, and for a folder the class does not have", async () => {
  await refused(["subfolder", "lab/week1/part-a", "deeper", "--class", NESTED], /is a subfolder of a subfolder: the page creates subfolders two levels deep at most/);
  await refused(["subfolder", "lab", "week2", "--class", NESTED], /^Folder name 'week2' already exists$/);
  await refused(["subfolder", "nope", "x", "--class", NESTED], /class kfakefld0004 has no folder 'nope'/);
});

// ---------------------------------------------------------------------------------------------
// instr-folder-rename

test("instr-folders rename sends the old and new full names and reads the list from its answer: a parent takes its subfolders along, in 2 requests", async () => {
  const start = counts();
  const { code, out, stdout } = await run(["rename", "lab", "Lab Work", "--class", NESTED]);
  assert.equal(code, 0, stdout);
  assert.deepEqual(delta(start), { [PAGE]: 1, [RENAME]: 1 });
  assert.deepEqual(lastParams(RENAME), { id: NESTED, new_name: "lab_work", old_name: "lab" });
  assert.equal(out.outcome, "applied");
  assert.deepEqual(out.changed.map((one: Net) => [one.what, one.before, one.after]), [
    ["lab_work", "-", "folder 1"],
    ["lab_work/week1", "-", "subfolder 1 of lab_work"],
    ["lab_work/week1/part-a", "-", "subfolder 1 of lab_work/week1"],
    ["lab_work/week2", "-", "subfolder 2 of lab_work"],
    ["lab", "folder 1", "-"],
    ["lab/week1", "subfolder 1 of lab", "-"],
    ["lab/week1/part-a", "subfolder 1 of lab/week1", "-"],
    ["lab/week2", "subfolder 2 of lab", "-"],
  ]);
  assert.deepEqual(out.help, [`Run \`pz-axi instr-folders rename lab_work lab --class ${NESTED}\` to put the old name back`]);
  const sub = await run(["rename", "lab_work/week2", "week-b", "--class", NESTED]);
  assert.equal(sub.code, 0, sub.stdout);
  assert.deepEqual(lastParams(RENAME), { id: NESTED, new_name: `lab_work${SEP}week-b`, old_name: `lab_work${SEP}week2` });
});

test("instr-folders rename to the name it has is a no-op after 1 request; an empty name, a sibling's name and a site refusal are errors", async () => {
  const start = counts();
  const same = await run(["rename", "hw1", "HW1", "--class", PROF]);
  assert.equal(same.code, 0, same.stdout);
  assert.equal(same.out.outcome, "no-op");
  assert.deepEqual(delta(start), { [PAGE]: 1 });
  await refused(["rename", "hw1", " ", "--class", PROF], /^Please enter folder name$/);
  await refused(["rename", "hw1", "hw2", "--class", PROF], /^Folder name 'hw2' already exists$/);
  world.fake.override(RENAME, rpcError("Folder not found"), 1);
  const lost = await run(["rename", "hw1", "deneme-x", "--class", PROF]);
  assert.equal(lost.code, 1, lost.stdout);
  assert.match(lost.stdout, /Folder not found/);
});

// ---------------------------------------------------------------------------------------------
// instr-folder-reorder

test("instr-folders move sends the whole list with the folder at its new place among its siblings, subfolders moving with it", async () => {
  const out = await saves(["move", "other", "1"], PROF, ["other", ...FOLDERS.slice(0, 6)]);
  assert.deepEqual(out.changed[0], { what: "other", before: "folder 7", after: "folder 1" });
  assert.deepEqual(out.help, [`Run \`pz-axi instr-folders move other 7 --class ${PROF}\` to put it back`]);
  await saves(["move", "lab", "3"], NESTED, ["exam", "notes", `notes${SEP}slides`, "lab", `lab${SEP}week1`, `lab${SEP}week1${SEP}part-a`, `lab${SEP}week2`, "other"]);
  site.reset();
  await saves(["move", "lab/week2", "1"], NESTED, ["lab", `lab${SEP}week2`, `lab${SEP}week1`, `lab${SEP}week1${SEP}part-a`, "exam", "notes", `notes${SEP}slides`, "other"]);
});

test("instr-folders move to its own place is a no-op after 1 request; a place outside its siblings is refused", async () => {
  const start = counts();
  const same = await run(["move", "hw2", "2", "--class", PROF]);
  assert.equal(same.code, 0, same.stdout);
  assert.equal(same.out.outcome, "no-op");
  assert.deepEqual(delta(start), { [PAGE]: 1 });
  await refused(["move", "hw2", "8", "--class", PROF], /the position is a number from 1 to 7/);
  await refused(["move", "lab/week1", "3", "--class", NESTED], /the position is a number from 1 to 2/);
});

// ---------------------------------------------------------------------------------------------
// instr-folder-delete

test("instr-folders delete sends the whole list without the folders and their subfolders, with the page's confirm words", async () => {
  const plan = await run(["delete", "lab", "notes/slides", "--class", NESTED, "--dry-run"]);
  assert.match(plan.out.effect, /^Delete 2 folder\(s\)\? lab, notes\/slides \(with 3 subfolders\)\. These folders will no longer be visible/);
  const out = await saves(["delete", "lab", "notes/slides"], NESTED, ["exam", "notes", "other"]);
  assert.match(out.result, /^deleted lab, lab\/week1, lab\/week1\/part-a, lab\/week2, notes\/slides from class kfakefld0004$/);
  assert.equal(out.changed.filter((one: Net) => one.after === "-").length, 5);
  const dry = await run(["delete", "hw3", "--class", PROF, "--dry-run"]);
  assert.equal(dry.code, 0, dry.stdout);
  assert.match(dry.out.effect, /^Delete 1 folder\(s\)\? hw3\. These folders will no longer be visible in the top folders bar/);
  assert.deepEqual(dry.out.would_send.body.params, { id: PROF, folders: FOLDERS.filter((one) => one !== "hw3") });
});

test("instr-folders delete of every top folder is refused with the page's alert, as is a folder the class does not have", async () => {
  await refused(["delete", ...FOLDERS, "--class", PROF], /^Class must have at least one folder$/);
  await refused(["delete", "deneme-yok", "--class", PROF], /class kfakefld0001 has no folder 'deneme-yok'/);
  assert.deepEqual(net(PROF).folders, FOLDERS);
});

// ---------------------------------------------------------------------------------------------
// instr-folders-disable

test("instr-folders disable saves disable_folders true, read back from config with the modal's words; enable puts it back", async () => {
  const start = counts();
  const off = await run(["disable", "--class", PROF]);
  assert.equal(off.code, 0, off.stdout);
  assert.deepEqual(delta(start), { [PAGE]: 2, [UPDATE]: 1 });
  assert.deepEqual(lastParams(UPDATE), { id: PROF, disable_folders: true });
  assert.deepEqual(off.out.changed, [{ what: "folders_switch", before: "Enabled", after: "Disabled" }]);
  assert.equal(net(PROF).config.disable_folders, true);
  assert.deepEqual(net(PROF).folders, FOLDERS, "the folders stay");
  const on = await run(["enable", "--class", PROF]);
  assert.equal(on.code, 0, on.stdout);
  assert.deepEqual(lastParams(UPDATE), { id: PROF, disable_folders: false });
  assert.deepEqual(on.out.changed, [{ what: "folders_switch", before: "Disabled", after: "Enabled" }]);
});

test("instr-folders enable when folders are on is a no-op after 1 request; a dry run of disable prints the modal's words and sends nothing; a site refusal is an error", async () => {
  const start = counts();
  const same = await run(["enable", "--class", PROF]);
  assert.equal(same.code, 0, same.stdout);
  assert.equal(same.out.outcome, "no-op");
  assert.deepEqual(delta(start), { [PAGE]: 1 });
  const dry = await run(["disable", "--class", PROF, "--dry-run"]);
  assert.equal(dry.out.dry_run, "nothing was sent");
  assert.equal(dry.out.effect, "Folders is Disabled for the whole class. Without folders, your students might not be able to find relevant questions, thereby asking the same questions again.");
  assert.deepEqual(dry.out.would_send.body.params, { id: PROF, disable_folders: true });
  assert.deepEqual(delta(start), { [PAGE]: 2 });
  world.fake.override(UPDATE, rpcError("You are not an instructor of this class"), 1);
  const refusedBySite = await run(["disable", "--class", PROF]);
  assert.equal(refusedBySite.code, 1, refusedBySite.stdout);
  assert.match(refusedBySite.stdout, /You are not an instructor of this class/);
  assert.equal(net(PROF).config.disable_folders, false);
});

test("a whole-list folder save the site refuses is an error with the site's sentence, and the list stays as it was", async () => {
  world.fake.override(UPDATE, rpcError("You are not an instructor of this class"), 1);
  const { code, stdout } = await run(["add", "deneme-x", "--class", PROF]);
  assert.equal(code, 1, stdout);
  assert.match(stdout, /You are not an instructor of this class/);
  assert.deepEqual(net(PROF).folders, FOLDERS);
});

// ---------------------------------------------------------------------------------------------- What the blind review found

test("instr-folders add: the undo command of a folder with spaces in its name works as printed", async () => {
  const added = await run(["add", "deneme a b c", "--class", PROF]);
  assert.equal(added.out.outcome, "applied", added.stdout);
  assert.match(added.stdout, /deneme_a_b_c/);
  const undo = /pz-axi (instr-folders delete [^`]+)`/.exec(added.stdout)?.[1] ?? "";
  const words = [...undo.replaceAll('\\"', '"').matchAll(/"([^"]*)"|(\S+)/g)].map((m) => m[1] ?? m[2] ?? "");
  const undone = await run(words.slice(1).filter((word) => word !== "--json"));
  assert.equal(undone.out.outcome, "applied", `${undo}: ${undone.stdout}`);
});
