import assert from "node:assert/strict";
import { test } from "node:test";
import { bench } from "../../../test/e2e/bench.ts";

const it = bench("learn");

test("the help is searched, and each hit names the page to read", async () => {
  const { pages } = await it.ok("search", "table");
  assert.deepEqual(pages.map((one: { read: string }) => one.read), ["latex/Tables", "latex/Tables", "how-to/Sharing_a_project"]);
  assert.equal(pages[0].says, "A table that is longer than a page & how to break it");
  assert.match(JSON.stringify(await it.ok("search", "nosuchword")), /0 places/);
});

test("Overleaf's key for the search may change: the tool takes the new one from the page", async () => {
  it.site.searchKey = "search-key-2";
  assert.equal((await it.ok("search", "colours")).pages.length, 1);
});

test("a page on LaTeX is read with its code, whole or one section", async () => {
  const page = await it.ok("read", "latex/Tables");
  assert.match(page.text, /There are two ways:/);
  assert.match(page.text, /\\begin\{tabular\}\{c c\}\n 1 & 2 \\\\\n\\end\{tabular\}/);
  assert.ok(!/Menu|Contents|\[edit\]/.test(page.text), page.text);
  const part = (await it.ok("read", "Tables", "--section", "multi-page")).text;
  assert.match(part, /longtable/);
  assert.ok(!part.includes("tabular}"));
  await it.no("NOT_FOUND", "read", "latex/Nothing");
});

test("a page on the editor moved to another host and is followed there, without its words to programs", async () => {
  for (const given of ["how-to/Sharing_a_project", "https://docs.overleaf.com/collaborating/sharing"]) {
    const { text } = await it.ok("read", given);
    assert.match(text, /Only the owner invites\./);
    assert.match(text, /Press \*{0,2}Share\*{0,2} & type an address/);
    assert.ok(!/Agent Instructions|llms\.txt|\{% /.test(text), text);
  }
  assert.ok(!(await it.ok("read", "how-to/Sharing_a_project", "--section", "by link")).text.includes("Press"));
  assert.ok(!(await it.ok("read", "https://docs.overleaf.com/collaborating/sharing#by-link")).text.includes("Press"));
  for (const depth of ["a", "a/b/c", "a/b/c/d", "a/b/c/d/e"]) assert.match((await it.ok("read", `https://docs.overleaf.com/${depth}`)).text, new RegExp(`At /${depth}\\.md`));
  await it.no("NOT_FOUND", "read", "https://docs.overleaf.com/a/b");
});
