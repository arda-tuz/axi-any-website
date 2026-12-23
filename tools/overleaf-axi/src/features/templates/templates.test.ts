import assert from "node:assert/strict";
import { test } from "node:test";
import { readFileSync } from "node:fs";
import { bench, changed } from "../../../test/e2e/bench.ts";

const it = bench("templates");
const ONE = "conference-template/abcdefghijkl";

test("the gallery is searched, listed by age or tag, and names its tags", async () => {
  const { templates } = await it.ok("search", "conference");
  assert.deepEqual(templates[0], { template: ONE, title: "Conference Template", by: "The Society", about: "For papers & posters of the conference" });
  const newest = await it.ok("list");
  assert.equal(newest.templates[1].title, "Thesis & Report");
  assert.equal(newest.page_number, "1 of 7");
  await it.ok("list", "--tag", "conference-paper", "--page", "2");
  assert.match(it.world.fake.sent("gallery-tag").at(-1)?.path as string, /conference-paper\/page\/2$/);
  assert.deepEqual((await it.ok("tags")).tags.map((one: { tag: string }) => one.tag), ["academic-journal", "cv"]);
  assert.deepEqual((await it.ok("tags", "conference-paper")).tags.map((one: { tag: string }) => one.tag), ["poster", "society"]);
});

test("a template is shown with its source, its PDF saved, and made into a project", async () => {
  const { template, source } = await it.ok("view", ONE);
  assert.equal(template.author, "The Society");
  assert.equal(template.last_updated, "2019-10-25");
  assert.match(source, /^\\documentclass\{society\}\n% a & b/);
  assert.ok(readFileSync((await it.ok("pdf", ONE)).file, "latin1").startsWith("%PDF"));
  const made = changed(await it.ok("use", `https://www.overleaf.com/latex/templates/${ONE}`));
  assert.equal(made.name, "Conference Template");
  assert.equal(it.site.named("Conference Template").compiler, "xelatex");
  // Overleaf numbers a name that is taken; the output has the name it really got.
  assert.equal(changed(await it.ok("use", ONE)).name, "Conference Template (1)");
  assert.equal(changed(await it.ok("use", ONE, "--name", "Mine")).name, "Mine");
  await it.no("NOT_FOUND", "view", "nothing/zzzzzzzzzzzz");
});
