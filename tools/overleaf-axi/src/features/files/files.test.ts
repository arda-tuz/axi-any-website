import assert from "node:assert/strict";
import { test } from "node:test";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { bench, changed } from "../../../test/e2e/bench.ts";

const it = bench("files");
const intro = "chapters/intro.tex";

test("the tree, a text as it is, a search over all files and the outline in reading order", async () => {
  const tree = await it.ok("tree", "Sample thesis");
  assert.deepEqual(tree.files.map((one: { path: string }) => one.path), ["chapters/", intro, "data.csv", "figures/", "figures/plot.png", "main.tex", "refs.bib"]);
  assert.equal(tree.files[5].kind, "text, the main file");
  assert.equal((await it.ok("tree", "Sample thesis", "chapters")).files.length, 1);
  // The channel sends bytes for signs: what comes out is what the author wrote.
  assert.equal((await it.ok("read", "Sample thesis", intro)).text.trimEnd(), it.site.text(it.thesis, intro).trimEnd());
  assert.match(await it.say("read", "Sample thesis", intro, "--lines", "2-2", "--numbers"), /\n2 {2}This is where we begin: ğüş – ∑\.\s*$/);
  assert.deepEqual((await it.ok("find", "Sample thesis", "WE SHOW")).lines.map((one: { place: string }) => one.place), [`${intro}:4`, "main.tex:7"]);
  assert.equal((await it.ok("find", "Sample thesis", "knuth\\d+", "--regex")).lines.length > 0, true);
  assert.deepEqual((await it.ok("outline", "Sample thesis")).parts.map((one: { title: string }) => one.title), ["Introduction", "Why {we} begin", "Results", "The \\emph{long} way"]);
  assert.match(JSON.stringify(await it.no("NOT_FOUND", "read", "Sample thesis", "intro.tex")), /chapters\/intro\.tex/);
});

test("an edit changes only its place, keeps comments on their words, and refuses to guess between two places", async () => {
  const doc = it.site.at(it.thesis, intro);
  const [comment] = doc.comments;
  assert.deepEqual(changed(await it.ok("edit", "Sample thesis", intro, "--old", "This is", "--new", "Şu – 'here' – is")), { "line 2": "Şu – 'here' – is" });
  assert.match(doc.text as string, /\nŞu – 'here' – is where we begin: ğüş – ∑\./);
  assert.equal((doc.text as string).slice(comment.op.p, comment.op.p + comment.op.c.length), "we begin");
  assert.match((await it.no("VALIDATION_ERROR", "edit", "Sample thesis", intro, "--old", "we", "--new", "WE")).error, /\d+ times/);
  await it.ok("edit", "Sample thesis", intro, "--old", "nothing", "--new", "something", "--line", "4");
  assert.equal((await it.ok("edit", "Sample thesis", intro, "--old", "e", "--new", "e", "--every")).outcome, "no-op");
  await it.no("NOT_FOUND", "edit", "Sample thesis", intro, "--old", "not there", "--new", "x");
  const shown = await it.ok("edit", "Sample thesis", intro, "--old", "something", "--new", "a lot", "--dry-run");
  assert.match(JSON.stringify(shown), /nothing was sent/);
  assert.ok((doc.text as string).includes("something"));
});

test("what stands in the old text and in the new one is not touched: its comments keep their words", async () => {
  const doc = it.site.put(it.thesis, "talk.tex", "Alpha beta gamma delta.\nSecond line here.\n");
  doc.comments.push({ id: "talk", op: { p: 6, c: "beta gamma", t: "talk" }, metadata: {} });
  await it.ok("edit", "Sample thesis", "talk.tex", "--old", "Alpha beta gamma delta", "--new", "An alpha, beta gamma and delta");
  assert.equal(doc.text, "An alpha, beta gamma and delta.\nSecond line here.\n");
  assert.deepEqual(doc.comments.at(-1).op, { ...doc.comments.at(-1).op, c: "beta gamma", p: 10 });
  // The same for a whole text.
  await it.ok("write", "Sample thesis", "talk.tex", "--text", "New first line.\nAn alpha, beta gamma and the delta.\nSecond line there.\n");
});

test("very many places go up as few, and the project stays whole", async () => {
  it.site.put(it.thesis, "many.tex", Array.from({ length: 12_000 }, (_, i) => `Row ${i} foo.`).join("\n"));
  assert.equal((await it.ok("edit", "Sample thesis", "many.tex", "--old", "foo", "--new", "bar", "--every")).outcome, "applied");
  assert.equal(it.site.text(it.thesis, "many.tex"), Array.from({ length: 12_000 }, (_, i) => `Row ${i} bar.`).join("\n"));
  assert.equal((await it.ok("find", "Sample thesis", "Row 11999 bar")).lines.length, 1);
  // Somebody types between two parts: what is counted in the old text is not sent any more, and the same command does the rest.
  const doc = it.site.at(it.thesis, "many.tex");
  const [apply, typed] = [it.site.apply.bind(it.site), { p: 0, i: "typed\n" }];
  let calls = 0;
  it.site.apply = (node, op) => {
    if ((calls += 1) === 2) apply(doc, [typed]);
    return apply(node, op);
  };
  await it.world.run(["files", "edit", "Sample thesis", "many.tex", "--old", "bar", "--new", "foo", "--every"], { cwd: it.world.work });
  it.site.apply = apply;
  await it.ok("edit", "Sample thesis", "many.tex", "--old", "bar", "--new", "foo", "--every");
  assert.equal(it.site.text(it.thesis, "many.tex"), `typed\n${Array.from({ length: 12_000 }, (_, i) => `Row ${i} foo.`).join("\n")}`);
});

