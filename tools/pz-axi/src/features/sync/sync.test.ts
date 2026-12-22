import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { openWorld, type TestWorld } from "../../../test/e2e/harness.ts";
import { ACTIVE, INACTIVE, type ClassState } from "./fake.ts";

/** End-to-end tests of `pz-axi sync`: the CLI as a subprocess against the class of test/e2e/class-fake.ts. */
let world: TestWorld;
let site: ClassState;
let folder: string;

before(async () => {
  world = await openWorld();
  site = world.stateOf<ClassState>("sync");
  folder = mkdtempSync(join(tmpdir(), "pz-sync-"));
  await world.signIn();
});
after(async () => {
  assert.deepEqual(world.fake.unmatched.map((r) => `${r.method} ${r.path}`), []);
  assert.deepEqual(world.fake.problems, []);
  await world.close();
});

type Dict = Record<string, unknown>;
const marks = (): unknown => Object.values(site.classes).map((one) => [[...one.unread], [...one.updated]]);
const text = (...path: string[]): string => readFileSync(join(folder, ...path), "utf8");
const postNr = (nr: number): Dict => site.classes[ACTIVE]?.posts.find((one) => one.nr === nr) as Dict;
const requests = (): number => world.fake.requests.length;

test("sync writes every post as Markdown with answers, followups, replies and files, keeps every mark, and names the post it left out", async () => {
  // Text that Markdown would take for its own: it must be shown as typed.
  (postNr(14).history as Dict[])[0] = { ...(postNr(14).history as Dict[])[0], subject: "List&lt;String&gt; | a &amp; b", content: "<p>if a &lt;b&gt; then [x](y) $$a_b &lt; c$$</p><pre>x &lt;y&gt;</pre><p>Grades:</p><table><tbody><tr><td>Name</td><td>Mean | max</td></tr><tr><td>Quiz 1</td><td></td></tr></tbody></table><p>After.</p>" };
  const before = marks();
  const result = await world.run(["sync", "--class", ACTIVE, "--out", folder]);
  assert.equal(result.code, 0, result.stdout);
  assert.match(result.stdout, /result: "5 new posts, 0 changed posts written; 0 unchanged"/);
  assert.match(result.stdout, /posts: 5 of 6 posts in the mirror/);
  assert.match(result.stdout, /left_out\[1\]: "@15: updated since this account read it/);
  assert.deepEqual(marks(), before, "no read mark moved");

  const post = text("posts", "@12.md");
  assert.match(post, /^# @12 Sample question about lists \(edited\)\n\n- type: question\n/);
  assert.match(post, /- updated: 2026-11-02 10:30 UTC \(2 versions\)/);
  assert.match(post, /## Students' Answer\n\n\*Other Student, 2026-11-03 08:15 UTC, endorsed by Sample Instructor, 2 endorsements\*\n\nUse sorted\(\), second version\./);
  assert.match(post, /## Instructors' Answer\n\n\*Sample Instructor, [^\n]*\*\n\nUse `list\.sort\(\)` for \*\*in place\*\*\./);
  assert.match(post, /### @12_f1 \(Resolved\)[\s\S]*> \*Sample Instructor, 2026-11-03 08:15 UTC, 1 helpful mark\*\n>\n> Only with sorted\(\)\./);
  assert.match(post, /### @12_f2 \(Unresolved\)\n\n\*Anonymous /);
  assert.match(post, /!\[plot\.png\]\(@12\/@12_f3\/plot\.png\)\n\n\[notes\.pdf\]\(@12\/@12_f3\/notes\.pdf\)/);
  assert.equal(text("posts", "@12", "@12_f3", "plot.png"), "fake png bytes\n");
  const ugly = text("posts", "@14.md");
  assert.match(ugly, /^# @14 List\\<String> \| a & b\n/);
  assert.match(ugly, /if a \\<b> then \[x\]\(y\) \$\$a_b < c\$\$/);
  assert.match(ugly, /```\nx <y>\n```/);
  // Markdown has no table without a heading line: the first row carries it, empty lines around.
  assert.match(ugly, /\n\nGrades:\n\n\| Name \| Mean \\\| max \|\n\| --- \| --- \|\n\| Quiz 1 \|  \|\n\nAfter\./);

  const index = text("index.md");
  assert.match(index, /\| \[@14\]\(posts\/@14\.md\) \| List\\<String> \\\| a & b \| question \|/);
  assert.match(index, /\| @15 \| Sample changed note \|.*\| not read \|/);
  assert.match(index, /\| \[@17\]\(posts\/@17\.md\) \|.*\| archived \|/);
  assert.match(text("resources.md"), /## Lecture Notes\n\n- \[Course \\\[site\\\]\]\(https:\/\/example\.edu\/course\)\n- \[Lecture 1\.pdf\]\(resources\/Lecture%20Notes\/Lecture%201\.pdf\)\n\n## Homework\n\n- \[Homework 1\]\(resources\/Homework\/Homework%201\.docx\)/);
  assert.ok(!existsSync(join(folder, "posts", "@15.md")));
});

test("a second sync sends the course page, the feed and the archived posts alone, and writes nothing", async () => {
  const start = requests();
  const opened = site.opened.length;
  const result = await world.run(["sync", "run", "--class", ACTIVE, "--out", folder]);
  assert.equal(result.code, 0, result.stdout);
  assert.match(result.stdout, /result: nothing changed since the last run \(no-op\)/);
  assert.equal(site.opened.length, opened);
  assert.equal(requests() - start, 3);
});

test("sync after changes opens only the post that changed, adds the new one, keeps a copy of the one that is gone, and overwrites nothing else", async () => {
  const changed = postNr(12);
  changed.t = 1790000000001;
  (changed.history as Dict[]).unshift({ ...(changed.history as Dict[])[0], subject: "Sample question, third version", created: "2026-11-09T10:00:00Z" });
  const added = { ...structuredClone(postNr(14)), id: "kfakepost00020", nr: 20 };
  site.classes[ACTIVE]?.posts.push(added);
  postNr(16).status = "deleted";
  writeFileSync(join(folder, "posts", "@13.md"), "my own notes\n");
  const opened = site.opened.length;
  // The site refuses posts opened too quickly: the command waits and asks again.
  world.fake.override("content.get", { status: 200, body: { result: null, error: "Sorry, too fast -- please wait a second and try again.", aid: "fakeaid0000003" } }, 1);
  const result = await world.run(["sync", "--class", ACTIVE, "--out", folder]);
  assert.equal(result.code, 0, result.stdout);
  assert.match(result.stdout, /result: "1 new post, 1 changed post written; 3 unchanged"/);
  assert.match(result.stdout, /@12,"Sample question, third version",changed/);
  assert.match(result.stdout, /gone_from_site: "?@16: the copies stay/);
  assert.deepEqual(site.opened.slice(opened).sort(), ["kfakepost00012", "kfakepost00020"]);
  assert.match(text("posts", "@12.md"), /^# @12 Sample question, third version\n/);
  assert.equal(text("posts", "@13.md"), "my own notes\n");
  assert.match(text("posts", "@16.md"), /Sample live question/);
  assert.match(text("index.md"), /\| \[@16\]\(posts\/@16\.md\) \|.*no longer on the site/);
});

test("sync of an inactive class sends no write and leaves its unread post unread", async () => {
  const writes = world.fake.sent("content.mark_unread").length;
  const other = mkdtempSync(join(tmpdir(), "pz-sync-old-"));
  const result = await world.run(["sync", "--class", INACTIVE, "--out", other, "--no-files"]);
  assert.equal(result.code, 0, result.stdout);
  assert.match(result.stdout, /@6: unread: reading it would mark it read/);
  assert.match(result.stdout, /files: not downloaded \(--no-files\)|files: "not downloaded/);
  assert.deepEqual(readdirSync(join(other, "posts")), ["@5.md"]);
  assert.equal(world.fake.sent("content.mark_unread").length, writes);
  assert.ok(site.classes[INACTIVE]?.unread.has("kfakepost00106"));
  // A folder holds one class.
  const mixed = await world.run(["sync", "--class", INACTIVE, "--out", folder]);
  assert.notEqual(mixed.code, 0);
  assert.match(mixed.stdout, /holds the mirror of class kfakeclass0001/);
  const none = await world.run(["sync", "--class", INACTIVE]);
  assert.equal(none.code, 2);
  assert.match(none.stdout, /sync needs --out <folder>/);
});
