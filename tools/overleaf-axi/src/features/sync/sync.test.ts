import assert from "node:assert/strict";
import { test } from "node:test";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { bench } from "../../../test/e2e/bench.ts";

const it = bench("sync");
const here = (path: string): string => join(it.world.work, "paper", path);
const intro = "chapters/intro.tex";
const inOverleaf = (path: string, old: string, now: string): void => {
  const doc = it.site.at(it.thesis, path);
  const p = (doc.text as string).indexOf(old);
  assert.ok(p >= 0, `${path} has no '${old}'`);
  it.site.apply(doc, [{ p, d: old }, { p, i: now }]);
};
const onDisk = (path: string, old: string, now: string): void => {
  const text = readFileSync(here(path), "utf8");
  assert.ok(text.includes(old), `${path} here has no '${old}'`);
  writeFileSync(here(path), text.replace(old, now));
};

test("a project becomes a folder, and what is changed on either side comes together", async () => {
  await it.ok("pull", "Sample thesis", "paper");
  assert.equal(readFileSync(here(intro), "utf8"), it.site.text(it.thesis, intro));
  assert.match(JSON.stringify(await it.ok("push", "paper")), /nothing to do/);
  // Both changed one text, in different lines: both changes survive.
  onDisk(intro, "\\chapter{Introduction}", "\\chapter{Beginning}");
  inOverleaf(intro, "nothing here", "a lot here");
  writeFileSync(here("new.tex"), "mine\n");
  assert.deepEqual((await it.ok("status", "paper")).files.map((one: { state: string }) => one.state).sort(), ["changed on both sides", "new here"]);
  const dry = await it.ok("both", "paper", "--dry-run");
  assert.match(dry.result, /nothing was changed/);
  assert.equal(it.site.find(it.thesis, "new.tex"), undefined);
  assert.equal((await it.ok("both", "paper")).outcome, "applied");
  for (const text of [readFileSync(here(intro), "utf8"), it.site.text(it.thesis, intro)]) assert.match(text, /\\chapter\{Beginning\}[\s\S]*a lot here/);
  assert.equal(it.site.text(it.thesis, "new.tex"), "mine\n");
  // The comment on the text is where it was: the text was changed in place.
  const doc = it.site.at(it.thesis, intro);
  assert.equal((doc.text as string).slice(doc.comments[0].op.p).startsWith("we begin"), true);
});

test("the same line changed on both sides is left alone and named, until one side is chosen", async () => {
  onDisk("main.tex", "the way is short", "the way is long");
  inOverleaf("main.tex", "the way is short", "the way is steep");
  const left = await it.ok("both", "paper");
  assert.equal(left.left[0].path, "main.tex");
  assert.match(it.site.text(it.thesis, "main.tex"), /steep/);
  assert.match(readFileSync(here("main.tex"), "utf8"), /long/);
  assert.match(await it.say("diff", "paper"), /-We show that the way is steep\.\n\+We show that the way is long\./);
  await it.ok("push", "paper", "--mine");
  assert.match(it.site.text(it.thesis, "main.tex"), /long/);
});

test("what was deleted on one side goes on the other only when asked, and leftovers of LaTeX never go up", async () => {
  rmSync(here("new.tex"));
  writeFileSync(here("main.aux"), "x");
  writeFileSync(here("private.txt"), "x");
  writeFileSync(here(".overleafignore"), "private.txt\n");
  await it.ok("push", "paper");
  assert.ok(it.site.find(it.thesis, "new.tex"));
  assert.equal(it.site.find(it.thesis, "main.aux") ?? it.site.find(it.thesis, "private.txt"), undefined);
  await it.ok("push", "paper", "--delete");
  assert.equal(it.site.find(it.thesis, "new.tex"), undefined);
  it.site.drop(it.thesis, it.site.at(it.thesis, "data.csv").id);
  await it.ok("pull", "paper");
  assert.ok(existsSync(here("data.csv")));
  await it.ok("pull", "paper", "--delete");
  assert.ok(!existsSync(here("data.csv")));
});

test("a folder that was there before is joined to a project without a change on either side", async () => {
  mkdirSync(join(it.world.work, "old"));
  writeFileSync(join(it.world.work, "old", "main.tex"), "my own text\n");
  const joined = await it.ok("link", "Group report", "old");
  assert.equal(joined.different, 1);
  assert.equal(readFileSync(join(it.world.work, "old", "main.tex"), "utf8"), "my own text\n");
  await it.no("VALIDATION_ERROR", "pull", "Sample thesis", "old");
  await it.no("VALIDATION_ERROR", "push", "/");
});

