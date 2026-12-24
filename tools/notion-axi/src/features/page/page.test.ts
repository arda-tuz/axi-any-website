import assert from "node:assert/strict";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { bench, changed } from "./bench.ts";
import { bare, EMPTY, GARDEN, idOf, LONG_PAGE, ME, MINT, PLAN, PLAN_TEXT, SPACE, TASKS, TASKS_SOURCE, TEAM } from "./fake.ts";

/* eslint-disable @typescript-eslint/no-explicit-any */
const it = bench("page");
const temp = (name: string): string => join(it.world.home, name);

test("a page in one command: place, look, content as Notion writes it", async () => {
  const page = await it.ok("page", PLAN);
  assert.equal(page.view, "page 'Plan'");
  assert.equal(page.in, "top level / Garden");
  assert.equal(page.icon, "🌿");
  assert.equal(page.state, "serif font, full width");
  assert.equal(page.edited, "2026-05-20 12:02 UTC");
  assert.equal(page.content, PLAN_TEXT);
  assert.ok(!("properties" in page));
  assert.match(JSON.stringify(page.actions), /page edit 0a0a/);
  // The same by its link and by its title.
  assert.equal((await it.ok("page", `https://app.notion.com/p/Plan-${bare(PLAN)}?pvs=4`)).content, PLAN_TEXT);
  assert.equal((await it.ok("page", "get", "plan")).content, PLAN_TEXT);
  assert.equal((await it.ok("page", EMPTY)).content, "(the page is empty)");
  assert.match(JSON.stringify(await it.no("NOT_FOUND", "page", idOf(999))), /find page/);
});

test("a row: its properties, the empty ones only when asked for", async () => {
  const row = await it.ok("page", MINT);
  assert.equal(row.in, "top level / Garden / Tasks");
  assert.deepEqual(row.properties, { Status: "Open", Litres: "3", Note: "a < b & c" });
  assert.equal(row.content, "Row body");
  const only = await it.ok("page", MINT, "--props");
  assert.ok(!("content" in only));
  assert.equal(only.created, "2026-05-20 12:00 UTC");
});

test("a text property that Notion cuts is read to its end", async () => {
  const mint = it.shelf.of(MINT);
  const old = mint.props.Note;
  mint.more.long_note = Array.from({ length: 30 }, (_, i) => `piece${i + 1} `);
  mint.props.Note = { ...old, rich_text: mint.more.long_note.slice(0, 25).map((text: string) => ({ type: "text", text: { content: text }, plain_text: text })) };
  assert.match((await it.ok("page", MINT, "--props")).properties.Note, /^piece1 .*piece30 ?$/);
  mint.props.Note = old;
});

