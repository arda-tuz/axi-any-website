import assert from "node:assert/strict";
import { test } from "node:test";
import { existsSync, readFileSync } from "node:fs";
import { bench, changed } from "../../../test/e2e/bench.ts";
import { unzip, zip } from "../../../test/e2e/overleaf.ts";
import { join } from "node:path";
import { writeFileSync } from "node:fs";

const it = bench("projects");
const names = (answer: { projects: Array<{ name: string }> }): string[] => answer.projects.map((one) => one.name);

test("the list has the page's order, its tabs, tags and a search", async () => {
  const all = await it.ok("list");
  assert.deepEqual(names(all), ["Sample thesis", "Twin", "Twin", "Lecture notes", "Group report"]);
  assert.deepEqual({ ...all.projects[0], id: "" }, { id: "", name: "Sample thesis", changed: all.projects[0].changed, by: "Sam Sample <sam@example.org>", role: "owner", tags: "Thesis" });
  assert.deepEqual(names(await it.ok("list", "--view", "shared")), ["Lecture notes", "Group report"]);
  assert.deepEqual(names(await it.ok("list", "--view", "archived")), ["Old draft"]);
  assert.deepEqual(names(await it.ok("list", "--view", "trash")), ["Scrap"]);
  assert.deepEqual(names(await it.ok("list", "--tag", "thesis")), ["Sample thesis"]);
  assert.ok(!names(await it.ok("list", "--tag", "none")).includes("Sample thesis"));
  assert.deepEqual(names(await it.ok("list", "--search", "REPORT")), ["Group report"]);
  assert.deepEqual(names(await it.ok("list", "--sort", "name", "--reverse", "--limit", "2")), ["Twin", "Twin"]);
  await it.no("NOT_FOUND", "list", "--tag", "nothing");
});

test("one project is named by its name, id or address; two of the same name are never chosen between", async () => {
  const { project, actions } = await it.ok("view", "sample THESIS");
  assert.equal(project.main_file, "main.tex");
  assert.equal(project.people, "1 beside the owner, 0 invited");
  assert.ok(actions.length > 5);
  for (const given of [it.thesis.id, `https://www.overleaf.com/project/${it.thesis.id}`]) assert.equal((await it.ok("view", given)).project.id, it.thesis.id);
  const two = await it.no("VALIDATION_ERROR", "view", "Twin");
  assert.equal(two.help.length, 2);
  assert.match(JSON.stringify(await it.no("NOT_FOUND", "view", "Sample thesi")), /Sample thesis/);
});

test("a project is made empty, from the example, by copying, from a zip and from a Word file", async () => {
  await it.ok("create", "Fresh");
  assert.deepEqual([...it.site.files(it.site.named("Fresh"))].map(([path]) => path), ["main.tex"]);
  await it.ok("create", "Shown", "--example");
  assert.equal(it.sent("project-new").template, "example");
  const copy = changed(await it.ok("copy", "Sample thesis", "A copy"));
  assert.equal(copy.name, "A copy");
  assert.equal(it.site.text(it.site.named("A copy"), "chapters/intro.tex"), it.site.text(it.thesis, "chapters/intro.tex"));
  writeFileSync(join(it.world.work, "paper.zip"), zip([["main.tex", Buffer.from("\\title{Named inside}\n")]]));
  await it.ok("upload", "paper.zip", "--name", "My name for it");
  // Overleaf takes the title of the text for a name; the name that was asked for is set afterwards.
  assert.equal(it.site.text(it.site.named("My name for it"), "main.tex"), "\\title{Named inside}\n");
  writeFileSync(join(it.world.work, "essay.docx"), "word");
  await it.ok("import", "essay.docx");
  assert.equal(it.site.text(it.site.named("essay"), "main.tex"), "imported as docx\n");
});

test("rename, archive, trash and delete change where a project stands and say how to undo it", async () => {
  await it.ok("create", "Moving");
  const project = it.site.named("Moving");
  assert.deepEqual(changed(await it.ok("rename", "Moving", "Moved")), { name: "Moved" });
  assert.match(JSON.stringify(await it.ok("archive", "Moved")), /projects unarchive/);
  assert.equal(project.archived, true);
  assert.equal((await it.ok("archive", "Moved")).outcome, "no-op");
  await it.ok("unarchive", "Moved");
  await it.ok("trash", "Moved");
  assert.equal(project.trashed, true);
  await it.ok("untrash", "Moved");
  // Overleaf deletes out of the trash alone; one command does both.
  await it.ok("delete", "Moved");
  assert.ok(!it.site.projects.has(project.id));
  await it.ok("leave", "Lecture notes");
  assert.equal(it.site.named("Lecture notes"), undefined);
  await it.no("FORBIDDEN", "rename", "Group report", "Mine");
});

test("the settings of a project are read with their choices and set together", async () => {
  const before = await it.ok("settings", "Sample thesis");
  assert.equal(before.settings.compiler, "pdflatex");
  assert.match(before.choices.tex_live, /2025\.1/);
  assert.ok(!before.choices.tex_live.includes("Labs"));
  assert.deepEqual(changed(await it.ok("set", "Sample thesis", "--compiler", "lualatex", "--tex-live", "2025.1", "--spelling", "off", "--main", "chapters/intro.tex")), { main_file: "chapters/intro.tex", compiler: "lualatex", tex_live: "2025.1", spelling: "off" });
  assert.equal(it.thesis.spelling, "");
  assert.match(JSON.stringify(await it.no("VALIDATION_ERROR", "set", "Sample thesis", "--spelling", "tr")), /tr_TR/);
  // Nothing of several settings is changed when one of them is unknown, and a dry run says so as well.
  for (const wrong of [["--spelling", "tr"], ["--tex-live", "1999.1"], ["--spelling", "tr", "--dry-run"]]) await it.no("VALIDATION_ERROR", "set", "Sample thesis", "--compiler", "xelatex", ...wrong);
  assert.equal(it.thesis.compiler, "lualatex");
  assert.equal(it.thesis.image, "texlive-full:2025.1");
  await it.ok("set", "Sample thesis", "--compiler", "pdflatex", "--tex-live", "2026.1", "--spelling", "en_US", "--main", "main.tex");
  await it.no("VALIDATION_ERROR", "set", "Sample thesis", "--compiler", "word");
  await it.no("VALIDATION_ERROR", "set", "Sample thesis");
});

test("words are counted for the document or one file, and a project is saved as a zip", async () => {
  assert.equal((await it.ok("words", "Sample thesis")).words, 781 + 66 + 11);
  await it.ok("words", "Sample thesis", "--file", "chapters/intro.tex");
  assert.equal(it.world.fake.sent("project-words").at(-1)?.query.file, "chapters/intro.tex");
  const one = await it.ok("download", "Sample thesis");
  assert.ok(Object.keys(unzip(readFileSync(one.file))).includes("figures/plot.png"));
  const two = await it.ok("download", "Sample thesis", "Group report", "--out", "both.zip");
  assert.deepEqual(Object.keys(unzip(readFileSync(two.file))), ["Sample thesis.zip", "Group report.zip"]);
  assert.ok(existsSync(join(it.world.work, "both.zip")));
});
