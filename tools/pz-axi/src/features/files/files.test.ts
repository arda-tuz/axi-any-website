import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { openWorld, type TestWorld } from "../../../test/e2e/harness.ts";
import { ACTIVE, INACTIVE, type ClassState } from "./fake.ts";

/** End-to-end tests of `pz-axi files`: the CLI as a subprocess against the class of test/e2e/class-fake.ts. */
let world: TestWorld;
let site: ClassState;
let folder: string;

before(async () => {
  world = await openWorld();
  site = world.stateOf<ClassState>("files");
  folder = mkdtempSync(join(tmpdir(), "pz-files-"));
  await world.signIn();
});
after(async () => {
  assert.deepEqual(world.fake.unmatched.map((r) => `${r.method} ${r.path}`), []);
  assert.deepEqual(world.fake.problems, []);
  await world.close();
});

const marks = (): unknown => Object.values(site.classes).map((one) => [[...one.unread], [...one.updated]]);

test("files list shows the files of posts, followups, Resources and the syllabus in one list, opens each post once, and loses no mark", async () => {
  const before = marks();
  const first = await world.run(["files", "list", "--class", ACTIVE]);
  assert.equal(first.code, 0, first.stdout);
  assert.match(first.stdout, /count: 5 of 5 files/);
  assert.match(first.stdout, /files\[5\]\{id,name,in\}:\n {2}"@12:1",plot\.png,@12_f3\n {2}"@12:2",notes\.pdf,@12_f3\n {2}kfakeclsr001,Lecture 1\.pdf,"Resources: Lecture Notes"\n {2}kfakeclsr002,Homework 1,"Resources: Homework"\n {2}syllabus,Sample syllabus\.docx,Syllabus\n/);
  // The updated post is not opened; the unread one is, and its mark is put back; the archived one counts too.
  assert.match(first.stdout, /posts_read: "5 posts of 6 looked through, 5 opened in this run"/);
  assert.match(first.stdout, /left_out\[1\]: "@15: updated since this account read it: reading it would clear that mark for good"/);
  assert.ok(!site.opened.includes("kfakepost00015"));
  assert.ok(site.opened.includes("kfakepost00017"));
  assert.deepEqual(marks(), before);

  const opened = site.opened.length;
  const again = await world.run(["files", "--class", ACTIVE, "--name", "PDF"]);
  assert.match(again.stdout, /count: 2 of 2 files/);
  assert.match(again.stdout, /0 opened in this run/);
  assert.equal(site.opened.length, opened, "nothing changed: nothing is opened");
  const posts = await world.run(["files", "list", "--class", ACTIVE, "--in", "posts", "--limit", "1"]);
  assert.match(posts.stdout, /count: 1 of 2 files[\s\S]*plot\.png,@12_f3\n/);
  assert.match(posts.stdout, /--in \\?"posts\\?" --offset 1/);
});

test("files list of an inactive class sends no write, and leaves its unread post unread and unopened", async () => {
  const writes = world.fake.sent("content.mark_unread").length;
  const opened = site.opened.length;
  const result = await world.run(["files", "list", "--class", INACTIVE]);
  assert.equal(result.code, 0, result.stdout);
  assert.match(result.stdout, /count: 0 of 0 files|files: 0 files/);
  assert.match(result.stdout, /@6: unread: reading it would mark it read, and an inactive class refuses to mark it unread again/);
  assert.deepEqual(site.opened.slice(opened), ["kfakepost00105"]);
  assert.equal(world.fake.sent("content.mark_unread").length, writes);
  assert.ok(site.classes[INACTIVE]?.unread.has("kfakepost00106"));
});

test("files view opens each row of the list: the path of the saved file, what it hangs on and its neighbours; a post's file opens without reading the post again", async () => {
  await world.run(["files", "list", "--class", ACTIVE]);
  const opened = site.opened.length;
  const view = async (id: string) => {
    const result = await world.run(["files", "view", id, "--class", ACTIVE, "--json"]);
    assert.equal(result.code, 0, result.stdout);
    return result.json();
  };
  const post = await view("@12:2");
  assert.equal(readFileSync(post.file, "utf8"), "%PDF-1.4 fake notes\n");
  assert.equal(post.in, "@12_f3");
  assert.equal(post.page, `https://piazza.com/class/${ACTIVE}/post/12_f3`);
  assert.deepEqual([post.place.row, post.place.above, post.place.below], ["2 of the 5 shown", "@12:1 plot.png", "kfakeclsr001 Lecture 1.pdf"]);
  assert.equal(post.actions[0].command, `pz-axi post-read view 12 --class ${ACTIVE}`);
  assert.equal(site.opened.length, opened, "the list has read the post already");
  assert.equal(readFileSync((await view("kfakeclsr002")).file, "utf8"), "bytes of homework 1\n");
  assert.equal(readFileSync((await view("syllabus")).file, "utf8"), "bytes of the syllabus\n");
  const missing = await world.run(["files", "view", "@12:9", "--class", ACTIVE]);
  assert.equal(missing.code, 1);
  assert.match(missing.stdout, /NOT_FOUND[\s\S]*files list --class/);
  const none = await world.run(["files", "view", "kfakenofile", "--class", ACTIVE]);
  assert.match(none.stdout, /has no file 'kfakenofile'/);
});

test("files download nests the files as the site does, finishes what was cut off, and a second run fetches nothing", async () => {
  world.fake.cut("resources.file", 5, 20);
  const cut = await world.run(["files", "download", "--class", ACTIVE, "--out", folder]);
  assert.equal(cut.code, 1, cut.stdout);
  assert.match(cut.stdout, /3 of 5 saved, 2 failed/);
  world.fake.restore();
  const rest = await world.run(["files", "download", "--class", ACTIVE, "--out", folder]);
  assert.equal(rest.code, 0, rest.stdout);
  assert.match(rest.stdout, /result: "2 saved, 3 there already"/);
  const text = (...path: string[]): string => readFileSync(join(folder, ...path), "utf8");
  assert.equal(text("posts", "@12", "@12_f3", "plot.png"), "fake png bytes\n");
  assert.equal(text("posts", "@12", "@12_f3", "notes.pdf"), "%PDF-1.4 fake notes\n");
  assert.equal(text("resources", "Lecture Notes", "Lecture 1.pdf"), "bytes of lecture 1\n");
  // A title without an extension takes the stored file's.
  assert.equal(text("resources", "Homework", "Homework 1.docx"), "bytes of homework 1\n");
  assert.equal(text("resources", "Sample syllabus.docx"), "bytes of the syllabus\n");
  const sent = world.fake.sent("resources.file").length;
  const none = await world.run(["files", "download", "--class", ACTIVE, "--out", folder]);
  assert.match(none.stdout, /all 5 already downloaded \(no-op\)/);
  assert.equal(world.fake.sent("resources.file").length, sent);
  assert.ok(!existsSync(join(folder, "posts", "@15")));
});

test("files list --mark-read opens the posts left out too", async () => {
  const result = await world.run(["files", "list", "--class", ACTIVE, "--mark-read"]);
  assert.equal(result.code, 0, result.stdout);
  assert.doesNotMatch(result.stdout, /left_out/);
  assert.equal(site.classes[ACTIVE]?.updated.size, 0);
});
