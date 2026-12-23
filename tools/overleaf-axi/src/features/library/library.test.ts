import assert from "node:assert/strict";
import { test } from "node:test";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { bench, changed } from "../../../test/e2e/bench.ts";

const it = bench("library");
const keys = (answer: { entries: Array<{ key: string }> }): string[] => answer.entries.map((one) => one.key);

test("the library is read to its last page, searched, and shown as BibTeX", async () => {
  assert.deepEqual(keys(await it.ok("list")), ["lamport94", "turing50", "hopper52"]);
  assert.deepEqual(keys(await it.ok("list", "--search", "mind")), ["turing50"]);
  assert.match((await it.ok("view", "lamport94")).text, /@book\{lamport94,\n {2}title = \{\{LaTeX\}: A Document/);
  assert.match(JSON.stringify(await it.no("NOT_FOUND", "view", "lamport")), /lamport94/);
});

test("entries come from text or a file, change, go to the trash, come back and go for good", async () => {
  await it.ok("add", "--bibtex", '@book{knuth84, title = "The {TeX}book", author = {Donald E. Knuth}, year = 1984}');
  assert.deepEqual(it.sent("lib-add").entries[0].fields[0], { name: "title", editableValue: "The {TeX}book" });
  writeFileSync(join(it.world.work, "two.bib"), "@misc{one,\n title={One}}\n% a note\n@misc{two, title={Two, with {a comma}, and more}}\n");
  await it.ok("add", "--from", "two.bib");
  assert.equal(it.site.library.at(-1).fields[0].editableValue, "Two, with {a comma}, and more");
  assert.deepEqual(changed(await it.ok("edit", "knuth84", "--set", "year=1985", "--set", "publisher=AW", "--unset", "author")), { year: "1985", publisher: "AW", author: "-" });
  await it.ok("delete", "one", "two");
  assert.deepEqual(keys(await it.ok("list", "--trash")), ["old60", "one", "two"]);
  await it.ok("restore", "one");
  await it.ok("delete", "one", "two", "--forever");
  assert.deepEqual(it.site.trash.map((one) => one.key), ["old60"]);
  await it.no("VALIDATION_ERROR", "add");
});

test("the library is saved as a .bib file, all of it or some entries", async () => {
  assert.match(readFileSync((await it.ok("download", "turing50", "--out", "some.bib")).file, "utf8"), /^@article\{turing50\}\n$/);
});
