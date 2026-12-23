import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { openTool, type Tool } from "../../../test/e2e/harness.ts";

let it: Tool;
before(async () => void (it = await openTool()));
after(() => it.close());

const DRAFT = "0a1b2c3d4e5f";

test("the own stories by state", async () => {
  assert.equal((await it.hands("write")).page, "https://medium.com/me/stories");
  for (const [tab, path] of [["scheduled", "?tab=posts-scheduled&view=table"], ["published", "?tab=posts-published"], ["unlisted", "?tab=posts-unlisted"], ["submissions", "?tab=submissions-outbox"]] as const) assert.equal((await it.hands("write", "list", "--tab", tab)).page, `https://medium.com/me/stories${path}`);
});

test("Markdown arrives in the editor as Medium formats it", async () => {
  const file = join(mkdtempSync(join(tmpdir(), "medium-")), "story.md");
  writeFileSync(file, "# Why\n\nBasil and **mint**, *fresh*, see [the guide](https://herbs.example/g?a=1&b=2).\n\n- Light\n- Water\n\n> Slowly\n\n```\nif (a < b) water()\n```\n");
  const made = await it.hands("write", "new", "--title", "Herbs & co", "--text-file", file);
  assert.equal(made.page, "https://medium.com/new-story");
  for (const piece of ["Herbs &amp; co", "<strong>mint</strong>", "<em>fresh</em>", "https://herbs.example/g?a=1&amp;b=2", "<li>Light</li>", "<blockquote>", "a &lt; b"]) assert.ok(made.calls.includes(piece), `${piece} in ${made.calls}`);
  const edit = await it.hands("write", "edit", DRAFT, "--title", "Herbs", "--text", "Basil");
  assert.equal(edit.page, `https://medium.com/p/${DRAFT}/edit`);
  assert.match(edit.calls, /Saved/);
  assert.match(await it.no("write", "new", "--text", "Basil"), /--title/);
  assert.match(await it.no("write", "new", "--title", " ", "--text", "Basil"), /the title is empty/);
});

test("a text that replaces another one is looked at as a whole afterwards", async () => {
  const { calls } = await it.hands("write", "edit", DRAFT, "--title", "Herbs", "--text", "Basil");
  assert.match(calls, /selectAll[\s\S]*keyup[\s\S]*the editor holds another text/);
});

test("what Medium has no form for is said, and nothing falls apart", async () => {
  const md = "| Herb | Pots |\n|---|--:|\n| Mint | 3 |\n| Rosemary | 12 |\n\n- Light\n  - Sun\n- Water\n\n![A pot](https://herbs.example/pot.png)\n\n```\na\n\nb\n```\n\n(c) Ann";
  const { calls, answer } = await it.hands("write", "new", "--title", "Herbs", "--text", md);
  assert.deepEqual(answer.changed.map((line: string) => line.split(":")[0]), ["a table becomes lines of code with aligned columns", "a list inside a list becomes one flat list", "the words in `![...]` are not taken over"]);
  assert.ok(calls.includes("<pre>Herb      Pots\\n--------  ----\\nMint      3\\nRosemary  12</pre>"), calls);
  for (const piece of ["<ul><li>Light</li><li>Sun</li><li>Water</li></ul>", '<img src="https://herbs.example/pot.png" alt="A pot">', "<pre>a\\n \\nb</pre>", "© Ann"]) assert.ok(calls.includes(piece), `${piece} in ${calls}`);
  assert.equal((await it.hands("write", "new", "--title", "Herbs", "--text", "Plain")).answer.changed, undefined);
  assert.match(await it.no("write", "new", "--title", "Herbs", "--text", "![pot](./pot.png)"), /no address on the web/);
});

test("publishing takes topics and can stay quiet", async () => {
  const loud = await it.hands("write", "publish", DRAFT);
  assert.match(loud.answer.target, /with an e-mail to the subscribers/);
  const quiet = await it.hands("write", "publish", DRAFT, "--topic", "writing,indoor herbs", "--quiet");
  assert.doesNotMatch(quiet.answer.target, /e-mail/);
  assert.match(quiet.calls, /writing[\s\S]*indoor[\s\S]*Notify your subscribers[\s\S]*Publish/);
  assert.match(await it.no("write", "publish", DRAFT, "--topic", "a,b,c,d,e,f"), /up to five/);
});

test("a time to publish is checked and spelled out", async () => {
  const later = await it.hands("write", "schedule", DRAFT, "--at", "2030-01-07 09:05");
  assert.match(later.answer.steps.join("\n"), /01\/2030[\s\S]*press 7, then 09 in the left column and 05[\s\S]*1\/7\/2030/);
  assert.match(await it.no("write", "schedule", DRAFT, "--at", "tomorrow"), /is no time/);
  assert.match(await it.no("write", "schedule", DRAFT, "--at", "2020-01-01 10:00"), /is over already/);
  for (const at of ["2030-02-30 10:00", "2030-13-01 10:00", "2030-01-01 25:00"]) assert.match(await it.no("write", "schedule", DRAFT, "--at", at), /not in the calendar/, at);
  // The same choices as for publishing now: Medium has the mail to the subscribers ticked.
  assert.match(later.answer.target, /with an e-mail to the subscribers/);
  const quiet = await it.hands("write", "schedule", DRAFT, "--at", "2030-01-07 09:05", "--quiet", "--topic", "herbs");
  assert.doesNotMatch(quiet.answer.target, /e-mail/);
  assert.match(quiet.calls, /herbs[\s\S]*Notify your subscribers[\s\S]*Schedule for later/);
});

test("a draft and a published story are deleted in their own places", async () => {
  assert.equal((await it.hands("write", "delete", DRAFT)).page, "https://medium.com/me/stories");
  assert.equal((await it.hands("write", "delete", DRAFT, "--published")).page, `https://medium.com/p/${DRAFT}`);
});

test("a draft from another site", async () => {
  assert.match((await it.hands("write", "import", "https://herbs.example/basil?a=1&b=2")).calls, /basil\?a=1&amp;b=2/);
  assert.match(await it.no("write", "import", "basil"), /is no address/);
});

test("the numbers of the own stories", async () => {
  assert.equal((await it.hands("write", "stats")).page, "https://medium.com/me/stats");
  assert.equal((await it.hands("write", "stats", "--audience")).page, "https://medium.com/me/audience");
});
