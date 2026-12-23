import assert from "node:assert/strict";
import { test } from "node:test";
import { existsSync, readFileSync } from "node:fs";
import { bench } from "../../../test/e2e/bench.ts";
import { unzip } from "../../../test/e2e/overleaf.ts";

const it = bench("compile");

test("a compile says how many pages came out, what is wrong and in which line of which file", async () => {
  const good = await it.ok("run", "Sample thesis");
  assert.equal(good.result, "compiled");
  assert.equal(good.pages, 3);
  const intro = it.site.at(it.thesis, "chapters/intro.tex");
  const before = intro.text as string;
  it.site.apply(intro, [{ p: before.length, i: "\\wrongcommand here\nsee \\ref{nowhere}\n" }]);
  const bad = await it.ok("run", "Sample thesis");
  assert.match(bad.errors[0].place, /^chapters\/intro\.tex:5$/);
  assert.match(bad.errors[0].what, /Undefined control sequence/);
  assert.match(JSON.stringify(bad.warnings), /chapters\/intro\.tex:6.*nowhere/);
  it.site.apply(intro, [{ p: before.length, d: (intro.text as string).slice(before.length) }]);
  await it.ok("run", "Sample thesis", "--draft", "--file", "chapters/intro.tex");
  assert.equal(it.sent("compile").draft, true);
  assert.equal(it.sent("compile").rootResourcePath, "chapters/intro.tex");
});

test("the PDF is saved, drawn as pictures and read as text; the last compile is used again when asked", async () => {
  const pdf = await it.ok("pdf", "Sample thesis", "--out", "thesis.pdf");
  assert.ok(readFileSync(pdf.file).subarray(0, 4).equals(Buffer.from("%PDF")));
  const count = it.world.fake.sent("compile").length;
  const text = await it.ok("text", "Sample thesis", "--last", "--pages", "2-3");
  assert.match(text.text, /^--- page 2\nChapter one begins\n--- page 3/);
  const look = await it.ok("look", "Sample thesis", "--last");
  assert.ok(look.sheets.every((file: string) => existsSync(file)));
  assert.match((await it.no("VALIDATION_ERROR", "look", "Sample thesis", "--last", "--pages", "9")).error, /no page 9: it has \d+ page/);
  await it.ok("log", "Sample thesis", "--last");
  assert.equal(it.world.fake.sent("compile").length, count, "--last compiled again");
  await it.no("VALIDATION_ERROR", "text", "Sample thesis", "--last", "--pages", "x");
});

test("every file a compile makes can be had, one by one, by its ending or all in a zip", async () => {
  assert.ok((await it.ok("outputs", "Sample thesis")).files.some((one: { file: string }) => one.file === "output.bbl"));
  assert.match((await it.ok("output", "Sample thesis", "bbl", "--last", "--out", "main.bbl")).file, /main\.bbl$/);
  assert.ok("output.pdf" in unzip(readFileSync((await it.ok("output", "Sample thesis", "all", "--last")).file)));
  assert.match(JSON.stringify(await it.no("NOT_FOUND", "output", "Sample thesis", "zzz", "--last")), /output\.log/);
});

test("a line of the source finds its place on the page and a place its line", async () => {
  await it.ok("run", "Sample thesis");
  const { places } = await it.ok("where", "Sample thesis", "chapters/intro.tex", "2");
  assert.deepEqual(places, [{ page: 2, from_left: 85, from_top: 93, width: 442, height: 36 }]);
  assert.match((await it.ok("where", "Sample thesis", "chapters/intro.tex", "1")).places, /^0 places/);
  assert.deepEqual((await it.ok("source", "Sample thesis", "2")).source, [{ file: "chapters/intro.tex", line: 2 }]);
  assert.match((await it.ok("source", "Sample thesis", "9")).source, /^0 lines/);
});

test("a project is turned into Word, Markdown and HTML, and a compile is stopped or cleared", async () => {
  for (const format of ["docx", "markdown", "html"]) assert.match(readFileSync((await it.ok("export", "Sample thesis", format)).file, "utf8"), new RegExp(`converted to ${format}`));
  await it.no("VALIDATION_ERROR", "export", "Sample thesis", "odt");
  await it.ok("stop", "Sample thesis");
  await it.ok("clear", "Sample thesis");
  assert.equal(it.world.fake.sent("output-clear").at(-1)?.query.clsiserverid, "clsi-7");
});
