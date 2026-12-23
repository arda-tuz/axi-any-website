import assert from "node:assert/strict";
import { test } from "node:test";
import { bench, changed } from "../../../test/e2e/bench.ts";

const it = bench("refs");
const bib = (): string => it.site.text(it.thesis, "refs.bib");

test("the bibliography is read to its last page, searched, and shown as BibTeX", async () => {
  const { entries } = await it.ok("list", "Sample thesis");
  assert.deepEqual(entries.map((one: { key: string }) => one.key), ["knuth84", "shannon48"]);
  assert.equal(entries[0].title, "The TeXbook");
  assert.deepEqual((await it.ok("list", "Sample thesis", "--search", "shannon")).entries.map((one: { key: string }) => one.key), ["shannon48"]);
  assert.match((await it.ok("view", "Sample thesis", "shannon48")).text, /journal = \{Bell System/);
});

test("entries are added as BibTeX or from the library; a key that is there already is named, not said to be added", async () => {
  // Overleaf's answer to a key that is taken looks like success, and nothing is written.
  const some = await it.ok("add", "Sample thesis", "--bibtex", "@misc{fresh, title={Fresh}}\n@book{knuth84, title={Another}}\n@misc{fresh, title={Twice}}");
  assert.equal(changed(some).keys, "fresh");
  assert.match(some.result, /added 1 entry, left 2 keys that are there already: knuth84 \(refs\.bib\), fresh \(twice/);
  // A key of another .bib file of the project would be added a second time.
  it.site.put(it.thesis, "more.bib", "@misc{elsewhere,\n  title = {There}\n}\n");
  const none = await it.ok("add", "Sample thesis", "--bibtex", "@misc{elsewhere, title={Again}}");
  assert.equal(none.outcome, "no-op");
  assert.match(none.result, /elsewhere \(more\.bib\)/);
  assert.ok(!bib().includes("Another") && !bib().includes("Twice") && !bib().includes("Again"));
  assert.equal(changed(await it.ok("add", "Sample thesis", "--library", "turing50,hopper52")).keys, "turing50, hopper52");
  assert.match(bib(), /@article\{turing50,\n {2}title = \{Computing/);
  await it.no("VALIDATION_ERROR", "add", "Sample thesis");
});

test("abbreviations of a .bib text are written out, and a preamble that goes nowhere is named", async () => {
  const text = '@string{ieee = "IEEE Trans."}\n@STRING(x = 1)\n@string{long = ieee # " on Software"}\n@preamble{"\\newcommand{\\x}{y}"}\n@article{abbr,\n  title = {About ieee},\n  journal = IEEE,\n  series = long # {, part 2},\n  month = nov\n}';
  const answer = await it.ok("add", "Sample thesis", "--bibtex", text);
  assert.match(JSON.stringify(answer.help), /@preamble was not added/);
  assert.match(bib(), /@article\{abbr,\n {2}title = \{About ieee\},\n {2}journal = \{IEEE Trans\.\},\n {2}series = \{IEEE Trans\. on Software\} # \{, part 2\},\n {2}month = nov\n\}/);
});

test("an edit changes the named fields alone and leaves the rest of the entry as its author wrote it", async () => {
  assert.deepEqual(changed(await it.ok("edit", "Sample thesis", "knuth84", "--set", "year=1986", "--set", "publisher=Addison-Wesley")), { year: "1986", publisher: "Addison-Wesley" });
  // No braces around a macro, no other order, no lost capital braces.
  assert.match(bib(), /title = \{The \{TeX\}book\},\n {2}author = \{Donald E\. Knuth\},[\s\S]*month = oct/);
  await it.ok("edit", "Sample thesis", "knuth84", "--unset", "month", "--key", "knuth86");
  assert.match(bib(), /@book\{knuth86,/);
  assert.ok(!bib().includes("month = oct"));
  await it.no("NOT_FOUND", "edit", "Sample thesis", "nobody99", "--set", "year=1");
});

test("what was changed a moment ago is there at once, although Overleaf's index follows later", async () => {
  await it.ok("add", "Sample thesis", "--bibtex", "@misc{late,\n  title={Late},\n  month = oct\n}");
  it.site.late.add("late");
  assert.ok(!(await it.ok("list", "Sample thesis")).entries.some((one: { key: string }) => one.key === "late"));
  assert.match((await it.ok("view", "Sample thesis", "late")).text, /month = oct/);
  assert.deepEqual(changed(await it.ok("delete", "Sample thesis", "late")), { late: "gone" });
  assert.ok(!bib().includes("late"));
});

test("entries are deleted, and DOIs that are there already are told apart", async () => {
  assert.deepEqual(changed(await it.ok("delete", "Sample thesis", "shannon48")), { shannon48: "gone" });
  assert.ok(!bib().includes("shannon48"));
  await it.ok("add", "Sample thesis", "--bibtex", "@misc{d, doi={10.1000/ABC}}");
  assert.deepEqual((await it.ok("has", "Sample thesis", "https://doi.org/10.1000/abc", "10.1/none")).dois.map((one: { there: string }) => one.there), ["yes", "no"]);
});
