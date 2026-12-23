import assert from "node:assert/strict";
import { test } from "node:test";
import { bench, changed, ids } from "../../../test/e2e/bench.ts";
import { NOTE, OWN, REPLY, worldOf, type Substack } from "../../../test/e2e/substack.ts";

const it = bench("note");
const site = (): Substack => worldOf(it.world.fake);

test("note view: the whole note, its poll and picture, the first replies, and what can be done with it", async () => {
  const one = await it.ok("view", `c-${NOTE}`);
  assert.equal(one.note.text, "Which wood?\n\nTell me.");
  assert.equal(one.note.has.length, 2);
  assert.deepEqual(one.replies.map((row: any) => [row.id, row.level, row.answers]), [["c-702", 1, "it"], ["c-712", 2, "c-702"]]);
  assert.ok(one.actions.some((act: any) => /note vote c-701/.test(act.command)));
  const reply = await it.ok("view", "https://substack.com/@herb_ann/note/c-702");
  assert.match(JSON.stringify(reply), /c-701/);
  const own = await it.ok("view", `c-${OWN}`);
  assert.ok(own.actions.some((act: any) => /note delete/.test(act.command)));
  // Ann lets nobody answer; a comment under a post is answered by another command than a note.
  assert.match(JSON.stringify(reply.unavailable), /reply: the writer/);
  assert.ok(!reply.actions.some((act: any) => act.action === "answer it"));
  const under = await it.ok("view", "c-705");
  assert.ok(under.actions.some((act: any) => act.command === 'substack-axi post comment p-901 --to c-705 --text "<text>"'));
  assert.match(JSON.stringify((await it.ok("replies", "c-705")).view), /comment c-705/);
  assert.match(JSON.stringify((await it.no("NOT_FOUND", "view", "c-1")).help), /people notes/);
  await it.no("VALIDATION_ERROR", "view", "hello");
});

test("note view --translate gives the text in the reader's language and says so", async () => {
  const one = await it.ok("view", `c-${NOTE}`, "--translate", "--replies", "0");
  assert.equal(one.note.text, "Which wood floats best? (translated)");
  assert.match(one.note.language, /translated by Substack into en/);
  assert.equal(one.replies, "not printed: 6");
  const own = await it.ok("view", "c-704", "--translate", "--replies", "0");
  assert.equal(own.comment.text, "My own comment");
  assert.match(own.comment.language, /^en, not translated: Substack gives no translation/);
});

test("the replies to the end, who liked it, who restacked it with which words, and the numbers of an own note", async () => {
  assert.deepEqual(ids(await it.rows("replies", `c-${NOTE}`, "--all")), ["c-702", "c-712", "c-713"]);
  // Substack leaves the handle out of this list: the row then carries the person's number and name.
  const likers = await it.ok("likers", `c-${NOTE}`);
  assert.deepEqual(likers.people.map((row: any) => [row.id, row.you]), [["31-ann-herb", "follow"], ["32-bo-sails", "-"]]);
  assert.deepEqual([likers.count, likers.showing], ["2 of 37 people", "all 2 Substack gives here; it counts 37"]);
  assert.match(JSON.stringify(await it.ok("stats", `c-${OWN}`)), /Views.*41|41.*Views/);
});

