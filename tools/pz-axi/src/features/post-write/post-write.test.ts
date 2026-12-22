import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { openWorld, type TestWorld } from "../../../test/e2e/harness.ts";
import { GROUPS, CLASS, EMPTY, ME, type PostWriteState } from "./fake.ts";

/**
 * End-to-end tests of `pz-axi post-write`: the CLI runs as a subprocess against the fake Piazza of
 * fake.ts, and the tests read what an agent reads and what the fake site received. parity.md names
 * them by title.
 */
let world: TestWorld;
let site: PostWriteState;

const PAGE = "post-write.class-page";
const GET = "content.get";
const CREATE = "post-write.content.create";
const UPDATE = "post-write.content.update";
const DELETE = "post-write.content.delete";
const AUTOSAVE = "post-write.content.auto_save";
const HISTORY = "post-write.content.show_hide_history";
const DUPLICATE = "post-write.content.duplicate";
const SAVE_DRAFT = "network.save_draft";
const DELETE_DRAFT = "post-write.network.delete_draft";
const DRAFTS = "network.get_my_feed-drafts";
const UPLOAD = "generic.upload_paste_file";
const FILES = "post-write.user.get_files";
const REMOVE_FILE = "post-write.user.remove_file";
const PROFILE = "post-logic-api-user_profile.get_profile-61f646";
const ALL = [PAGE, GET, CREATE, UPDATE, DELETE, AUTOSAVE, HISTORY, DUPLICATE, SAVE_DRAFT, DELETE_DRAFT, DRAFTS, UPLOAD, FILES, REMOVE_FILE, PROFILE];

before(async () => {
  world = await openWorld();
  site = world.stateOf<PostWriteState>("post-write");
  await world.signIn();
});

after(async () => {
  const unmatched = world.fake.unmatched.map((r) => `${r.method} ${r.path}`);
  const problems = [...world.fake.problems];
  await world.close();
  assert.deepEqual(unmatched, []);
  assert.deepEqual(problems, []);
});

type Dict = Record<string, any>;
const counts = (): Record<string, number> => Object.fromEntries(ALL.map((id) => [id, world.fake.sent(id).length]));
const delta = (before: Record<string, number>): Record<string, number> => Object.fromEntries(Object.entries(counts()).map(([id, n]) => [id, n - (before[id] ?? 0)]).filter(([, n]) => n !== 0));
const lastParams = (id: string): Dict => (world.fake.sent(id).at(-1)?.body as Dict).params;
const postOf = (nr: number): Dict => site.posts.find((one) => one.nr === nr) as Dict;
const changed = (out: Dict): Record<string, Dict> => Object.fromEntries((out.changed as Dict[]).map((row) => [row.what, row]));
const run = (...args: string[]) => world.run(["post-write", ...args, "--class", CLASS]);

test("post-write create posts a question to the entire class in 2 requests (the class page, the post) and names the new post", async () => {
  const start = counts();
  const result = await run("create", "--summary", "Sample new question", "--body", "Is **this** sorted?", "--folders", "hw1,hw2", "--json");
  assert.equal(result.code, 0, result.stdout);
  assert.deepEqual(delta(start), { [PAGE]: 1, [CREATE]: 1 });
  const sent = lastParams(CREATE);
  assert.equal(sent.nid, CLASS);
  assert.equal(sent.type, "question");
  assert.equal(sent.subject, "Sample new question");
  assert.equal(sent.content, "<md>Is **this** sorted?</md>");
  assert.equal(sent.editor, "md");
  assert.equal(sent.anonymous, "no");
  assert.equal(sent.status, "active");
  assert.deepEqual(sent.config, {});
  assert.deepEqual(sent.folders, ["hw1", "hw2"]);
  assert.match(sent.client_time, /^\d{1,2}\/\d{1,2}\/\d{4}, \d{1,2}:\d{2}:\d{2} [AP]M$/);
  const out = result.json();
  assert.equal(out.outcome, "applied");
  const rows = changed(out);
  assert.equal(rows.post?.after, "@30");
  assert.equal(rows.post_to?.after, "Entire Class");
  assert.equal(rows.folders?.after, "hw1, hw2");
  assert.equal(rows.url?.after, `https://piazza.com/class/${CLASS}/post/30`);
  // The help names the new post, not a placeholder.
  assert.match(out.help.join("\n"), new RegExp(`post-read view 30 --class ${CLASS}`));
  // A note, anonymous to classmates, from the rich text editor.
  const note = await run("create", "--type", "note", "--anonymous", "stud", "--editor", "rte", "--summary", "Sample note", "--body", "<p>Hi</p>", "--folders", "other");
  assert.equal(note.code, 0, note.stdout);
  assert.deepEqual([lastParams(CREATE).type, lastParams(CREATE).anonymous, lastParams(CREATE).editor, lastParams(CREATE).content], ["note", "stud", "rte", "<p>Hi</p>"]);
});