test("where both sides changed the same lines the chosen side decides these lines alone; all other changes of both stay", async () => {
  await it.ok("both", "paper");
  const before = it.site.text(it.thesis, "main.tex");
  assert.ok(before.includes("the way is long") && before.includes("Thesis}") && before.includes("{report}"));
  const quarrel = (here: string, there: string, own: [string, string], other: [string, string]): void => {
    onDisk("main.tex", "the way is long", here);
    onDisk("main.tex", ...own);
    inOverleaf("main.tex", "the way is long", there);
    inOverleaf("main.tex", ...other);
  };
  quarrel("the way is mine", "the way is theirs", ["{report}", "{book}"], ["A Sample Thesis", "A Site Thesis"]);
  const left = await it.ok("push", "paper");
  assert.match(left.left[0].why, /in the same lines \(here: 7\)/);
  // `--mine`: my line, and the title that was changed in Overleaf in the meantime.
  const mine = await it.ok("push", "paper", "--mine");
  assert.equal(mine.outcome, "applied");
  assert.match(mine.files[0].what, /yours where both changed the same lines \(here: 7\)/);
  for (const text of [readFileSync(here("main.tex"), "utf8"), it.site.text(it.thesis, "main.tex")]) assert.match(text, /\{book\}[\s\S]*A Site Thesis[\s\S]*the way is mine/);
  // `--theirs`: their line, and what I had changed elsewhere stays in the folder, still to be sent.
  onDisk("main.tex", "the way is mine", "the way is long");
  await it.ok("push", "paper");
  quarrel("the way is mine", "the way is theirs", ["{book}", "{memoir}"], ["A Site Thesis", "A New Thesis"]);
  await it.ok("pull", "paper", "--theirs");
  assert.match(readFileSync(here("main.tex"), "utf8"), /\{memoir\}[\s\S]*A New Thesis[\s\S]*the way is theirs/);
  assert.deepEqual((await it.ok("status", "paper")).files, [{ path: "main.tex", state: "changed here" }]);
  await it.ok("push", "paper");
  assert.match(it.site.text(it.thesis, "main.tex"), /\{memoir\}[\s\S]*A New Thesis[\s\S]*the way is theirs/);
});

test("what somebody types while a push runs is not lost, and a comment keeps its words", async () => {
  const words = "we begin";
  onDisk(intro, "This is where we begin", "Here is the place where we begin");
  it.site.meanwhile = () => {
    it.site.meanwhile = undefined;
    inOverleaf(intro, "a lot", "typed meanwhile, a lot");
  };
  assert.equal((await it.ok("push", "paper")).outcome, "applied");
  assert.match(it.site.text(it.thesis, intro), /Here is the place where we begin[\s\S]*typed meanwhile/);
  assert.match(readFileSync(here(intro), "utf8"), /typed meanwhile/);
  assert.equal(it.site.at(it.thesis, intro).comments[0].op.c, words);
  // The same line at the same time: nothing is sent, and it is said.
  onDisk(intro, "Here is the place", "Now is the place");
  it.site.meanwhile = () => {
    it.site.meanwhile = undefined;
    inOverleaf(intro, "Here is the place", "There is the place");
  };
  const clash = await it.ok("push", "paper");
  assert.match(clash.failed[0].why, /same lines/);
  assert.match(it.site.text(it.thesis, intro), /There is the place/);
  await it.ok("both", "paper", "--mine");
});

test("a conflict beside something that was done is no whole success, and the next commands name the folder", async () => {
  onDisk("main.tex", "the way is theirs", "the way is A");
  inOverleaf("main.tex", "the way is theirs", "the way is B");
  writeFileSync(here("extra.tex"), "x\n");
  const answer = await it.ok("push", "paper");
  assert.equal(answer.outcome, "partial");
  assert.match(answer.left[0].why, /sync diff \S*paper/);
  assert.match((await it.ok("status", "paper")).help[0], /sync push \S*paper/);
  await it.ok("both", "paper", "--theirs");
});

test("line ends of Windows are no change, and the file keeps them", async () => {
  writeFileSync(here("win.tex"), "one\r\ntwo\r\n");
  await it.ok("push", "paper");
  it.site.put(it.thesis, "win.tex", "one\ntwo\n");
  assert.match((await it.ok("status", "paper")).files, /^0 files that differ/);
  inOverleaf("win.tex", "two", "three");
  await it.ok("pull", "paper");
  assert.equal(readFileSync(here("win.tex"), "utf8"), "one\r\nthree\r\n");
  assert.match((await it.ok("status", "paper")).files, /^0 files that differ/);
});

test("files that are not fetched and links that end are named", async () => {
  it.site.put(it.thesis, "kept.toc", "x");
  it.site.put(it.thesis, "far.csv", Buffer.from("1\n"), { provider: "url", url: "https://data.example.org/far.csv" });
  assert.match((await it.ok("pull", "paper")).not_fetched, /kept\.toc/);
  onDisk("far.csv", "1", "2");
  assert.match((await it.ok("push", "paper")).no_longer_linked, /far\.csv came from the address https:\/\/data/);
});