test("the restacks have those with words and those without, nobody twice, also when read in parts", async () => {
  const all = await it.ok("restacks", `c-${NOTE}`, "--all");
  assert.deepEqual(all.restacks.map((row: any) => [row.id, row.text]), [["c-714", "Good question"], ["c-715", "Mine is oak"], ["33-cem-quiet", "(no words of their own)"]]);
  assert.equal(all.substack_counts, 4);
  const first = await it.ok("restacks", `c-${NOTE}`, "--limit", "1");
  const next = /--after (\S+?)`/.exec(JSON.stringify(first))?.[1] as string;
  assert.deepEqual(ids(await it.rows("restacks", `c-${NOTE}`, "--all", "--after", next)), ["c-715", "33-cem-quiet"]);
});

test("a publication recommended in a note is named, with who recommends it", async () => {
  const pub = (id: number, name: string, subdomain: string, author_name: string): any => ({ id, name, subdomain, custom_domain: null, hero_text: "", author_name });
  const { attachments } = site().notes[OWN];
  site().notes[OWN].attachments = [{ id: "rec-1", type: "publication_recommendation", publicationRecommendation: { id: 5, recommended_publication_id: 502, recommending_publication_id: 501, created_at: "2026-11-19T09:30:00.000Z", description: null, recommendingPublication: pub(501, "Herb Letter", "herbs", "Ann Herb"), recommendedPublication: pub(502, "Ship News", "ships", "Bo Sails") } }];
  assert.deepEqual((await it.ok("view", `c-${OWN}`)).note.has, ['recommendation: Herb Letter recommends the publication ships "Ship News" by Bo Sails']);
  site().notes[OWN].attachments = attachments;
});

test("like, restack, save and notifications, on and back, and no second change", async () => {
  for (const [on, off, set] of [["like", "unlike", site().liked], ["restack", "unrestack", site().restacked]] as const) {
    assert.equal((await it.ok(on, `c-${NOTE}`)).outcome, "applied");
    assert.ok(set.has(`c-${NOTE}`));
    assert.equal((await it.ok(on, `c-${NOTE}`)).outcome, "no-op");
    assert.equal((await it.ok(off, `c-${NOTE}`)).outcome, "applied");
    assert.ok(!set.has(`c-${NOTE}`));
  }
  for (const command of ["save", "unsave", "mute", "unmute"]) await it.ok(command, `c-${NOTE}`);
  assert.deepEqual(site().writes.slice(-4).map((one) => one.of), ["note-save", "note-unsave", "note-mute", "note-unmute"]);
  await it.ok("mute", `c-${NOTE}`, "--for", "8h");
  const until = Date.parse(site().writes.at(-1)!.body.expires_at);
  assert.ok(Math.abs(until - Date.now() - 8 * 3_600_000) < 60_000, "eight hours from now");
});

test("a vote goes to the answer that was named, by its words or its place", async () => {
  await it.no("VALIDATION_ERROR", "vote", `c-${NOTE}`, "Birch");
  const done = await it.ok("vote", `c-${NOTE}`, "pine");
  assert.equal(it.sent("note-vote").optionId, 2);
  assert.equal(changed(done).your_vote, "Pine");
  assert.match(changed(done).poll, /Pine 6 \(your vote\)/);
  await it.no("NOT_FOUND", "vote", `c-${OWN}`, "1");
});

test("an own note is changed with everything that hangs on it kept, and deleted; another's is not", async () => {
  const same = await it.ok("edit", `c-${OWN}`, "--text", "My own note");
  assert.equal(same.outcome, "no-op");
  const done = await it.ok("edit", `c-${OWN}`, "--text", "My **better** note", "--diff");
  assert.equal(done.outcome, "applied", JSON.stringify(done));
  assert.deepEqual(it.sent("note-edit").attachmentIds, ["link-1"]);
  const linked = await it.ok("edit", `c-${OWN}`, "--text", "My [garden](https://garden.example)");
  assert.deepEqual([linked.outcome, changed(linked).text], ["applied", "My garden (https://garden.example)"], JSON.stringify(linked));
  await it.ok("edit", `c-${OWN}`, "--text", "My **better** note");
  await it.ok("edit", "c-704", "--text", "A better comment");
  assert.equal(it.sent("comment-edit").publication_id, 501);
  await it.no("FORBIDDEN", "edit", `c-${NOTE}`, "--text", "Not mine");
  await it.no("FORBIDDEN", "delete", `c-${NOTE}`);
  const dry = await it.ok("delete", `c-${OWN}`, "--dry-run");
  assert.match(JSON.stringify(dry), /better/);
  assert.ok(site().notes[OWN]);
  await it.ok("delete", `c-${OWN}`);
  assert.equal(site().notes[OWN], undefined);
});

test("a new note is kept as a draft and handed to the page, an answer is handed over whole", async () => {
  const dry = await it.ok("post", "--text", "Hello **there**", "--dry-run");
  assert.equal(dry.would_send.operation, "note-draft");
  assert.match(dry.target, /a draft of a note: Hello \*\*there\*\*/);
  assert.equal(it.world.fake.sent("note-draft").length, 0);
  const note = await it.no("NEEDS_BROWSER", "post", "--text", "Hello **there**");
  const id = Object.keys(site().drafts).at(-1);
  assert.match(note.batch[0].input.url, new RegExp(`draftId=${id}$`));
  assert.equal(note.draft.text, "Hello **there**");
  assert.equal(note.prepared, "keeps the note as a draft");
  const before = Object.keys(site().drafts).length;
  const reply = await it.no("NEEDS_BROWSER", "reply", `c-${NOTE}`, "--text", "Oak");
  assert.match(reply.batch[0].input.url, /note\/c-701$/);
  assert.equal(Object.keys(site().drafts).length, before);
  await it.no("FORBIDDEN", "reply", `c-${REPLY}`, "--text", "Closed");
  const comment = await it.no("VALIDATION_ERROR", "reply", "c-705", "--text", "Under a post");
  assert.match(JSON.stringify(comment), /post comment p-901 --to c-705/);
});