test("post-write create posts privately to instructors, with the account among the recipients", async () => {
  const start = counts();
  const result = await run("create", "--to", "instructors", "--type", "note", "--summary", "Sample private note", "--body", "Just for staff", "--folders", "other");
  assert.equal(result.code, 0, result.stdout);
  assert.deepEqual(delta(start), { [PAGE]: 1, [CREATE]: 1 });
  assert.deepEqual(lastParams(CREATE).config, { feed_groups: `instr_${CLASS},${ME}` });
  assert.match(result.stdout, /effect|post_to,"private: Instructors"/);
  assert.match(result.stdout, /post_to,"private: Instructors"\n/);
  // `class` cannot be mixed with private recipients.
  const mixed = await run("create", "--to", "class,instructors", "--summary", "x", "--folders", "other");
  assert.equal(mixed.code, 2, mixed.stdout);
  assert.match(mixed.stdout, /cannot be combined with private recipients/);
});

test("post-write create --to group:<name> posts to one of the account's groups, refuses another, and group:all posts once per group", async () => {
  const [a, b, c] = GROUPS.map((one) => one.id);
  const start = counts();
  const result = await run("create", "--to", "group:project-a", "--type", "note", "--summary", "Sample group post", "--body", "For the group", "--folders", "other", "--json");
  assert.equal(result.code, 0, result.stdout);
  assert.deepEqual(delta(start), { [PAGE]: 1, [CREATE]: 1 });
  assert.deepEqual(lastParams(CREATE).config, { feed_groups: a });
  assert.deepEqual(lastParams(CREATE).folders, ["other"]);
  assert.equal(result.json().result, `posted a new note to the group "project-a" of class ${CLASS}`);
  assert.equal(changed(result.json()).post_to?.after, "Class Group: project-a");
  assert.equal(changed(result.json()).folders?.after, "other, project-a", "the site files a group post under the group's folder");

  const other = await run("create", "--to", "group:project-c", "--summary", "Sample", "--folders", "other");
  assert.equal(other.code, 1, other.stdout);
  assert.match(other.stdout, /code: FORBIDDEN/);
  assert.match(other.stdout, /offers only the account's own groups \(project-a, project-b\)/);
  const unknown = await run("create", "--to", "group:project-z", "--summary", "Sample", "--folders", "other");
  assert.match(unknown.stdout, /has no group \\?"project-z\\?"; its groups: project-a, project-b, project-c/);
  const mixed = await run("create", "--to", "group:project-a,instructors", "--summary", "Sample", "--folders", "other");
  assert.equal(mixed.code, 2, mixed.stdout);

  // As the page's "All my groups": one post per group of the class's list, the account's or not.
  const all = counts();
  const every = await run("create", "--to", "group:all", "--summary", "Sample for all", "--folders", "other", "--json");
  assert.equal(every.code, 0, every.stdout);
  assert.deepEqual(delta(all), { [PAGE]: 1, [CREATE]: 3 }, "the class page once, then one post per group");
  assert.deepEqual(world.fake.sent(CREATE).slice(-3).map((one) => (one.body as Dict).params.config.feed_groups), [a, b, c]);
  assert.equal(every.json().posted, `3 posts, one per group of class ${CLASS} (All my groups)`);
});

test("post-write create --draft posts a draft for a group to that group, not to the class", async () => {
  const result = await run("create", "--draft", "kpwdraft00002", "--json");
  assert.equal(result.code, 0, result.stdout);
  assert.deepEqual(lastParams(CREATE).config, { feed_groups: GROUPS[1]?.id });
  assert.equal(changed(result.json()).post_to?.after, "Class Group: project-b");
});

test("post-write edit of a group post keeps it in its group and under the group's folder", async () => {
  const result = await run("edit", "26", "--body", "For the group, edited.", "--json");
  assert.equal(result.code, 0, result.stdout);
  assert.deepEqual([lastParams(UPDATE).visibility, lastParams(UPDATE).config], [GROUPS[0]?.id, {}]);
  assert.deepEqual([changed(result.json()).post_to, changed(result.json()).folders], [undefined, undefined], "who sees it and its folders did not change");
  assert.deepEqual(postOf(26).folders, ["hw1", "project-a"]);
  assert.equal((postOf(26).config as Dict).feed_groups, GROUPS[0]?.id);
});

test("post-write create needs a summary and a folder, and sends nothing without them", async () => {
  const start = counts();
  const noSummary = await run("create", "--body", "text", "--folders", "hw1");
  assert.equal(noSummary.code, 2, noSummary.stdout);
  assert.match(noSummary.stdout, /a new post needs --summary/);
  const noFolder = await run("create", "--summary", "Sample", "--body", "text");
  assert.equal(noFolder.code, 2, noFolder.stdout);
  assert.match(noFolder.stdout, /at least one folder/);
  assert.match(noFolder.stdout, /feed folders --class kpwclass00001/);
  assert.deepEqual(delta(start), {});
});

test("post-write create --attach uploads the file and links it at the end of the details; a dry run uploads nothing", async () => {
  const file = join(world.work, "sample-data.csv");
  writeFileSync(file, "a,b\n1,2\n");
  const image = join(world.work, "sample-figure.png");
  writeFileSync(image, "fake png");
  const dry = counts();
  const preview = await run("create", "--summary", "Sample with a file", "--body", "See the file.", "--folders", "hw1", "--attach", file, "--dry-run");
  assert.equal(preview.code, 0, preview.stdout);
  assert.deepEqual(delta(dry), { [PAGE]: 1 });
  assert.match(preview.stdout, /<address of sample-data\.csv, given by the upload when sent>/);
  const start = counts();
  const result = await run("create", "--summary", "Sample with a file", "--body", "See the file.", "--folders", "hw1", "--attach", file, "--attach", image);
  assert.equal(result.code, 0, result.stdout);
  assert.deepEqual(delta(start), { [PAGE]: 1, [UPLOAD]: 2, [CREATE]: 1 });
  const uploads = world.fake.sent(UPLOAD).slice(-2).map((r) => (r.body as Dict).params);
  assert.deepEqual(uploads.map((p) => [p.name, p.type, Buffer.from(p.file, "base64").toString()]).sort(), [["sample-data.csv", "text/csv", "a,b\n1,2\n"], ["sample-figure.png", "image/png", "fake png"]]);
  const content = lastParams(CREATE).content as string;
  assert.match(content, /^<md>See the file\.\n\n\[sample-data\.csv\]\(\/redirect\/s3\?bucket=uploads&prefix=[^)]+sample-data\.csv\)\n\n!\[sample-figure\.png\]\([^)]+\)<\/md>$/);
  assert.match(result.stdout, /attached,"sample-data\.csv, sample-figure\.png"/);
});