test("a move onto a file that is there changes nothing, and what an upload replaced is said", async () => {
  it.site.put(it.thesis, "from/a.txt", "one");
  it.site.put(it.thesis, "to/b.txt", "two");
  const before = it.site.at(it.thesis, "from/a.txt").id;
  assert.match((await it.no("VALIDATION_ERROR", "move", "Sample thesis", "from/a.txt", "to/b.txt")).error, /to\/b\.txt is there already/);
  assert.equal(it.site.at(it.thesis, "from/a.txt").id, before);
  writeFileSync(join(it.world.work, "b.txt"), "three");
  assert.match(JSON.stringify(await it.ok("upload", "Sample thesis", "b.txt", "--as", "refs.bib")), /replaced the one that was there/);
  assert.doesNotMatch(JSON.stringify(await it.ok("upload", "Sample thesis", "b.txt", "--as", "to/c.txt")), /replaced/);
  assert.match(changed(await it.ok("write", "Sample thesis", "refs.bib", "--text", "four")).replaced, /was there/);
  assert.equal(changed(await it.ok("write", "Sample thesis", "to/d.txt", "--text", "x")).replaced, undefined);
});

test("a whole text is written as the smallest change, a new one with its folders, and what Overleaf cannot edit is said", async () => {
  const doc = it.site.at(it.thesis, intro);
  writeFileSync(join(it.world.work, "intro.tex"), `% first line\n${doc.text}`);
  await it.ok("write", "Sample thesis", intro, "--text-file", "intro.tex");
  assert.ok((doc.text as string).startsWith("% first line\n"));
  assert.equal((doc.text as string).slice(doc.comments[0].op.p).startsWith("we begin"), true);
  await it.ok("write", "Sample thesis", "parts/two/new.tex", "--text", "hello");
  assert.equal(it.site.text(it.thesis, "parts/two/new.tex"), "hello");
  // Overleaf keeps a text with an emoji as a file that nobody can edit there: the output says so; the live edit refuses it.
  assert.match(changed(await it.ok("write", "Sample thesis", "smile.tex", "--text", "a smile 😀")).kind, /not editable in Overleaf: the text holds '😀'/);
  await it.no("VALIDATION_ERROR", "edit", "Sample thesis", intro, "--old", "first", "--new", "😀");
});

test("files and folders of this computer go up, move, get a new name, come down and are deleted", async () => {
  mkdirSync(join(it.world.work, "results", "deep"), { recursive: true });
  writeFileSync(join(it.world.work, "results", "a.txt"), "A");
  writeFileSync(join(it.world.work, "results", "deep", "b.png"), Buffer.from([137, 80, 0, 255]));
  await it.ok("upload", "Sample thesis", "results");
  assert.equal(it.site.text(it.thesis, "results/a.txt"), "A");
  assert.deepEqual([...it.site.content(it.site.at(it.thesis, "results/deep/b.png"))], [137, 80, 0, 255]);
  await it.ok("upload", "Sample thesis", "results/a.txt", "--as", "notes/renamed.txt");
  assert.equal(it.site.text(it.thesis, "notes/renamed.txt"), "A");
  await it.ok("move", "Sample thesis", "results/deep/b.png", "notes/c.png");
  assert.ok(it.site.find(it.thesis, "notes/c.png"));
  await it.ok("mkdir", "Sample thesis", "empty/inside");
  assert.equal(it.site.at(it.thesis, "empty/inside").kind, "folder");
  const saved = await it.ok("download", "Sample thesis", "notes", "--out", "down");
  assert.equal(saved.files.length, 2);
  assert.deepEqual([...readFileSync(saved.files.find((one: { path: string }) => one.path.endsWith("c.png")).file)], [137, 80, 0, 255]);
  assert.match(JSON.stringify(await it.ok("delete", "Sample thesis", "results", "notes", "empty")), /history deleted/);
  assert.equal(it.site.find(it.thesis, "results/a.txt"), undefined);
});

test("a file taken from an address, another project or its compile can be fetched again", async () => {
  await it.ok("link", "Sample thesis", "far.txt", "--url", "https://data.example.org/far.txt");
  const first = String(it.site.content(it.site.at(it.thesis, "far.txt")));
  assert.match(first, /fetched from https:\/\/data/);
  await it.ok("refresh", "Sample thesis", "far.txt");
  assert.notEqual(String(it.site.content(it.site.at(it.thesis, "far.txt"))), first);
  await it.ok("link", "Sample thesis", "other.tex", "--from", "Group report", "--file", "main.tex");
  assert.equal(it.sent("file-link").provider, "project_file");
  await it.ok("link", "Sample thesis", "figures/other.pdf", "--from", "Group report", "--output", "output.pdf");
  assert.ok(String(it.site.content(it.site.at(it.thesis, "figures/other.pdf"))).startsWith("%PDF"));
  await it.no("VALIDATION_ERROR", "refresh", "Sample thesis", "main.tex");
  await it.no("VALIDATION_ERROR", "link", "Sample thesis", "x.txt");
});

test("a project that somebody else changed since the last look is read again, not guessed", async () => {
  await it.ok("read", "Sample thesis", "main.tex");
  // Behind the tool's back: the file it knows by its id is another one now.
  it.site.drop(it.thesis, it.site.at(it.thesis, "main.tex").id);
  it.site.put(it.thesis, "main.tex", "a new file of the same name\n");
  assert.match((await it.ok("read", "Sample thesis", "main.tex")).text, /a new file/);
  await it.no("FORBIDDEN", "write", "Lecture notes", "main.tex", "--text", "mine now");
});