test("a part of a page: outline, a section, two sections of one name, a file", async () => {
  const outline = await it.ok("page", PLAN, "--outline");
  // The line in the code block is no heading.
  assert.deepEqual(outline.outline.split("\n").map((line: string) => line.trim()), ["## Next steps", "### Notes", "## Ideas", "## Ideas"]);
  const steps = await it.ok("page", PLAN, "--section", "next steps");
  assert.match(steps.content, /^## Next steps\n[^]*echo "<tag> & more"\n```$/);
  assert.ok(!steps.content.includes("Ideas"));
  const ideas = await it.ok("page", PLAN, "--section", "Ideas");
  assert.match(ideas.content, /First[^]*Second/);
  assert.match(ideas.sections, /^2 headings/);
  assert.match(JSON.stringify(await it.no("NOT_FOUND", "page", PLAN, "--section", "Weather")), /## Next steps/);
  const file = temp("plan.md");
  const saved = await it.ok("page", PLAN, "--out", file);
  assert.deepEqual([saved.characters, readFileSync(file, "utf8")], [PLAN_TEXT.length, PLAN_TEXT]);
});

test("a long page is cut at a line, says so, and names what is below", async () => {
  const all = it.shelf.of(LONG_PAGE).md;
  const cut = await it.ok("page", LONG_PAGE);
  assert.ok(cut.content.length <= 24_000 && all.startsWith(cut.content));
  assert.match(cut.shown, new RegExp(`the first ${cut.content.length} of ${all.length} characters`));
  assert.match(cut.below, /Part 60/);
  assert.equal((await it.ok("page", LONG_PAGE, "--full")).content, all);
});

test("discussions come with the page when asked for", async () => {
  assert.match((await it.ok("page", PLAN, "--comments")).comments, /Ann Herb: is it enough\?/);
  assert.equal((await it.ok("page", EMPTY, "--comments")).comments, "none");
});

test("several pages at once; one that cannot be read does not cost the others", async () => {
  const { pages } = await it.ok("page", "get", PLAN, idOf(999), MINT);
  assert.deepEqual(pages.map((one: any) => one.view ?? "none"), ["page 'Plan'", "none", "page 'Water mint'"]);
  assert.match(pages[1].not_read, /Could not find/);
  await it.no("NOT_FOUND", "page", "get", idOf(998), idOf(999));
});

test("a link to a database gives its properties and views, and the command for the rows", async () => {
  const base = await it.ok("page", TASKS);
  assert.equal(base.view, "database 'Tasks'");
  assert.deepEqual(base.sources[0].properties, { Name: "title", Status: "select: Open, Done", Litres: "number" });
  assert.deepEqual(base.views, [{ id: bare(idOf(40)), name: "All tasks", type: "table" }]);
  assert.match(JSON.stringify(base.actions), /db query/);
  assert.equal((await it.ok("page", `collection://${TASKS_SOURCE}`)).properties.Litres, "number");
});

test("make a page: below a page, as a row, in the private pages, from a template", async () => {
  const made = await it.ok("page", "create", "Seeds & <pots>", "--in", GARDEN, "--text", "# First\\n\\n- a", "--icon", "pizza:blue", "--cover", "https://example.com/c.png", "--at", "start");
  assert.equal(made.outcome, "applied");
  // The heading at the top is kept.
  const page = await it.ok("page", changed(made).id);
  assert.deepEqual([page.view, page.content, page.icon, page.in], ["page 'Seeds & <pots>'", "# First\n\n- a", "pizza:blue", "top level / Garden"]);
  assert.deepEqual(it.sent("create").position, { type: "page_start" });
  const row = await it.ok("page", "create", "Buy pots", "--in", "Tasks", "--set", "Status=Done", "--set", "Litres=12.5", "--set", "Note=x = y", "--silent");
  assert.deepEqual((await it.ok("page", changed(row).id)).properties, { Status: "Done", Litres: "12.5", Note: "x = y" });
  assert.deepEqual(it.sent("create").notifications, { mode: "silent" });
  await it.ok("page", "create", "Alone", "--template", PLAN);
  assert.deepEqual([it.sent("create").parent.type, it.sent("create").template.template_id], ["workspace", PLAN]);
  assert.match(JSON.stringify(await it.no("VALIDATION_ERROR", "page", "create", "x", "--in", TASKS, "--set", "Colour=red")), /Status \(select\)/);
  await it.no("VALIDATION_ERROR", "page", "create", "x", "--in", GARDEN, "--set", "Status=Done");
  await it.no("VALIDATION_ERROR", "page", "create");
  const dry = await it.ok("page", "create", "x", "--in", GARDEN, "--dry-run");
  assert.match(dry.target, /page 'Garden'/);
});

test("make pages where only the MCP server can: teamspace, memory, draft, beside a text, full width, a template, a skill", async () => {
  await it.ok("page", "create", "Rules", "--in", TEAM);
  assert.deepEqual(it.sent("create-pages").parent, { teamspace_id: TEAM });
  await it.ok("page", "create", "I like mint", "--in", "memory");
  assert.equal(it.sent("create-pages").parent, "memory");
  await it.ok("page", "create", "Rough", "--in", "draft");
  assert.equal(it.sent("create-pages").creation_mode, "draft");
  await it.ok("page", "create", "Beside", "--in", PLAN, "--after", "## Next steps", "--full-width", "--skill", "--icon", "pizza:blue");
  const beside = it.sent("create-pages");
  assert.deepEqual([beside.position, beside.pages[0].full_width, beside.pages[0].is_skill, beside.pages[0].icon], [{ type: "after_content", anchor: "## Next steps" }, true, true, "icons/pizza_blue"]);
  await it.ok("page", "create", "Weekly", "--in", TASKS, "--as-template", "--set", "Status=Open");
  assert.deepEqual([it.sent("create-pages").pages[0].as_template, it.sent("create-pages").pages[0].properties], [true, { Name: "Weekly", Status: "Open" }]);
});

test("many pages from a file, waited for when Notion makes them in the background", async () => {
  const file = temp("pages.json");
  writeFileSync(file, JSON.stringify([{ title: "One", content: "a", properties: { Status: "Done", Litres: 4 } }, { title: "Two" }]));
  const two = await it.ok("page", "create", "--pages", file, "--in", TASKS);
  assert.deepEqual(two.changed.map((row: any) => row.what), ["1. One", "2. Two"]);
  assert.deepEqual(it.sent("create-pages").pages[0].properties, { Name: "One", Status: "Done", Litres: 4 });
  writeFileSync(file, JSON.stringify(Array.from({ length: 12 }, (_, i) => ({ title: `T${i + 1}` }))));
  const many = await it.ok("page", "create", "--pages", file, "--in", GARDEN);
  assert.equal(it.sent("create-pages").allow_async, true);
  assert.equal(many.changed.length, 12);
  assert.equal(many.changed[11].what, "12. T12");
  writeFileSync(file, JSON.stringify(Array.from({ length: 101 }, (_, i) => ({ title: `H${i + 1}` }))));
  const parts = await it.ok("page", "create", "--pages", file, "--in", GARDEN);
  assert.equal(new Set(parts.changed.map((row: any) => row.after)).size, 101);
  writeFileSync(file, "{ no");
  await it.no("VALIDATION_ERROR", "page", "create", "--pages", file);
});

test("change words, tick a to-do, add at a place", async () => {
  const before = it.shelf.of(PLAN).md;
  const words = await it.ok("page", "edit", PLAN, "--replace", "< 2 litres", "--with", "< 3 litres", "--replace", "First", "--with", "");
  assert.match(changed(words)["place 1"], /need < 3 litres/);
  assert.equal(changed(words)["place 2"], "taken out");
  // Two to-dos begin alike: Notion says so, and the whole line settles it.
  assert.match((await it.no("NOTION_ERROR", "page", "edit", PLAN, "--check", "Buy mint")).error, /^Notion refused .*: 2 places of the page have '- \[ \] Buy mint'$/);
  assert.match(JSON.stringify(await it.no("NOTION_ERROR", "page", "edit", PLAN, "--replace", "nowhere", "--with", "x")), /the page has no 'nowhere'.*page get/);
  // A dry run looks too, before it calls the change possible.
  await it.no("NOT_FOUND", "page", "edit", PLAN, "--replace", "nowhere", "--with", "x", "--dry-run");
  await it.no("VALIDATION_ERROR", "page", "edit", PLAN, "--check", "Buy mint", "--dry-run");
  await it.ok("page", "edit", PLAN, "--check", "Buy mint seeds", "--uncheck", "Water sage");
  assert.match(it.shelf.of(PLAN).md, /- \[ \] Buy mint\n- \[x\] Buy mint seeds\n- \[ \] Water sage/);
  const added = await it.ok("page", "edit", PLAN, "--text", "- Call Ann\\n- <b>Now</b>", "--after", "## Next steps");
  assert.equal(changed(added).added, "- Call Ann");
  assert.match(it.shelf.of(PLAN).md, /## Next steps\n- Call Ann\n- <b>Now<\/b>\n/);
  await it.ok("page", "edit", PLAN, "--prepend", "Top");
  // `--diff` has nothing to read before the change, and says so with a dash.
  // A formula alone on a line gets the form Notion takes, and the answer shows the line that was added.
  assert.equal(changed(await it.ok("page", "edit", PLAN, "--append", "$$a^2$$")).added, "a^2");
  assert.deepEqual((await it.ok("page", "edit", PLAN, "--append", "End", "--diff")).changed[0], { what: "added", before: "-", after: "End" });
  assert.match(it.shelf.of(PLAN).md, /^Top\n[^]*\nEnd$/);
  // Both in one call, in this order.
  await it.ok("page", "edit", PLAN, "--replace", "Top", "--with", "Head", "--text", "Above ideas", "--before", "## Ideas");
  assert.match(it.shelf.of(PLAN).md, /^Head[^]*Above ideas\n## Ideas/);
  assert.match((await it.no("NOTION_ERROR", "page", "edit", PLAN, "--replace", "nowhere", "--with", "x")).error, /the page has no/);
  await it.ok("page", "edit", PLAN, "--replace", "## Ideas", "--with", "## Thoughts", "--all");
  assert.ok(!it.shelf.of(PLAN).md.includes("## Ideas"));
  await it.no("VALIDATION_ERROR", "page", "edit", PLAN, "--replace", "a");
  await it.no("VALIDATION_ERROR", "page", "edit", PLAN);
  await it.no("VALIDATION_ERROR", "page", "edit", PLAN, "--append", "x", "--prepend", "y");
  it.shelf.of(PLAN).md = before;
});

test("all of the content anew; child pages go only when that is said", async () => {
  const before = it.shelf.of(GARDEN).md;
  assert.match((await it.no("NOTION_ERROR", "page", "edit", GARDEN, "--text", "new", "--whole")).error, /child pages/);
  await it.ok("page", "edit", GARDEN, "--text", "new", "--whole", "--delete-children");
  assert.equal(it.shelf.of(GARDEN).md, "new");
  it.shelf.of(GARDEN).md = before;
  // A text Notion writes in the background: the command waits and then shows the page.
  const file = temp("long.md");
  writeFileSync(file, "many words ".repeat(5000));
  const long = await it.ok("page", "edit", EMPTY, "--file", file, "--whole");
  assert.equal(it.sent("edit").allow_async, true);
  assert.equal(changed(long).length, "55000 characters");
  it.shelf.of(EMPTY).md = "";
});

test("text that Notion wrote otherwise is named", async () => {
  it.world.fake.drift("rest-page-markdown-update", (body: any) => ({ ...body, markdown: "kept line", warnings: [{ message: "a tag was dropped" }] }), 1);
  const out = changed(await it.ok("page", "edit", EMPTY, "--text", "kept line\\nlost line"));
  assert.match(out.added, /1 line otherwise: 'lost line'/);
  assert.equal(out.warnings, "a tag was dropped");
  it.shelf.of(EMPTY).md = "";
});

test("properties, title, icon and cover of a page and of several", async () => {
  const set = await it.ok("page", "set", MINT, "--set", "Status=Done", "--set", "Litres=", "--title", "Water <mint>", "--icon", ":sprout:", "--diff");
  assert.deepEqual(set.changed.map((row: any) => [row.what, row.before, row.after]), [["Status", "Open", "Done"], ["Litres", "3", "(empty)"], ["title", "Water mint", "Water <mint>"], ["icon", "none", set.changed[3].after]]);
  assert.equal(it.sent("update").icon.custom_emoji.id, idOf(90));
  assert.match(JSON.stringify(await it.no("NOT_FOUND", "page", "set", MINT, "--icon", ":rose:")), /:sprout:/);
  await it.ok("page", "set", PLAN, EMPTY, "--icon", "none", "--cover", "https://example.com/x.png");
  assert.deepEqual([it.shelf.of(PLAN).icon, it.shelf.of(EMPTY).cover?.external.url], [null, "https://example.com/x.png"]);
  await it.ok("page", "set", PLAN, "icon=🌿", "--cover", idOf(91));
  assert.equal(it.sent("update").cover.file_upload.id, idOf(91));
  await it.ok("page", "set", EMPTY, "--cover", "none", "--skill", "on");
  assert.equal(it.sent("update-page").is_skill, true);
  await it.no("VALIDATION_ERROR", "page", "set", MINT, "--set", "Colour=red");
  await it.no("VALIDATION_ERROR", "page", "set", MINT);
  await it.ok("page", "set", MINT, "Status=Open", "Litres=3", "--title", "Water mint");
  assert.deepEqual((await it.ok("page", MINT, "--props")).properties.Status, "Open");
  // The page was read just now, so its change needs one request; a property it does not know is asked for again.
  const before = it.world.fake.requests.length;
  await it.ok("page", "set", MINT, "Status=Done");
  assert.equal(it.world.fake.requests.length - before, 1);
  await it.no("VALIDATION_ERROR", "page", "set", MINT, "Colour=red");
  await it.ok("page", "set", MINT, "Status=Open");
});

test("a file in a page: a short name where it is read, the file itself where it is written back", async () => {
  const signed = (name: string, n: number): string => `https://prod-files-secure.s3.us-west-2.amazonaws.com/${SPACE}/${idOf(n)}/${name}?X-Amz-Signature=${"ab".repeat(600)}&x-id=GetObject#notion_record=block.${idOf(n)}.${SPACE}`;
  const picture = it.shelf.add(60, { title: "", md: `![](${signed("a%20b.png", 60)})` });
  const plan = it.shelf.of(PLAN);
  const before = plan.md;
  plan.md = `Above\n\n${picture.md}\n\n<file src="${signed("c.pdf", 61)}" />`;
  const read = (await it.ok("page", PLAN)).content;
  assert.equal(read, `Above\n\n![](file:${bare(picture.id)}/a%20b.png)\n\n<file src="file:${bare(idOf(61))}/c.pdf" />`);
  const file = temp("back.md");
  writeFileSync(file, read.replace("Above", "Over").replace(/\n\n<file.*/, ""));
  await it.ok("page", "edit", PLAN, "--file", file, "--whole");
  assert.equal(plan.md, `Over\n\n${picture.md}`);
  plan.md = before;
});

test("how pages look", async () => {
  const out = await it.ok("page", "look", PLAN, EMPTY, "--font", "mono", "--small", "on", "--full-width", "off", "--lock", "on", "--contents", "off", "--discussions", "collapse", "--inline-comments", "minimal", "--cover-position", "30");
  assert.deepEqual(changed(out), { font: "mono", small_text: "on", full_width: "off", lock: "on", contents: "off", discussions: "collapse", inline_comments: "minimal", cover_position: "30" });
  assert.equal((await it.ok("page", EMPTY)).state, "locked, mono font, small text, no table of contents, discussions collapsed, inline comments minimal");
  assert.equal(changed(await it.ok("page", "look", EMPTY, "--font", "default", "--lock", "off")).font, "default");
  assert.ok(!("page_font" in it.shelf.of(EMPTY).format));
  await it.no("VALIDATION_ERROR", "page", "look", PLAN);
  await it.no("VALIDATION_ERROR", "page", "look", PLAN, "--small", "maybe");
});

test("move: to a page, a database, a teamspace, the private pages", async () => {
  const moved = await it.ok("page", "move", PLAN, EMPTY, "--to", LONG_PAGE);
  assert.deepEqual(changed(moved), { "'Plan'": "in page 'Long'", "'Empty'": "in page 'Long'" });
  await it.ok("page", "move", EMPTY, "--to", "Tasks", "--drop-properties");
  assert.deepEqual([it.sent("move").new_parent.data_source_id, it.sent("move").missing_properties], [TASKS_SOURCE, "omit"]);
  await it.ok("page", "move", EMPTY, "--to", TEAM);
  assert.equal(it.shelf.of(EMPTY).parent.id, TEAM);
  await it.ok("page", "move", EMPTY, "--to", "private");
  assert.equal(it.shelf.of(EMPTY).parent.id, SPACE);
  await it.ok("page", "move", PLAN, EMPTY, "--to", GARDEN);
  await it.no("NOT_FOUND", "page", "move", PLAN, "--to", idOf(999));
  await it.no("NOT_FOUND", "page", "move", idOf(999), "--to", GARDEN);
});

test("a copy, with another title, in another place", async () => {
  const { id } = changed(await it.ok("page", "duplicate", PLAN));
  assert.equal(it.shelf.of(id).title, "Plan (1)");
  const other = changed(await it.ok("page", "duplicate", PLAN, "--title", "Plan B", "--to", LONG_PAGE));
  assert.deepEqual([it.shelf.of(other.id).title, it.shelf.of(other.id).parent.id, it.shelf.of(other.id).md], ["Plan B", LONG_PAGE, PLAN_TEXT]);
  const dry = await it.ok("page", "duplicate", PLAN, "--title", "Plan C", "--dry-run");
  assert.match(JSON.stringify(dry), /ID_OF_THE_COPY/);
});

test("to the trash, back, and gone for good, several at once", async () => {
  const [a, b] = [it.shelf.add(70, { title: "Twin", md: "a" }), it.shelf.add(71, { title: "Twin", md: "b" })];
  const deleted = await it.ok("page", "delete", a.id, b.id);
  assert.deepEqual(deleted.changed.map((row: any) => row.after), ["in the trash", "in the trash"]);
  assert.match(deleted.help[0], /page restore 0a0a.* 0a0a/);
  assert.match((await it.ok("page", a.id)).state, /in the trash/);
  assert.deepEqual((await it.ok("page", "restore", a.id, b.id)).changed.map((row: any) => row.after), ["restored", "restored"]);
  assert.deepEqual(it.sent("restore-pages").page_ids, [a.id, b.id]);
  await it.ok("page", "delete", a.id);
  await it.ok("page", "restore", a.id, "--private");
  assert.equal(it.shelf.of(a.id).parent.id, SPACE);
  assert.match(JSON.stringify(await it.ok("page", "purge", a.id, "--dry-run")), /page 'Twin'/);
  assert.ok(it.shelf.of(a.id));
  assert.deepEqual((await it.ok("page", "purge", a.id, b.id)).changed.map((row: any) => row.after), ["gone for good", "gone for good"]);
  assert.ok(!it.shelf.items.has(a.id) && !it.shelf.items.has(b.id));
  assert.match((await it.no("NOT_FOUND", "page", "delete", PLAN, a.id)).error, new RegExp(bare(a.id)));
  assert.ok(it.shelf.of(PLAN).alive);
});

test("fill a page from a template", async () => {
  await it.ok("page", "template", EMPTY, PLAN, "--erase");
  assert.equal(it.shelf.of(EMPTY).md, PLAN_TEXT);
  await it.ok("page", "template", EMPTY, "default", "--erase");
  assert.equal(it.sent("update").template.type, "default");
  it.shelf.of(EMPTY).md = "";
});

test("verification, notifications", async () => {
  await it.ok("page", "verify", PLAN, "--days", "90");
  assert.deepEqual([it.sent("update-page").verification_status, it.sent("update-page").verification_expiry_days], ["verified", 90]);
  await it.ok("page", "verify", PLAN, "--off");
  assert.equal(it.sent("update-page").verification_status, "unverified");
  await it.no("VALIDATION_ERROR", "page", "verify", PLAN, "--off", "--days", "3");
  assert.equal(changed(await it.ok("page", "notify", PLAN, "all")).notify, "all");
  assert.equal(it.shelf.follow?.user_id, ME);
  assert.equal((await it.ok("page", "notify", PLAN, "all")).outcome, "no-op");
  assert.equal(changed(await it.ok("page", "notify", PLAN, "mentions")).notify, "mentions");
  assert.equal(it.shelf.follow?.following, false);
  await it.no("VALIDATION_ERROR", "page", "notify", PLAN, "loud");
});

test("a page becomes a wiki, its home is read and changed, and it becomes a page again", async () => {
  const wiki = it.shelf.add(75, { title: "Handbook", md: "Welcome" });
  await it.ok("page", "wiki", wiki.id);
  assert.equal(it.shelf.of(wiki.id).kind, "database");
  const home = await it.ok("page", wiki.id);
  assert.deepEqual([home.view.startsWith("wiki"), home.content], [true, "Welcome"]);
  assert.match(JSON.stringify(home.actions), /--wiki/);
  assert.equal(changed(await it.ok("page", "edit", wiki.id, "--wiki", "--replace", "Welcome", "--with", "Hello there")).place, "Hello there");
  assert.equal((await it.ok("page", "wiki", wiki.id)).outcome, "no-op");
  await it.ok("page", "wiki", wiki.id, "--undo");
  assert.deepEqual([it.shelf.of(wiki.id).kind, (await it.ok("page", wiki.id)).content], ["page", "Hello there"]);
});

test("what links to a page, by kind, and the next part", async () => {
  const first = await it.ok("page", "links", PLAN);
  assert.deepEqual(first.links.map((row: any) => [row.id, row.title, row.type, row.edited]), [[bare(GARDEN), "Garden", "page_mention", "2026-05-20 12:11 UTC"], [bare(MINT), "Water mint", "comment_mention", "2026-05-20 12:12 UTC"]]);
  assert.match(JSON.stringify(first), /--after c2/);
  assert.deepEqual((await it.ok("page", "links", PLAN, "--after", "c2")).links.map((row: any) => row.title), ["Empty"]);
  assert.deepEqual((await it.ok("page", "links", PLAN, "--type", "link_to_page")).links.map((row: any) => row.title), ["Empty"]);
  assert.match((await it.ok("page", "links", EMPTY)).links, /^0 links/);
});

test("views and visitors", async () => {
  const seen = await it.ok("page", "analytics", PLAN);
  assert.deepEqual([seen.views, seen.by_day, seen.visitors, seen.visitors_in_all], [9, [{ day: "2026-05-19", views: 4, people: 2 }, { day: "2026-05-20", views: 5, people: 1 }], [{ who: "Ann Herb", visits: 7, last: "2026-05-20 12:30 UTC" }], 3]);
  assert.match((await it.ok("page", "analytics", EMPTY, "--days", "all")).by_day, /^0 views/);
});

test("an export is waited for and its file saved", async () => {
  const out = await it.ok("page", "export", PLAN, "--format", "pdf", "--recursive", "--paper", "Letter", "--out", temp("exports"));
  assert.equal(out.files[0].pages, 3);
  assert.ok(existsSync(out.files[0].file));
  assert.equal(readFileSync(out.files[0].file, "utf8"), "PK the zip");
  const { exportOptions, recursive } = it.sent("export");
  assert.deepEqual([exportOptions.exportType, exportOptions.pdfFormat, recursive], ["pdf", "Letter", true]);
  assert.match((await it.no("NOTION_ERROR", "page", "export", EMPTY)).error, /too big/);
});

test("in another language, and how far a task is", async () => {
  const read = await it.ok("page", "translate", PLAN, "--to", "German");
  assert.deepEqual(read.blocks.map((row: any) => row.text), ["Hallo Welt", "Zelle | Zwei"]);
  assert.match(JSON.stringify(await it.no("VALIDATION_ERROR", "page", "translate", PLAN, "--to", "Klingon")), /German \(de\)/);
  // Without AI credit the copy is not made, and that is what the command says.
  const copy = await it.ok("page", "duplicate", PLAN, "--language", "de");
  assert.equal(copy.outcome, "unknown");
  assert.match(JSON.stringify(copy), /upgrade to use AI/);
  assert.equal(it.sent("translate").request.options.targetLanguage, "de");
  assert.deepEqual(await it.ok("page", "task", "task_bad"), { task: "task_bad", status: "failed", error: { message: "the garden was locked" } });
});

test("backslashes: a line break where one is meant, TeX as it is, and a question where both can be meant", async () => {
  const page = it.shelf.add(80, { title: "Backslashes", md: "" });
  await it.ok("page", "edit", page.id, "--append", "one\\ntwo\\n- three $\\theta + \\nabla f$");
  assert.equal(it.shelf.of(page.id).md, "one\ntwo\n- three $\\theta + \\nabla f$");
  for (const text of ["C:\\new\\test", "\\nabla alone", "in `a\\nb`", "a\\tb"]) assert.match(JSON.stringify(await it.no("VALIDATION_ERROR", "page", "edit", page.id, "--append", text)), /--file/);
  writeFileSync(temp("exact.md"), "C:\\new\\test \\nabla");
  await it.ok("page", "edit", page.id, "--file", temp("exact.md"), "--whole");
  assert.equal(it.shelf.of(page.id).md, "C:\\new\\test \\nabla");
});

test("a page just made is found by its title before the search of the site knows it", async () => {
  await it.ok("page", "create", "Fresh from the press", "--in", GARDEN);
  it.world.fake.drift("find", (body: any) => ({ ...body, results: [], total: 0 }), 3);
  assert.equal((await it.ok("page", "fresh from the press")).view, "page 'Fresh from the press'");
  await it.no("NOT_FOUND", "page", "never made");
  it.world.fake.restore();
});