test("post-write create --draft posts a saved draft with its own fields and the site drops the draft", async () => {
  const start = counts();
  const result = await run("create", "--draft", "kpwdraft00001");
  assert.equal(result.code, 0, result.stdout);
  assert.deepEqual(delta(start), { [DRAFTS]: 1, [PAGE]: 1, [CREATE]: 1 });
  const sent = lastParams(CREATE);
  assert.deepEqual([sent.draftId, sent.type, sent.subject, sent.content, sent.folders], ["kpwdraft00001", "note", "Sample saved draft", "<md>Draft text.</md>", ["hw2"]]);
  assert.equal(site.drafts[CLASS]?.kpwdraft00001, undefined);
  const again = await run("create", "--draft", "kpwdraft00001");
  assert.equal(again.code, 1, again.stdout);
  assert.match(again.stdout, /has no saved draft kpwdraft00001/);
  assert.match(again.stdout, /code: NOT_FOUND/);
});

test("post-write edit saves a new version with the current revision and keeps what is not given, in 2 requests", async () => {
  const start = counts();
  const result = await run("edit", "21", "--summary", "Sample question to edit (edited)", "--json");
  assert.equal(result.code, 0, result.stdout);
  assert.deepEqual(delta(start), { [GET]: 1, [UPDATE]: 1 });
  const sent = lastParams(UPDATE);
  assert.deepEqual(sent, {
    cid: "kpwpost000021", type: "question", subject: "Sample question to edit (edited)", content: "<md>How do I **sort** a list?</md>", anonymous: "no", editor: "md",
    revision: 1, must_read: false, config: {}, folders: ["hw1"], visibility: "all",
  });
  const out = result.json();
  const rows = changed(out);
  assert.deepEqual([rows.summary?.before, rows.summary?.after], ["Sample question to edit", "Sample question to edit (edited)"]);
  assert.deepEqual([rows.version?.before, rows.version?.after], ["1", "2"]);
  assert.equal(rows.details, undefined, "the details did not change");
  // New details and folders, with a file linked at the end.
  const file = join(world.work, "sample-answer.txt");
  writeFileSync(file, "42\n");
  const more = await run("edit", "@21", "--body", "Second text.", "--folders", "hw2", "--attach", file);
  assert.equal(more.code, 0, more.stdout);
  assert.match(lastParams(UPDATE).content, /^<md>Second text\.\n\n\[sample-answer\.txt\]\([^)]+\)<\/md>$/);
  assert.deepEqual([lastParams(UPDATE).revision, lastParams(UPDATE).folders], [2, ["hw2"]]);
  assert.equal(postOf(21).history_size, 3);
});

test("post-write edit of a private post keeps its recipients", async () => {
  const result = await run("edit", "22", "--body", "<p>Only for instructors, edited.</p>");
  assert.equal(result.code, 0, result.stdout);
  const sent = lastParams(UPDATE);
  assert.equal(sent.visibility, undefined, "visibility \"all\" would make it public");
  assert.deepEqual(sent.config, { feed_groups: `instr_${CLASS},${ME}` });
  assert.equal(sent.editor, "rte");
  assert.equal(sent.revision, 2);
  assert.equal((postOf(22).config as Dict).feed_groups, `instr_${CLASS},${ME}`);
});

