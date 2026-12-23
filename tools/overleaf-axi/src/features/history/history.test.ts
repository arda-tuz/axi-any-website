import assert from "node:assert/strict";
import { test } from "node:test";
import { readFileSync } from "node:fs";
import { bench, changed } from "../../../test/e2e/bench.ts";
import { ADA, unzip } from "../../../test/e2e/overleaf.ts";

const it = bench("history");
const intro = "chapters/intro.tex";

test("versions are listed page by page to the first one, and compared line by line and word by word", async () => {
  const { versions } = await it.ok("list", "Sample thesis");
  assert.deepEqual(versions.map((one: { version: number }) => one.version), [3, 2, 1]);
  assert.match(versions[1].what, /added data\.csv/);
  assert.equal(versions[1].by, "Ada Example <ada@example.org>");
  const last = await it.ok("diff", "Sample thesis");
  assert.match(last.text, /^\+We show nothing here\.$/m);
  assert.match(last.differs, /chapters\/intro\.tex/);
  const doc = it.site.at(it.thesis, intro);
  it.site.apply(doc, [{ p: (doc.text as string).indexOf("nothing"), d: "nothing" }, { p: (doc.text as string).indexOf("nothing"), i: "a lot" }]);
  it.site.commit(it.thesis, ADA);
  const words = await it.ok("diff", "Sample thesis", "--words");
  assert.match(words.text, /\[-nothing-\]\{\+a lot\+\}/);
  assert.match((await it.ok("diff", "Sample thesis", "4", "--from", "1", "--names")).differs, /data\.csv \(added\)/);
  await it.no("NOT_FOUND", "diff", "Sample thesis", "99");
});

test("an old file and an old project are read and saved as they were", async () => {
  assert.ok(!(await it.ok("read", "Sample thesis", intro, "2")).text.includes("nothing here"));
  const saved = await it.ok("download", "Sample thesis", "1");
  assert.ok(!("data.csv" in unzip(readFileSync(saved.file))));
  const picture = await it.ok("read", "Sample thesis", "figures/plot.png", "1", "--out", "old.png");
  assert.equal(readFileSync(picture.file)[0], 0x89);
});

test("a version gets a name and loses it", async () => {
  await it.ok("label", "Sample thesis", "handed in", "--version", "2");
  assert.deepEqual((await it.ok("labels", "Sample thesis")).labels.map((one: { name: string; version: number }) => [one.name, one.version]), [["handed in", 2]]);
  assert.equal((await it.ok("list", "Sample thesis")).versions.find((one: { version: number }) => one.version === 2).label, "handed in");
  assert.deepEqual(changed(await it.ok("unlabel", "Sample thesis", "handed in")), { label: "gone" });
  assert.equal(it.thesis.labels.length, 0);
});

test("a deleted file is listed and comes back; a file and a project go back to a version", async () => {
  it.site.drop(it.thesis, it.site.at(it.thesis, "refs.bib").id);
  it.site.commit(it.thesis, ADA);
  assert.deepEqual((await it.ok("deleted", "Sample thesis")).files.map((one: { path: string }) => one.path), ["refs.bib"]);
  await it.ok("restore-file", "Sample thesis", "refs.bib");
  assert.match(it.site.text(it.thesis, "refs.bib"), /knuth84/);
  // A file that is there needs the version it shall go back to.
  await it.no("VALIDATION_ERROR", "restore-file", "Sample thesis", intro);
  await it.ok("restore-file", "Sample thesis", intro, "--version", "2");
  assert.ok(!it.site.text(it.thesis, intro).includes("here."));
  assert.match(JSON.stringify(await it.ok("restore-project", "Sample thesis", "1")), /Undo/);
  assert.equal(it.site.find(it.thesis, "data.csv"), undefined);
  assert.deepEqual((await it.ok("list", "Sample thesis", "--limit", "3", "--fields", "how")).versions.map((one: { how: string }) => one.how), ["the project set back", "a file set back", "a file set back"]);
});
