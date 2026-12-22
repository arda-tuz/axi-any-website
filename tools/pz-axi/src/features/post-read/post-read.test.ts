import assert from "node:assert/strict";
import { chmodSync, existsSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { fixtureOf, openWorld, rpcError, type TestWorld } from "../../../test/e2e/harness.ts";
import { ACTIVE, INACTIVE, OTHER, STUDENT, type PostReadState } from "./fake.ts";

/**
 * End-to-end tests of `pz-axi post-read`: the CLI runs as a subprocess against the fake Piazza of
 * fake.ts, and the tests read what an agent reads. parity.md names them by title.
 */
let world: TestWorld;
let site: PostReadState;

const GET = "content.get";
/** The feed, which tells the read state and the place of a post; and the two lists of marked posts, for a post it does not hold. */
const FEED = "network.get_my_feed-drafts";
const LISTS = "network.filter_feed";
const MARK_UNREAD = "content.mark_unread";
const VIEW = "post-read.content.view";
const USERS = "post-logic-api-network.get_users-8e4b77";

before(async () => {
  world = await openWorld();
  site = world.stateOf<PostReadState>("post-read");
  await world.signIn();
});

after(async () => {
  const unmatched = world.fake.unmatched.map((r) => `${r.method} ${r.path}`);
  const problems = [...world.fake.problems];
  await world.close();
  assert.deepEqual(unmatched, []);
  assert.deepEqual(problems, []);
});

const counts = (): Record<string, number> => Object.fromEntries([GET, FEED, LISTS, MARK_UNREAD, VIEW, USERS].map((id) => [id, world.fake.sent(id).length]));
const delta = (before: Record<string, number>): Record<string, number> => Object.fromEntries(Object.entries(counts()).map(([id, n]) => [id, n - (before[id] ?? 0)]).filter(([, n]) => n !== 0));
const unread = (nid: string): string[] => [...(site.classes[nid]?.unread ?? [])].sort();

test("post-read view shows a post as the page does and leaves a read post read, in 3 requests", async () => {
  const start = counts();
  const result = await world.run(["post-read", "view", "12", "--class", ACTIVE]);
  assert.equal(result.code, 0, result.stdout);
  assert.deepEqual(delta(start), { [FEED]: 1, [GET]: 1, [USERS]: 1 });
  const out = result.stdout;
  assert.match(out, /read_state: read\n/);
  assert.match(out, /type: question/);
  assert.match(out, /subject: Sample question about lists \(edited\)/);
  assert.match(out, /by: Other Student and Sample Student/);
  assert.match(out, /views: 31 views/);
  assert.match(out, /good_question: "2 \(Sample Instructor, Other Student\)"\n\s+favorites: 0\n/);
  assert.match(out, /endorsed: Endorsed by Instructor \(Sample Instructor\)/);
  assert.match(out, /versions: "2 \(Question History/);
  assert.match(out, /body: How do I sort a list\? Edited to add details\./);
  // Both answer slots, instructors' first, with endorsements and the instructor's endorsement.
  assert.match(out, /slot: Instructors' Answer\n\s+updated: "2026-11-03 08:15 UTC"\n\s+by: Sample Instructor\n\s+endorsements: 0\n\s+text: Use `list.sort\(\)` for \*\*in place\*\*\./);
  assert.match(out, /slot: Students' Answer\n[\s\S]*?by: Other Student\n\s+endorsements: "2 \(Sample Instructor, Sample Student; yours among them\)"\n\s+endorsed: ~ Endorsed by Instructor \(Sample Instructor\)\n\s+versions: 2 \(`pz-axi post-read history 12 --answer students --class kfakeclass0001`\)\n\s+text: "Use sorted\(\), second version\."/);
  // The page's count: followups and replies in the change log (5 followups + 1 reply).
  assert.match(out, /followup_discussions: 6 Followup Discussions \(1 endorsed followup comment\)/);
  assert.match(out, /ref: @12_f1\n\s+state: Resolved\n\s+by: Sample Student/);
  assert.match(out, /ref: @12_f2\n\s+state: Unresolved\n\s+by: Anonymous Atom/);
  assert.match(out, /text: "Anonymous question: a < b\?"/);
  assert.match(out, /ref: @12_if1\n\s*state: only visible to Instructors\n/);
  assert.match(out, /ref: @12_f4[\s\S]*?duplicate: "This was marked a duplicate to the question\/note above by Sample Student 2026-11-04 12:00 UTC"/);
  assert.match(out, /replies\[1\]\{n,by,when,helpful,text\}:\n\s+1,Sample Instructor,"2026-11-03 08:15 UTC",1 \(Sample Student; yours among them\),Only with sorted\(\)\./);
  assert.match(out, /files\[2\]\{file,name,in\}:\n\s+"@12:1",plot\.png,@12_f3\n\s+"@12:2",notes\.pdf,@12_f3/);
  assert.match(out, /post-read download 12 --out <folder> --class kfakeclass0001/);
  assert.deepEqual(unread(ACTIVE), ["kfakepost00013"]);
});

test("post-read view of an unread post reads it and marks it unread again", async () => {
  const start = counts();
  const result = await world.run(["post-read", "@13", "--class", ACTIVE, "--json"]);
  assert.equal(result.code, 0, result.stdout);
  const out = result.json();
  assert.match(out.read_state, /^unread \(the tool marked it unread again after reading it\)$/);
  assert.equal(out.post.type, "private note");
  // A Markdown body is printed as its source: nothing after "<" is lost.
  assert.equal(out.body, "Exam rules: a < b & c.\n\n- bring a pen");
  assert.equal(out.answers, undefined, "a note has no answer slots");
  assert.equal(out.followup_discussions, "0 Followup Discussions");
  assert.match(out.files, /^none: no file is linked/);
  assert.deepEqual(delta(start), { [FEED]: 1, [MARK_UNREAD]: 2, [GET]: 1 }, "the names of the view before are kept a day");
  assert.deepEqual(unread(ACTIVE), ["kfakepost00013"]);
  // --mark-read opens it as the page does: one request, and the post is read.
  const opened = await world.run(["post-read", "view", "13", "--class", ACTIVE, "--mark-read"]);
  assert.equal(opened.code, 0, opened.stdout);
  assert.match(opened.stdout, /read_state: "read \(opened with --mark-read/);
  assert.deepEqual(unread(ACTIVE), []);
  site.classes[ACTIVE]?.unread.add("kfakepost00013");
});

test("post-read view does not read an unread post in a class that refuses to mark it unread again", async () => {
  const start = counts();
  const refused = await world.run(["post-read", "view", "6", "--class", INACTIVE]);
  assert.equal(refused.code, 1, refused.stdout);
  assert.match(refused.stdout, /code: PZ_ERROR/);
  assert.match(refused.stdout, /@6 is unread, and the site does not let this account mark posts unread in this class \(\\?"Class is no longer active\\?"\), so reading it would mark it read for good: it was not read/);
  assert.match(refused.stdout, /--mark-read/);
  assert.deepEqual(delta(start), { [FEED]: 1, [MARK_UNREAD]: 1 });
  assert.ok(!site.opened.some((line) => line.startsWith(INACTIVE)), "the post was never opened");
  assert.deepEqual(unread(INACTIVE), ["kfakepost00106"]);
  // A read post of the same class reads normally.
  const read = await world.run(["post-read", "view", "5", "--class", INACTIVE]);
  assert.equal(read.code, 0, read.stdout);
  assert.match(read.stdout, /answers: "no answer yet: this question has neither/);
});

test("post-read view does not read an updated post, nor a post whose state the site's cut-short list leaves unknown", async () => {
  const start = counts();
  const updated = await world.run(["post-read", "view", "15", "--class", ACTIVE]);
  assert.equal(updated.code, 1, updated.stdout);
  assert.match(updated.stdout, /@15 is marked updated \(it changed since this account read it\), and reading it would clear that mark, which the site has no way to put back: it was not read/);
  assert.match(updated.stdout, /--mark-read/);
  assert.deepEqual(delta(start), { [FEED]: 1 });
  assert.deepEqual([...(site.classes[ACTIVE]?.updated ?? [])], ["kfakepost00015"]);
  const cls = site.classes[ACTIVE];
  assert.ok(cls);
  // Such a post is one the feed does not hold (archived) while the lists of marked posts were cut short.
  const hiddenPost = cls.posts.find((post) => post.nr === 14) as unknown as { archived?: boolean };
  cls.more = true;
  hiddenPost.archived = true;
  try {
    const unknown = await world.run(["post-read", "history", "14", "--class", ACTIVE]);
    assert.equal(unknown.code, 1, unknown.stdout);
    assert.match(unknown.stdout, /the site's list of unread posts of this class was cut short and does not hold @14, so whether it is unread is not known, and reading it could mark it read: it was not read/);
    const mark = await world.run(["post-read", "mark-unread", "14", "--class", ACTIVE]);
    assert.equal(mark.code, 2, mark.stdout);
    assert.match(mark.stdout, /mark-unread needs the post id/);
    assert.ok(!site.opened.some((line) => line.endsWith(" 14")), "@14 was never opened");
  } finally {
    cls.more = false;
    delete hiddenPost.archived;
  }
  // --mark-read opens the updated post as the page does, and clears its mark.
  const opened = await world.run(["post-read", "view", "15", "--class", ACTIVE, "--mark-read"]);
  assert.equal(opened.code, 0, opened.stdout);
  assert.deepEqual([...cls.updated], []);
  cls.updated.add("kfakepost00015");
});

test("post-read view of a live question shows its session, its upvotes and that they are closed", async () => {
  const shown = await world.run(["post-read", "view", "16", "--class", ACTIVE]);
  assert.equal(shown.code, 0, shown.stdout);
  assert.match(shown.stdout, /live_question: "of Live Q&A session l2, 3 upvotes \(this account's among them\)"\n\s*upvotes_closed: yes/);
  assert.match(shown.stdout, /class-extra live --class/);
});

test("post-read view of a post that does not exist is NOT_FOUND", async () => {
  const missing = await world.run(["post-read", "view", "99", "--class", ACTIVE]);
  assert.equal(missing.code, 1, missing.stdout);
  assert.match(missing.stdout, /code: NOT_FOUND/);
  assert.match(missing.stdout, /error: @99 of class kfakeclass0001 cannot be found/);
  const bad = await world.run(["post-read", "view", "not a post", "--class", ACTIVE]);
  assert.equal(bad.code, 2, bad.stdout);
  assert.match(bad.stdout, /code: VALIDATION_ERROR/);
});

test("post-read history lists every version newest first, and a post with one version", async () => {
  const result = await world.run(["post-read", "history", "12", "--class", ACTIVE]);
  assert.equal(result.code, 0, result.stdout);
  assert.match(result.stdout, /view: "Question History of post @12 in class kfakeclass0001, newest first"/);
  assert.match(result.stdout, /count: 2 of 2 versions/);
  assert.match(result.stdout, /2 of 2 \(current\),Other Student,"2026-11-02 10:30 UTC",Sample question about lists \(edited\),"summary: Sample question about lists \{\+\(edited\)\+\}; text: [^"\n]*\{\+Edited to add details\.\+\}",How do I sort a list\? Edited to add details\./);
  assert.match(result.stdout, /1 of 2,Sample Student,"2026-11-02 09:00 UTC",Sample question about lists,\(first version\),How do I sort a list\?/);
  const one = (await world.run(["post-read", "history", "14", "--class", ACTIVE, "--json"])).json();
  assert.equal(one.count, "1 of 1 version");
  assert.equal(one.versions[0].version, "1 of 1 (current)");
  const missing = await world.run(["post-read", "history", "98", "--class", ACTIVE]);
  assert.match(missing.stdout, /code: NOT_FOUND/);
});

test("post-read link makes the post address without a request and lists the followup addresses", async () => {
  const start = counts();
  const local = (await world.run(["post-read", "link", "@12", "--class", ACTIVE, "--json"])).json();
  assert.equal(local.post, "@12");
  assert.equal(local.url, "https://piazza.com/class/kfakeclass0001/post/12");
  assert.deepEqual(delta(start), {});
  const all = (await world.run(["post-read", "link", "12", "--class", ACTIVE, "--followups", "--json"])).json();
  assert.equal(all.id, "kfakepost00012");
  assert.deepEqual(all.followups.map((f: { ref: string }) => f.ref), ["@12_f1", "@12_f2", "@12_f3", "@12_if1", "@12_f4"]);
  assert.equal(all.followups[3].url, "https://piazza.com/class/kfakeclass0001/post/12_if1");
  const none = (await world.run(["post-read", "link", "14", "--class", ACTIVE, "--followups", "--json"])).json();
  assert.equal(none.followups, "none: post @14 has no followup discussions");
  const missing = await world.run(["post-read", "link", "99", "--class", ACTIVE, "--followups"]);
  assert.equal(missing.code, 1, missing.stdout);
  assert.match(missing.stdout, /code: NOT_FOUND/);
});

test("post-read download saves the linked files, keeps them on a second run, and says when there are none", async () => {
  const out = join(world.work, "files");
  const first = (await world.run(["post-read", "download", "12", "--class", ACTIVE, "--out", out, "--json"])).json();
  assert.equal(first.result, "2 saved", JSON.stringify(first));
  assert.deepEqual(first.files.map((f: { file: string; in: string }) => [f.file, f.in]), [["plot.png", "@12_f3"], ["notes.pdf", "@12_f3"]]);
  assert.equal(readFileSync(join(out, "notes.pdf"), "utf8"), "%PDF-1.4 fake notes\n");
  assert.ok(existsSync(join(out, "manifest.json")));
  // The file host is another origin: the session cookie does not travel there.
  assert.equal(world.fake.sent("post-read.file-bytes").at(-1)?.headers.cookie, undefined);
  const again = (await world.run(["post-read", "download", "12", "--class", ACTIVE, "--out", out, "--json"])).json();
  assert.equal(again.result, "all 2 already downloaded (no-op)");
  const one = (await world.run(["post-read", "download", "12", "notes.pdf", "--class", ACTIVE, "--out", join(world.work, "one"), "--json"])).json();
  assert.equal(one.files.length, 1);
  const none = (await world.run(["post-read", "download", "14", "--class", ACTIVE, "--out", out, "--json"])).json();
  assert.match(none.files, /^none: no file is linked in post @14/);
  const wrong = await world.run(["post-read", "download", "12", "nothing.txt", "--class", ACTIVE, "--out", out]);
  assert.equal(wrong.code, 1);
  assert.match(wrong.stdout, /code: NOT_FOUND/);
  assert.match(wrong.stdout, /links 'plot.png', 'notes.pdf'/);
});

test("post-read mark-unread and mark-read change the read state, are a no-op when it is so, and show the site's refusal", async () => {
  const dry = (await world.run(["post-read", "mark-unread", "12", "--class", ACTIVE, "--dry-run", "--json"])).json();
  assert.equal(dry.dry_run, "nothing was sent");
  assert.equal(dry.target, '@12 "Sample question about lists (edited)" in class kfakeclass0001 (SAMPLE 101)');
  const marked = (await world.run(["post-read", "mark-unread", "12", "--class", ACTIVE, "--json"])).json();
  assert.equal(marked.outcome, "applied", JSON.stringify(marked));
  assert.deepEqual(marked.changed, [{ what: "read_state", before: "read", after: "unread" }]);
  assert.deepEqual(unread(ACTIVE), ["kfakepost00012", "kfakepost00013"]);
  const again = (await world.run(["post-read", "mark-unread", "kfakepost00012", "--class", ACTIVE, "--json"])).json();
  assert.equal(again.outcome, "no-op");
  const start = counts();
  const read = (await world.run(["post-read", "mark-read", "12", "--class", ACTIVE, "--json"])).json();
  assert.equal(read.outcome, "applied", JSON.stringify(read));
  assert.deepEqual(read.changed, [{ what: "read_state", before: "unread", after: "read" }]);
  // The id came from the unread list: no post was opened for it.
  assert.deepEqual(delta(start), { [FEED]: 2, [VIEW]: 1 });
  assert.deepEqual(unread(ACTIVE), ["kfakepost00013"]);
  assert.equal((await world.run(["post-read", "mark-read", "12", "--class", ACTIVE, "--json"])).json().outcome, "no-op");
  const missing = await world.run(["post-read", "mark-read", "99", "--class", ACTIVE]);
  assert.equal(missing.code, 1, missing.stdout);
  assert.match(missing.stdout, /code: NOT_FOUND/);
  const refused = await world.run(["post-read", "mark-unread", "5", "--class", INACTIVE]);
  assert.equal(refused.code, 1, refused.stdout);
  assert.match(refused.stdout, /code: PZ_ERROR/);
  assert.match(refused.stdout, /Class is no longer active/);
});

test("post-read similar lists the posts the site finds similar, and says so when there are none", async () => {
  const found = (await world.run(["post-read", "similar", "how", "to", "sort", "a", "list", "--class", ACTIVE, "--json"])).json();
  assert.equal(found.posts[0].id, "@12");
  assert.equal(found.open, "`pz-axi post-read view <id> --class kfakeclass0001`");
  assert.match(found.posts[0].match, /\*\*sort\*\*|\*\*list\*\*|\*\*how\*\*/);
  assert.match(found.showing, /^all \d+ rows?: this is the whole list$/);
  const edited = await world.run(["post-read", "similar", "sort", "--post", "12", "--class", ACTIVE]);
  assert.equal(world.fake.sent("post-read.network.find_similar").at(-1)?.body && (world.fake.sent("post-read.network.find_similar").at(-1)?.body as { params: { to_nr: number } }).params.to_nr, 12);
  assert.doesNotMatch(edited.stdout, /@12,/);
  const none = await world.run(["post-read", "similar", "zzzzqqq", "--class", ACTIVE]);
  assert.equal(none.code, 0, none.stdout);
  assert.match(none.stdout, /posts: 0 posts are similar to 'zzzzqqq' in class kfakeclass0001/);
  const empty = await world.run(["post-read", "similar", "--class", ACTIVE]);
  assert.equal(empty.code, 2);
  // The site refuses the lookup in an inactive class; the error says why.
  world.fake.override("post-read.network.find_similar", rpcError("Class is inactive"), 1);
  const inactive = await world.run(["post-read", "similar", "sort", "--class", INACTIVE]);
  assert.equal(inactive.code, 1, inactive.stdout);
  assert.match(inactive.stdout, /the site does not suggest similar posts in class kfakeclass0002: \\?"Class is inactive\\?" \(an inactive class takes no new posts\)/);
});

test("post-read summarize asks the site for the followup summary, and view prints it", async () => {
  const dry = (await world.run(["post-read", "summarize", "12", "--class", ACTIVE, "--dry-run", "--json"])).json();
  assert.equal(dry.dry_run, "nothing was sent");
  const done = (await world.run(["post-read", "summarize", "12", "--class", ACTIVE, "--json"])).json();
  assert.equal(done.outcome, "applied", JSON.stringify(done));
  assert.deepEqual(done.changed[0], { what: "followup_summary", after: "Students asked how to sort.\nAn instructor answered." });
  const shown = (await world.run(["post-read", "view", "12", "--class", ACTIVE, "--json"])).json();
  assert.deepEqual(shown.followup_summary, { updated: "2026-11-04 12:00 UTC", text: "Students asked how to sort.\nAn instructor answered." });
  const missing = await world.run(["post-read", "summarize", "kfakepost99999", "--class", ACTIVE]);
  assert.match(missing.stdout, /code: NOT_FOUND/);
});

// ---------------------------------------------------------------------------------------------- What the blind review found

const json = async (...args: string[]) => {
  const result = await world.run([...args, "--json"]);
  let out: Record<string, any> = {};
  try {
    out = result.json();
  } catch {
    // A failed command's text is in `stdout`.
  }
  return { ...result, out };
};

type Loose = Record<string, any>;
/** Adds a post made of the group's rich one, so that only what a test is about differs. */
function ugly(nr: number, content: string, children?: Loose[]): Loose {
  const cls = site.classes[ACTIVE]!;
  const post = structuredClone(cls.posts.find((one) => one.nr === 12)) as Loose;
  Object.assign(post, { nr, id: `kfakepost0${String(nr).padStart(4, "0")}`, history: [{ ...post.history[0], subject: "Quiz grades &amp; List&lt;String&gt;", content }], ...(children ? { children } : {}) });
  cls.posts.push(post);
  return post;
}

const TABLE = '<table style="width: 90%;"><tbody><tr><td><strong>Quiz</strong></td><td>Mean</td><td>Max</td></tr><tr><td>Quiz 1</td><td>7,5</td><td>10</td></tr><tr><td>Quiz 2</td><td></td><td>10</td></tr></tbody></table>';
const MIXED = `<h3>Grades</h3><p>As of today:</p>${TABLE}<ul><li>Bonus: 3 &lt; 4<ul><li>only once</li></ul></li></ul><md>Use \`List<String>\` when **a<b**.</md><p>After the block: 5 &rarr; 6&nbsp;&amp; more</p>`;
const MIXED_TEXT = [
  "### Grades",
  "",
  "As of today:",
  "",
  "| Quiz | Mean | Max |",
  "| Quiz 1 | 7,5 | 10 |",
  "| Quiz 2 |  | 10 |",
  "",
  "- Bonus: 3 < 4",
  "  - only once",
  "",
  "Use `List<String>` when **a<b**.",
  "",
  "After the block: 5 → 6 & more",
].join("\n");

test("post-read view and history: a table keeps its columns, and the text before and after a Markdown block stays", async () => {
  ugly(70, MIXED);
  const view = await json("post-read", "view", "70", "--class", ACTIVE);
  assert.equal(view.code, 0, view.stdout);
  assert.equal(view.out.body, MIXED_TEXT);
  assert.equal(view.out.post.subject, "Quiz grades & List<String>");
  const history = await json("post-read", "history", "70", "--class", ACTIVE);
  assert.ok(JSON.stringify(history.out).includes(JSON.stringify(MIXED_TEXT).slice(1, -1)), history.stdout);
});

test("post-read view: the views are the post's own, and a reply's time is when it was written, not when it was changed", async () => {
  const view = (await json("post-read", "view", "12", "--class", ACTIVE)).out;
  assert.equal(view.post.views, "31 views");
  const post = ugly(71, "<p>Text.</p>");
  const followup = post.children.find((one: Loose) => one.type === "followup" && one.children.length);
  Object.assign(followup, { created: "2026-11-02T10:30:00Z", updated: "2026-11-09T09:09:00Z" });
  Object.assign(followup.children[0], { created: "2026-11-03T08:15:00Z", updated: "2026-11-10T10:10:00Z" });
  const changed = (await json("post-read", "view", "71", "--class", ACTIVE)).out;
  const row = changed.followups.find((one: Loose) => one.replies);
  assert.deepEqual([row.when, row.replies[0].when], ["2026-11-02 10:30 UTC", "2026-11-03 08:15 UTC"]);
  // The captured answer itself, as the fixture holds it: its values reach the output.
  world.fake.override("content.get", { status: 200, body: (fixtureOf("content.get").response as Loose).body }, 1);
  const captured = await json("post-read", "view", "12", "--class", ACTIVE);
  assert.equal(captured.code, 0, captured.stdout);
  assert.deepEqual([captured.out.post.number, captured.out.post.views], ["@4", "0 views"]);
});

test("post-read view: `actions` holds what the account can write on the post now, and `unavailable` what it cannot and why", async () => {
  const student = (await json("post-read", "view", "12", "--class", ACTIVE)).out;
  const actions = student.actions.map((one: Loose) => one.action);
  for (const wanted of ["write or edit the students' answer", "start a followup discussion", "reply to a followup", "edit it"]) assert.ok(actions.includes(wanted), `${wanted}: ${actions.join("; ")}`);
  assert.deepEqual(student.unavailable, ["delete it: the page offers Delete to instructors only"]);
  // The instructor's own note: a student does not edit it.
  const note = (await json("post-read", "view", "13", "--class", ACTIVE)).out;
  assert.match(note.unavailable[0], /^edit it: an instructor wrote it/);
});

test("post-read view: the students' answer stands first, as on the page, and an empty slot is said", async () => {
  const slots = (await json("post-read", "view", "12", "--class", ACTIVE)).out.answers.map((one: Loose) => one.slot);
  assert.deepEqual(slots, ["Students' Answer", "Instructors' Answer"]);
  const rich = site.classes[ACTIVE]!.posts.find((one) => one.nr === 12) as Loose;
  ugly(72, "<p>x</p>", rich.children.filter((one: Loose) => one.type !== "i_answer"));
  const half = (await json("post-read", "view", "72", "--class", ACTIVE)).out.answers;
  assert.deepEqual(half[1], { slot: "Instructors' Answer", text: "(no answer yet)" });
});

// ---------------------------------------------------------------------------------------------- What a grader missed

test("post-read view tells the post's place in the feed, who marked it, whom a private post went to, and every action this account has", async () => {
  const view = (await json("post-read", "view", "14", "--class", ACTIVE)).out;
  const cls = site.classes[ACTIVE]!;
  const count = cls.posts.length;
  const at = cls.posts.findIndex((one) => one.nr === 14);
  assert.equal(view.feed_place.position, `${at + 1} of ${count} in Date - Newest, under Last Week`);
  assert.equal(view.feed_place.above, "@13 Sample note");
  assert.equal(view.feed_place.below, "@15 Sample changed note");
  assert.match(view.feed_place.around, /feed --around 14 --class kfakeclass0001/);
  assert.equal(view.page, "https://piazza.com/class/kfakeclass0001/post/14");
  assert.equal(view.place, undefined, "no list held it yet");
  // Opened from a list, it says its row there, and the feed's neighbours are not said twice.
  const { out: list } = await json("post-read", "similar", "sort", "--class", ACTIVE);
  const [first] = list.posts;
  const opened = (await json("post-read", "view", first.id, "--class", ACTIVE)).out;
  assert.match(opened.place.in, /^posts that may be similar to 'sort' in class kfakeclass0001/);
  assert.equal(opened.place.row, `1 of the ${list.posts.length} shown`);
  assert.deepEqual(Object.keys(opened.feed_place), ["position", "around"]);
  // The same number in another class is another post.
  const elsewhere = await json("post-read", "view", first.id, "--class", INACTIVE);
  assert.equal(elsewhere.out.place, undefined);

  const mine = ugly(80, "<p>For the staff and one student.</p>", []);
  Object.assign(mine, { status: "private", my_favorite: true, num_favorites: 3, is_bookmarked: true, is_tag_good: true, tag_good_arr: [STUDENT, OTHER], config: { editor: "rte", feed_groups: `instr_${ACTIVE},${OTHER},${STUDENT}` } });
  const shown = (await json("post-read", "view", "80", "--class", ACTIVE)).out;
  // The author is among the recipients on the site; the page shows the others.
  assert.equal(shown.post.visible_to, "private: Instructors, Sample Student");
  assert.equal(shown.post.favorites, "3 (yours among them)");
  assert.equal(shown.post.good_question, "2 (Sample Student, Other Student; yours among them)");
  const commands = (shown.actions as Array<{ command: string }>).map((one) => one.command.replace(/^pz-axi /, "").replace(` --class ${ACTIVE}`, ""));
  // The marks that are set are offered as their undo, the others as themselves; a student neither pins nor deletes.
  for (const one of ["post-marks unfavorite 80", "post-marks unfollow 80", "post-marks undo-good 80", "post-marks archive 80", "post-read mark-unread 80", "post-marks flag 80", "post-read timeline 80", "post-read draw 80 --out <file.html>"]) assert.ok(commands.includes(one), `${one} in ${commands.join(" | ")}`);
  assert.ok(!commands.some((one) => /pin|delete/.test(one)), commands.join(" | "));
});

test("post-read view in an inactive class offers what the site still takes there and names what it refuses", async () => {
  world.fake.restore();
  const view = (await json("post-read", "view", "5", "--class", INACTIVE)).out;
  const commands = (view.actions as Array<{ command: string }>).map((one) => one.command).join("\n");
  assert.match(commands, /post-marks favorite 5/);
  assert.match(commands, /post-marks archive 5/);
  assert.doesNotMatch(commands, /discussion|post-write|post-marks (?:good|follow)|mark-unread/);
  assert.match(view.unavailable[0], /follow up.*follow it.*Class is no longer active/);
});

test("post-read timeline tells every change and reply in time order, newest first on demand, and cuts a page of it", async () => {
  const all = (await json("post-read", "timeline", "12", "--class", ACTIVE)).out;
  const times = (all.events as Array<{ when: string }>).map((one) => one.when);
  assert.deepEqual(times, [...times].sort());
  assert.equal(all.last_activity, times.at(-1));
  assert.match(all.events[0].what, /posted the question/);
  assert.equal(all.events[0].who, "Sample Student");
  const edited = (all.events as Loose[]).find((one) => /edited the question/.test(one.what));
  assert.match(edited?.text, /\{\+Edited to add details\.\+\}/);
  assert.ok((all.events as Loose[]).some((one) => one.who === "Anonymous Atom" && one.at === "@12_f2"), JSON.stringify(all.events));
  const newest = (await json("post-read", "timeline", "12", "--newest", "--limit", "2", "--class", ACTIVE)).out;
  assert.equal(newest.events.length, 2);
  assert.equal(newest.events[0].when, times.at(-1));
  assert.match(newest.help.join(" "), /--newest --limit 2 --class kfakeclass0001 --offset 2/);
  assert.deepEqual(unread(ACTIVE), ["kfakepost00013"]);
});

test("post-read history --answer lists the versions of an answer with what changed, and says when there is no answer", async () => {
  const students = (await json("post-read", "history", "12", "--answer", "students", "--class", ACTIVE)).out;
  assert.match(students.view, /history of the students' answer of post @12/);
  assert.equal(students.count, "2 of 2 versions");
  assert.match(students.versions[0].changed, /second version/);
  assert.equal(students.versions[1].changed, "(first version)");
  const none = await json("post-read", "history", "14", "--answer", "instructors", "--class", ACTIVE);
  assert.match(none.stdout, /no instructors' answer|has no .*answer/i);
});

test("a class goes by its number or its name wherever an id is accepted, and a number that two classes share lists both", async () => {
  const byNumber = (await json("post-read", "view", "12", "--class", "sample 101")).out;
  assert.equal(byNumber.view, `post @12 in class ${ACTIVE}`);
  const second = await json("post-read", "view", "5", "--class", "SAMPLE 102");
  assert.match(second.out.view ?? second.stdout, new RegExp(INACTIVE));
  const both = await json("post-read", "view", "5", "--class", "sample");
  assert.equal(both.code, 2, both.stdout);
  assert.match(both.stdout, new RegExp(ACTIVE));
  assert.match(both.stdout, new RegExp(INACTIVE));
  const none = await json("post-read", "view", "5", "--class", "no such course");
  assert.equal(none.code, 2, none.stdout);
  assert.match(none.stdout, /no such course/);
  // `config set class` keeps the id, whatever was typed.
  const saved = await world.run(["config", "set", "class", "Sample 101"]);
  assert.equal(saved.code, 0, saved.stdout);
  assert.match(saved.stdout, new RegExp(ACTIVE));
  await world.run(["config", "unset", "class"]);
});

test("post-read draw writes one HTML file with formulas, code and pictures inside, lets nothing of a post run or load, and keeps the unread mark", async () => {
  const folder = mkdtempSync(join(tmpdir(), "pz-draw-"));
  // An earlier test's `restore` dropped the selection of the redirect (fake.ts).
  world.fake.select("post-read.redirect-s3", Number.MAX_SAFE_INTEGER);
  const cls = site.classes[ACTIVE];
  const rich = cls?.posts.find((one) => one.nr === 12) as Record<string, unknown>;
  const kept = structuredClone(rich);
  const [plot] = Object.keys(site.files).filter((path) => path.endsWith("plot.png"));
  const bytes = site.files[plot as string];
  site.files[plot as string] = '<svg xmlns="http://www.w3.org/2000/svg" width="4" height="4"/>';
  (rich.history as Array<Record<string, unknown>>)[0] = {
    ...(rich.history as Array<Record<string, unknown>>)[0],
    subject: "Ugly &lt;b&gt; $$x_1 &lt; y$$ &amp; more",
    content: `<p onclick="steal()" style="color:red;background:url(https://evil.example/a.png)">Hi <script>alert(1)</script><a href="javascript:alert(2)">link</a> <img src="https://evil.example/pixel.png" alt="px" onerror="alert(3)"></p><iframe src="https://evil.example/frame"></iframe><md>\n**bold** $$\\frac{a}{b}$$ \`$$no$$\` <script>alert(4)</script>\n\n\`\`\`python\nif a < b: pass  # $$c$$\n\`\`\`\n</md>`,
  };
  cls?.unread.add("kfakepost00012");
  const out = join(folder, "deep", "post 12");
  const drawn = await world.run(["post-read", "draw", "12", "--class", ACTIVE, "--out", out]);
  assert.equal(drawn.code, 0, drawn.stdout);
  assert.match(drawn.stdout, /read_state: unread \(the tool marked it unread again/);
  assert.ok(cls?.unread.has("kfakepost00012"));
  assert.match(drawn.stdout, /holds: "1 picture, typeset formulas"/);
  assert.match(drawn.stdout, /pictures_left_out\[1\]: "?https:\/\/evil\.example\/pixel\.png/);
  assert.match(drawn.stdout, /--external-pictures/);

  const html = readFileSync(`${out}.html`, "utf8");
  assert.match(html, /<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src data:; font-src data:">/);
  assert.match(html, /<title>@12 Ugly &lt;b&gt; \$\$x_1 &lt; y\$\$ &amp; more<\/title>/);
  assert.match(html, /<h1>Ugly &lt;b&gt; <span class="katex">[\s\S]*?<\/span> &amp; more<\/h1>/);
  assert.match(html, /<mfrac><mi>a<\/mi><mi>b<\/mi><\/mfrac>/);
  assert.match(html, /<strong>bold<\/strong>/);
  assert.match(html, /<code>\$\$no\$\$<\/code> &lt;script&gt;alert\(4\)&lt;\/script&gt;/, "a formula in code, and a tag the page does not draw, show as typed");
  assert.match(html, /<pre><span class="hljs-keyword">if<\/span> a &lt; b: <span class="hljs-keyword">pass<\/span> {2}<span class="hljs-comment"># \$\$c\$\$<\/span><\/pre>/);
  assert.match(html, /<img src="data:image\/svg\+xml;base64,[\w+/=]+" alt="plot\.png">/);
  assert.match(html, /Followup Discussions[\s\S]*Only with sorted\(\)\./);
  // Nothing runs, and nothing is asked for: the only addresses left are links.
  assert.doesNotMatch(html, /<script|onclick|onerror|javascript:|<iframe|url\((?!data:)/i);
  assert.doesNotMatch(html.replace(/<a href="[^"]*">/g, ""), /(?:src|href)="(?!data:)/);

  // A browser of the machine prints it: here a stand-in that writes what it is asked for.
  const browser = join(folder, "browser");
  writeFileSync(browser, '#!/bin/sh\nfor a in "$@"; do case "$a" in --print-to-pdf=*) printf "%%PDF fake" > "${a#*=}";; --screenshot=*) printf "png fake" > "${a#*=}";; --dump-dom) echo "<html data-tall=\\"1234\\">";; --window-size=*) echo "$a" >> "$0.sizes";; esac; done\n');
  chmodSync(browser, 0o755);
  const printed = await world.run(["post-read", "draw", "12", "--class", ACTIVE, "--out", `${out}.html`, "--pdf", "--png"], { env: { PZ_AXI_BROWSER: browser } });
  assert.equal(printed.code, 0, printed.stdout);
  assert.match(printed.stdout, /replaced/);
  assert.equal(readFileSync(`${out}.pdf`, "utf8"), "%PDF fake");
  assert.equal(readFileSync(`${out}.png`, "utf8"), "png fake");
  assert.match(readFileSync(`${browser}.sizes`, "utf8"), /--window-size=900,1234\n$/, "the picture is as tall as the drawing");

  const alone = join(folder, "alone.html");
  const none = await world.run(["post-read", "draw", "12", "--class", ACTIVE, "--out", alone, "--pdf"], { env: { PZ_AXI_BROWSER: join(folder, "nothing") } });
  assert.equal(none.code, 1);
  assert.match(none.stdout, /not_printed: "?pdf: PZ_AXI_BROWSER names no program that runs/);
  assert.ok(existsSync(alone) && !existsSync(join(folder, "alone.pdf")));

  Object.assign(rich, kept);
  site.files[plot as string] = bytes as string;
  cls?.unread.delete("kfakepost00012");
});

test("post-read view shows the answer a note kept from its time as a question, the number of the reply a file hangs on, and the reading list", async () => {
  const cls = site.classes[ACTIVE];
  const [asked, live] = [12, 16].map((nr) => cls?.posts.find((one) => one.nr === nr) as Record<string, any>) as [Record<string, any>, Record<string, any>];
  const before = structuredClone(live);
  Object.assign(live, { type: "note", config: { editor: "rte", must_read: true } });
  live.children = [structuredClone(asked.children[0]), { ...structuredClone(asked.children[2]), id: "kfakefu00016a" }];
  const reply = live.children[1].children[0];
  live.children[1].children.push({ ...structuredClone(reply), id: "kfakefb00016b", subject: '<p><a href="/redirect/s3?bucket=uploads&prefix=paste%2Fkfake%2Fsecond.pdf">second.pdf</a></p>' });
  try {
    const shown = (await world.run(["post-read", "view", "16", "--class", ACTIVE, "--json"])).json();
    assert.deepEqual(shown.answers.map((one: any) => [one.slot, /from when this was a question/.test(one.note)]), [["Students' Answer", true]]);
    assert.match(shown.answers[0].text, /second version/);
    assert.deepEqual(shown.files.map((one: any) => one.in), ["@16_f1 reply 2"]);
    assert.deepEqual(shown.followups[0].replies.map((one: any) => one.n), [1, 2]);
    assert.match(shown.post.reading_list, /^yes/);
    const plain = (await world.run(["post-read", "view", "13", "--class", ACTIVE, "--json"])).json();
    assert.equal(plain.answers, undefined, "a note that never had an answer says nothing of answers");
  } finally {
    for (const key of Object.keys(live)) delete live[key];
    Object.assign(live, before);
  }
});