test("post-write edit and convert keep a post on the reading list, with its end time and the read-before-posting rule", async () => {
  const list = { must_read: true, must_read_to_post: true, must_read_expire: 1800000000000 };
  const onList = () => Object.fromEntries(Object.entries(postOf(25).config as Dict).filter(([key]) => key in list));
  const edited = await run("edit", "25", "--body", "Read this first, please.");
  assert.equal(edited.code, 0, edited.stdout);
  const { must_read, must_read_to_post, must_read_expire, must_read_reset } = lastParams(UPDATE);
  assert.deepEqual({ must_read, must_read_to_post, must_read_expire, must_read_reset }, { ...list, must_read_reset: undefined });
  assert.deepEqual(onList(), list);
  const converted = await run("convert", "25", "--to", "question");
  assert.equal(converted.code, 0, converted.stdout);
  assert.equal(lastParams(UPDATE).must_read, undefined, "Convert sends no reading-list state, and the site keeps it");
  assert.deepEqual(onList(), list);
  // Removed manually: the site keeps no end time, and the edit says so.
  delete (postOf(25).config as Dict).must_read_expire;
  delete (postOf(25).config as Dict).must_read_to_post;
  assert.equal((await run("edit", "25", "--folders", "hw2")).code, 0);
  assert.deepEqual([lastParams(UPDATE).must_read, lastParams(UPDATE).must_read_reset, lastParams(UPDATE).must_read_expire], [true, true, undefined]);
  assert.deepEqual(onList(), { must_read: true });
});

test("post-write edit says no-op when nothing changes, and a conflict when the post changed meanwhile", async () => {
  const start = counts();
  const same = await run("edit", "22", "--body", "<p>Only for instructors, edited.</p>");
  assert.equal(same.code, 0, same.stdout);
  assert.match(same.stdout, /outcome: no-op/);
  assert.deepEqual(delta(start), { [GET]: 1 });
  site.stale.add("kpwpost000023");
  const raced = await run("edit", "23", "--summary", "Sample duplicate question (edited)");
  assert.equal(raced.code, 1, raced.stdout);
  assert.match(raced.stdout, /@23 changed while it was being edited \(it has 2 versions now\): the site kept it as it is/);
  assert.match(raced.stdout, /retry: "yes: run the command again/);
  assert.equal(String((postOf(23).history as Dict[])[0]?.subject), "Sample duplicate question");
  const nothing = await run("edit", "23");
  assert.equal(nothing.code, 2, nothing.stdout);
  assert.match(nothing.stdout, /nothing to change/);
  const missing = await run("edit", "99", "--summary", "x");
  assert.equal(missing.code, 1, missing.stdout);
  assert.match(missing.stdout, /cannot be found/);
});

test("post-write delete deletes a post by number in 2 requests and says NOT_FOUND for a deleted one", async () => {
  const fresh = await run("create", "--summary", "Sample to delete", "--folders", "hw1", "--json");
  const nr = Number(String(changed(fresh.json()).post?.after).slice(1));
  const start = counts();
  const result = await run("delete", String(nr));
  assert.equal(result.code, 0, result.stdout);
  assert.deepEqual(delta(start), { [GET]: 1, [DELETE]: 1 });
  assert.equal(lastParams(DELETE).cid, postOf(nr).id);
  assert.match(result.stdout, new RegExp(`result: deleted @${nr} of class ${CLASS}`));
  assert.match(result.stdout, /status,active,deleted/);
  assert.equal(postOf(nr).status, "deleted");
  const gone = await run("delete", "24");
  assert.equal(gone.code, 1, gone.stdout);
  assert.match(gone.stdout, /@24 of class kpwclass00001 was deleted/);
  assert.match(gone.stdout, /code: NOT_FOUND/);
});

test("post-write draft-save saves a new draft in 2 requests (the class page for the folders) and saves over one with --draft", async () => {
  const start = counts();
  const result = await run("draft-save", "--summary", "Sample draft", "--body", "Half written", "--folders", "hw1", "--to", "instructors", "--json");
  assert.equal(result.code, 0, result.stdout);
  assert.deepEqual(delta(start), { [PAGE]: 1, [SAVE_DRAFT]: 1 });
  const form = lastParams(SAVE_DRAFT).draft;
  assert.equal(form.content, "<md>Half written</md>");
  assert.equal(form.txt.post_summary, "Sample draft");
  assert.deepEqual(form.selectedPrivateUsers, { [`instr_${CLASS}`]: 1 });
  assert.deepEqual([form.btn.post_type_question, form.btn.individual_members, form.btn.entire_group], [true, true, false]);
  assert.equal(form.id, undefined);
  const out = result.json();
  const id = String(changed(out).draft?.after);
  assert.ok(site.drafts[CLASS]?.[id], "the draft is saved");
  assert.match(out.help.join("\n"), new RegExp(`draft-delete ${id}`));
  const over = await run("draft-save", "--draft", id, "--summary", "Sample draft (2)", "--folders", "hw1");
  assert.equal(over.code, 0, over.stdout);
  assert.equal(lastParams(SAVE_DRAFT).draft.id, id);
  assert.equal((site.drafts[CLASS]?.[id] as Dict | undefined)?.txt?.post_summary, "Sample draft (2)");
  const empty = await run("draft-save", "--folders", "hw1");
  assert.equal(empty.code, 2, empty.stdout);
  assert.match(empty.stdout, /a draft needs --summary or --body/);
});

test("post-write draft-delete deletes a draft in 2 requests and says NOT_FOUND, with the drafts, for an unknown id", async () => {
  const saved = await run("draft-save", "--summary", "Sample draft to delete", "--json");
  const id = String(changed(saved.json()).draft?.after);
  const start = counts();
  const result = await run("draft-delete", id);
  assert.equal(result.code, 0, result.stdout);
  assert.deepEqual(delta(start), { [DRAFTS]: 1, [DELETE_DRAFT]: 1 });
  assert.deepEqual(lastParams(DELETE_DRAFT), { id, nid: CLASS });
  assert.match(result.stdout, /draft,saved,deleted/);
  assert.equal(site.drafts[CLASS]?.[id], undefined);
  const missing = await run("draft-delete", "kpwnodraft001");
  assert.equal(missing.code, 1, missing.stdout);
  assert.match(missing.stdout, /has no saved draft kpwnodraft001; its drafts: kpwdraft\d+ \(Sample draft \(2\)\)"/);
  const none = await world.run(["post-write", "draft-delete", "kpwnodraft001", "--class", EMPTY]);
  assert.match(none.stdout, /it has no saved drafts/);
});

test("post-write edit-draft saves and discards the editor's draft of an edit, in 2 requests", async () => {
  const start = counts();
  const result = await run("edit-draft", "21", "--body", "Half an edit");
  assert.equal(result.code, 0, result.stdout);
  assert.deepEqual(delta(start), { [GET]: 1, [AUTOSAVE]: 1 });
  assert.deepEqual(lastParams(AUTOSAVE), { network_id: CLASS, cid: "kpwpost000021", type: "self", revision: 3, editor: "md", body: "<md>Half an edit</md>" });
  assert.match(result.stdout, /draft,none,"saved: Half an edit"/);
  const followup = await run("edit-draft", "21", "--for", "followup", "--body", "A followup to come");
  assert.equal(followup.code, 0, followup.stdout);
  assert.deepEqual([lastParams(AUTOSAVE).type, lastParams(AUTOSAVE).revision], ["followup", 0]);
  const discard = await run("edit-draft", "21", "--discard");
  assert.equal(discard.code, 0, discard.stdout);
  assert.equal(lastParams(AUTOSAVE).body, null);
  assert.match(discard.stdout, /draft,"saved: Half an edit",none/);
  assert.deepEqual(Object.keys(postOf(21).drafts as Dict), ["followup"]);
  const again = await run("edit-draft", "21", "--discard");
  assert.match(again.stdout, /@21 holds no draft of the post's edit \(no-op\)/);
  const both = await run("edit-draft", "21", "--discard", "--body", "x");
  assert.equal(both.code, 2, both.stdout);
  assert.match(both.stdout, /give --discard or --body, not both/);
});

test("post-write upload uploads a file in one request and prints the links to put in a text", async () => {
  const file = join(world.work, "sample upload.txt");
  writeFileSync(file, "hello\n");
  const start = counts();
  const result = await run("upload", file, "--json");
  assert.equal(result.code, 0, result.stdout);
  assert.deepEqual(delta(start), { [UPLOAD]: 1 });
  assert.deepEqual([lastParams(UPLOAD).name, lastParams(UPLOAD).type, lastParams(UPLOAD).nid], ["sample upload.txt", "text/plain", CLASS]);
  const rows = changed(result.json());
  assert.match(String(rows.url?.after), /^https:\/\/piazza\.com\/redirect\/s3\?bucket=uploads&prefix=.+sample%20upload\.txt$/);
  assert.match(String(rows.markdown_link?.after), /^\[sample upload\.txt\]\(\/redirect\/s3\?[^)]+\)$/);
  assert.match(String(rows.html_link?.after), /^<p><a href="\/redirect\/s3\?bucket=uploads&amp;prefix=[^"]+" target="_blank" rel="noopener">sample upload\.txt<\/a><\/p>$/);
  const missing = await run("upload", join(world.work, "no-such-file.txt"));
  assert.equal(missing.code, 1, missing.stdout);
  assert.match(missing.stdout, /cannot read the file to upload .*no-such-file\.txt: ENOENT/);
});

test("post-write files lists the account's uploads newest first in one request, and says so when there are none", async () => {
  const start = counts();
  const result = await world.run(["post-write", "files", "--class", CLASS]);
  assert.equal(result.code, 0, result.stdout);
  assert.deepEqual(delta(start), { [FILES]: 1 });
  const total = Object.keys(site.files[CLASS] ?? {}).length;
  assert.match(result.stdout, new RegExp(`count: ${total} of ${total} files`));
  assert.match(result.stdout, /files\[\d+\]\{id,name,size,uploaded,url\}:/);
  const order = [...result.stdout.matchAll(/^\s+(kpw\w+),/gm)].map((m) => m[1]);
  assert.deepEqual(order.slice(-2), ["kpwfile000002", "kpwfile000001"], "the older uploads come last");
  assert.match(result.stdout, /kpwfile000002,sample-plot\.png,2\.0 KB,"2026-12-02 10:30 UTC","https:\/\/piazza\.com\/redirect\/s3/);
  const none = await world.run(["post-write", "files", "--class", EMPTY]);
  assert.equal(none.code, 0, none.stdout);
  assert.match(none.stdout, /files: 0 files uploaded by this account in class kpwclass00002/);
  assert.match(none.stdout, /post-write upload <file> --class kpwclass00002/);
});

test("post-write file-remove removes an upload by name in 2 requests and says NOT_FOUND for an unknown one", async () => {
  const start = counts();
  const result = await run("file-remove", "sample-notes.txt");
  assert.equal(result.code, 0, result.stdout);
  assert.deepEqual(delta(start), { [FILES]: 1, [REMOVE_FILE]: 1 });
  assert.deepEqual(lastParams(REMOVE_FILE), { nid: CLASS, fid: "kpwfile000001" });
  assert.match(result.stdout, /file,in the uploads,removed/);
  assert.match(result.stdout, /still downloadable from https:\/\/piazza\.com\/redirect\/s3/);
  const again = await run("file-remove", "sample-notes.txt");
  assert.equal(again.code, 1, again.stdout);
  assert.match(again.stdout, /no uploaded file 'sample-notes\.txt' in class kpwclass00001; its files: /);
  assert.match(again.stdout, /code: NOT_FOUND/);
});

test("post-write history hides and shows the edit history in 2 requests, no-op when it already is so", async () => {
  const start = counts();
  const hide = await run("history", "21", "--hide");
  assert.equal(hide.code, 0, hide.stdout);
  assert.deepEqual(delta(start), { [GET]: 1, [HISTORY]: 1 });
  assert.deepEqual(lastParams(HISTORY), { cid: "kpwpost000021", hide: "yes" });
  assert.match(hide.stdout, /edit_history,shown,hidden/);
  assert.ok((postOf(21).tags as string[]).includes("no_history"));
  const again = await run("history", "21", "--hide");
  assert.match(again.stdout, /the edit history of @21 is already hidden \(no-op\)/);
  const show = await run("history", "21", "--show");
  assert.equal(lastParams(HISTORY).hide, "no");
  assert.match(show.stdout, /edit_history,hidden,shown/);
  const neither = await run("history", "21");
  assert.equal(neither.code, 2, neither.stdout);
  assert.match(neither.stdout, /give --hide or --show/);
});

test("post-write convert makes a question a note and back in 2 requests, no-op when it already is one", async () => {
  const start = counts();
  const result = await run("convert", "23", "--to", "note");
  assert.equal(result.code, 0, result.stdout);
  assert.deepEqual(delta(start), { [GET]: 1, [UPDATE]: 1 });
  // The page's Convert sends this smaller form.
  assert.deepEqual(lastParams(UPDATE), { cid: "kpwpost000023", subject: "Sample duplicate question", content: "<md>Someone else's edit.</md>", anonymous: "no", type: "note", editor: "md", revision: 2 });
  assert.match(result.stdout, /type,question,note/);
  assert.equal(postOf(23).type, "note");
  const same = await run("convert", "23", "--to", "note");
  assert.match(same.stdout, /@23 is already a note \(no-op\)/);
  const back = await run("convert", "23", "--to", "question");
  assert.match(back.stdout, /type,note,question/);
  const noTarget = await run("convert", "23");
  assert.equal(noTarget.code, 2, noTarget.stdout);
});

test("post-write duplicate merges a question into another post: 2 requests by ids, 3 by numbers", async () => {
  const a = await run("create", "--summary", "Sample duplicate target", "--folders", "hw1", "--json");
  const b = await run("create", "--summary", "Sample duplicate copy", "--body", "Same as the other", "--folders", "hw1", "--json");
  const into = changed(a.json());
  const dupe = changed(b.json());
  const byNumber = counts();
  const preview = await run("duplicate", String(dupe.post?.after), "--of", String(into.post?.after), "--dry-run");
  assert.equal(preview.code, 0, preview.stdout);
  // One read of the feed names both posts; neither is opened.
  assert.deepEqual(delta(byNumber), { [DRAFTS]: 1 });
  assert.match(preview.stdout, /target: "@\d+ \\"Sample duplicate copy\\"/);
  assert.match(preview.stdout, /effect: merge @\d+ into @\d+ for good/);
  const start = counts();
  const result = await run("duplicate", String(dupe.id?.after), "--of", String(into.id?.after), "--message", "Asked before");
  assert.equal(result.code, 0, result.stdout);
  // The feed gives the titles of both for the target.
  assert.deepEqual(delta(start), { [DRAFTS]: 1, [DUPLICATE]: 1 });
  assert.deepEqual(lastParams(DUPLICATE), { cid_dupe: dupe.id?.after, cid_to: into.id?.after, msg: "Asked before" });
  const target = site.posts.find((one) => one.id === into.id?.after) as Dict;
  assert.match(String((target.children as Dict[])[0]?.subject), /^Sample duplicate copy\n<md>Same as the other<\/md>$/);
  // By numbers: both posts are opened first, in parallel.
  const c = changed((await run("create", "--summary", "Sample copy 2", "--folders", "hw1", "--json")).json());
  const numbers = counts();
  const merged = await run("duplicate", String(c.post?.after).slice(1), "--of", String(into.post?.after).slice(1));
  assert.equal(merged.code, 0, merged.stdout);
  assert.deepEqual(delta(numbers), { [GET]: 2, [DUPLICATE]: 1 });
  assert.match(merged.stdout, /merged,@\d+ left the feed and is now a followup of @\d+/);
  const self = await run("duplicate", "21", "--of", "@21");
  assert.equal(self.code, 2, self.stdout);
  assert.match(self.stdout, /a post cannot be a duplicate of itself/);
});

test("post-write dry runs send nothing and never open the post (which would mark it read): only the class page or the feed is read", async () => {
  const file = join(world.work, "sample-dry.txt");
  writeFileSync(file, "dry\n");
  const runs: string[][] = [
    ["create", "--summary", "Sample", "--folders", "hw1", "--to", "instructors", "--attach", file],
    ["create", "--draft", "kpwdraft09999"],
    ["edit", "21", "--summary", "Sample (dry)", "--attach", file],
    ["edit", "21", "--body", "New text"],
    ["delete", "21"],
    ["draft-save", "--summary", "Sample dry draft"],
    ["draft-delete", "kpwdraft09999"],
    ["edit-draft", "21", "--body", "Half"],
    ["edit-draft", "21", "--discard", "--for", "followup"],
    ["upload", file],
    ["file-remove", "sample-plot.png"],
    ["history", "21", "--hide"],
    ["convert", "21", "--to", "note"],
    ["duplicate", "21", "--of", "23"],
  ];
  for (const args of runs) {
    const start = counts();
    const result = await run(...args, "--dry-run");
    assert.equal(result.code, 0, `${args.join(" ")}: ${result.stdout}`);
    assert.match(result.stdout, /^dry_run: nothing was sent/m, args.join(" "));
    const reads = Object.keys(delta(start));
    assert.deepEqual(reads.filter((id) => id !== PAGE && id !== DRAFTS), [], args.join(" "));
  }
  const edit = await run("edit", "21", "--body", "New text", "--dry-run");
  assert.match(edit.stdout, /cid: "<id of @21, read when sent>"/);
  assert.match(edit.stdout, /revision: "<the post's number of versions, read when sent>"/);
  assert.match(edit.stdout, /content: "<\\"New text\\" in the post's editor \(inside <md> for a Markdown post\)>"/);
  const byId = await run("history", "kpwpost000021", "--show", "--dry-run");
  assert.match(byId.stdout, /cid: kpwpost000021\n\s+hide: no/);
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

test("post-write: a write takes parent/child, refuses a folder the class lacks with the list, and is not `applied` when the site leaves a folder out", async () => {
  site.folders = ["hw1", "hw2", "other", "unit\u2215week_1"];
  const start = world.fake.sent(CREATE).length;
  const unknown = await json("post-write", "create", "--summary", "deneme", "--body", "x", "--folders", "hw1,olmayan", "--class", CLASS);
  assert.equal(unknown.code, 1, unknown.stdout);
  assert.match(unknown.stdout, /has no folder 'olmayan'/);
  assert.match(unknown.stdout, /Its folders: hw1, hw2, other, unit\/week_1/);
  assert.equal(world.fake.sent(CREATE).length, start);
  const sub = await json("post-write", "create", "--summary", "deneme", "--body", "x", "--folders", "unit/week_1", "--class", CLASS);
  assert.equal(sub.out.outcome, "applied", sub.stdout);
  assert.deepEqual(lastParams(CREATE).folders, ["unit\u2215week_1"]);
  // The site files the post under the parent as well: that is as asked, and shown.
  assert.ok(sub.out.changed.some((one: Record<string, string>) => one.what === "folders" && one.after === "unit, unit/week_1"), sub.stdout);
  site.loses = ["hw2"];
  const lost = await json("post-write", "create", "--summary", "deneme", "--body", "x", "--folders", "hw1,hw2", "--class", CLASS);
  assert.equal(lost.out.outcome, "unknown", lost.stdout);
  assert.match(lost.out.note, /not as asked: folders is "hw1", asked for "hw1, hw2"/);
  const edit = await json("post-write", "edit", "21", "--folders", "hw1,hw2", "--class", CLASS);
  assert.equal(edit.out.outcome, "unknown", edit.stdout);
  site.loses = [];
  const editUnknown = await json("post-write", "edit", "21", "--folders", "olmayan", "--class", CLASS);
  assert.equal(editUnknown.code, 1, editUnknown.stdout);
});

test("post-write create: what the write reads back holds the text before and after a Markdown block", async () => {
  const made = await json("post-write", "create", "--summary", "deneme", "--editor", "rte", "--body", "<p>Before it</p><md>**block**</md><p>after it</p>", "--folders", "hw1", "--class", CLASS);
  assert.equal(made.out.outcome, "applied", made.stdout);
  assert.match(JSON.stringify(made.out.changed), /Before it \*\*block\*\* after it/);
});

test("post-write create: text with `<` reaches the readers whole, and HTML the site would take apart is refused", async () => {
  {
    const text = "if a<b and c>d use List<String>";
    const made = await json("post-write", "create", "--summary", "Map<K,V> deneme", "--body", text, "--folders", "hw1", "--class", CLASS);
    assert.equal(made.out.outcome, "applied", made.stdout);
    // What the site kept, once it is done with it: the Markdown source whole, the summary with its entities.
    const kept = (site.posts.at(-1) as Record<string, any>).history[0];
    assert.equal(kept.subject, "Map&lt;K,V> deneme");
    assert.equal(kept.content.replaceAll("&lt;", "<"), `<md>${text}</md>`);
    assert.ok(made.stdout.includes("Map<K,V> deneme"), made.stdout);
  }
  // HTML is the author's own: what the site would take out of it is refused with the reason.
  const html = await json("post-write", "create", "--summary", "deneme", "--editor", "rte", "--body", "<p>if a<b and c>d</p>", "--folders", "hw1", "--class", CLASS);
  assert.equal(html.code, 2, html.stdout);
  assert.match(html.stdout, /the site would drop it/);
});

test("post-write: a summary of more than 100 characters is refused before anything is sent, in a dry run too, by every command that takes one", async () => {
  const long = "x".repeat(101);
  const start = world.fake.sent(CREATE).length;
  for (const args of [
    ["post-write", "create", "--summary", long, "--body", "x", "--folders", "hw1"],
    ["post-write", "create", "--summary", long, "--body", "x", "--folders", "hw1", "--dry-run"],
    ["post-write", "edit", "21", "--summary", long, "--dry-run"],
    ["post-write", "draft-save", "--summary", long, "--dry-run"],
  ]) {
    const refused = await json(...args, "--class", CLASS);
    assert.equal(refused.code, 2, `${args.join(" ")}: ${refused.stdout}`);
    assert.match(refused.stdout, /the summary has 101 characters/);
  }
  assert.equal(world.fake.sent(CREATE).length, start);
  assert.equal((await json("post-write", "create", "--summary", "x".repeat(100), "--body", "x", "--folders", "hw1", "--dry-run", "--class", CLASS)).code, 0);
});

test("post-write: a target shows the course number and the post's title, in a dry run too, and a number the feed lacks shows before anything is sent", async () => {
  const dry = await json("post-write", "delete", "23", "--class", CLASS, "--dry-run");
  assert.equal(dry.out.target, `@23 "Sample duplicate question" in class ${CLASS} (SAMPLE 101)`);
  const none = await json("post-write", "delete", "999", "--class", CLASS, "--dry-run");
  assert.match(none.out.target, /@999 \(the feed lists no such post: check the number\)/);
  const created = await json("post-write", "create", "--summary", "deneme", "--body", "x", "--folders", "hw1", "--class", CLASS, "--dry-run");
  assert.match(created.out.target, /\(SAMPLE 101\)/);
});

test("post-write edit: an empty --body does not empty a post; --empty-body says it on purpose", async () => {
  const refused = await json("post-write", "edit", "21", "--body", "", "--class", CLASS);
  assert.equal(refused.code, 2, refused.stdout);
  assert.match(refused.stdout, /--empty-body/);
});

test("post-write duplicate says which of the two posts is missing", async () => {
  const missing = await json("post-write", "duplicate", "23", "--of", "9999", "--class", CLASS);
  assert.equal(missing.code, 1, missing.stdout);
  assert.match(missing.out.error, new RegExp(`^@9999 of class ${CLASS} cannot be found$`));
});

/** Text a reader must get back character for character: tags that are none, entities, Markdown signs, a block's own marker, other scripts. */
const TYPED = "if a<b and c>d, List<String> & &lt; &amp; stay\n  *star* _under_ `code` # not a title\n\ttab | pipe | <md>no block</md> <b>not bold</b> </div>\n\n- \"q\" 'q' \\n %s ${x} \u6f22\u5b57 \u05e2\u05d1\u05e8\u05d9\u05ea \ud83c\udf89\n1. $5 and $6";
const SENT = TYPED.replace("&lt; &amp;", "&amp;lt; &amp;amp;").replace(/<(?=[a-z/])/gi, "&lt;");

test("post-write create and edit --text: every character arrives as typed, whatever Markdown or HTML it looks like", async () => {
  const made = await run("create", "--summary", "Typed text", "--text", TYPED, "--folders", "hw1", "--json");
  assert.equal(made.code, 0, made.stdout);
  const sent = lastParams(CREATE);
  assert.equal(sent.editor, "plain");
  assert.equal(sent.content, SENT);
  const nr = Number(String(changed(made.json()).post?.after).slice(1));
  // An edit with --text turns a Markdown post into a plain text one.
  const edited = await run("edit", String(nr), "--text", `${TYPED}\nand a<c`, "--json");
  assert.equal(edited.code, 0, edited.stdout);
  assert.equal((postOf(nr).history as Dict[])[0]?.content, `${SENT}\nand a&lt;c`);
  assert.equal(postOf(nr).config.editor, "plain");
  const two = await run("create", "--summary", "x", "--text", "a", "--body", "b", "--folders", "hw1");
  assert.equal(two.code, 2);
  assert.match(two.stdout, /one of --body, --body-file and --text/);
  const wrong = await run("create", "--summary", "x", "--text", "a", "--editor", "md", "--folders", "hw1");
  assert.equal(wrong.code, 2);
  assert.match(wrong.stdout, /--text is plain text, --editor md is not/);
  // The page's own plain text editor (--editor plain) still knows its <md> block.
  assert.equal((await run("create", "--summary", "Block", "--editor", "plain", "--body", "a<b <md>**x**</md>", "--folders", "hw1")).code, 0);
  assert.equal(lastParams(CREATE).content, "a&lt;b <md>**x**</md>");
});
