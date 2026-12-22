import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { openWorld, type TestWorld } from "../../../test/e2e/harness.ts";
import { ACTIVE, INACTIVE, ME, type MarksState } from "./fake.ts";

/**
 * End-to-end tests of `pz-axi post-marks`: the CLI runs as a subprocess against the fake Piazza of
 * fake.ts, and the tests read what an agent reads. parity.md names them by title.
 */
let world: TestWorld;
let site: MarksState;

const GET = "content.get";
const LISTS = "network.filter_feed";
const FEED = "network.get_my_feed-drafts";
const MARK_UNREAD = "content.mark_unread";
const ADD = "post-marks.content.add_feedback";
const REMOVE = "post-marks.content.remove_feedback";
const USERS = "post-logic-api-network.get_users-8e4b77";
const IDS = [GET, FEED, LISTS, MARK_UNREAD, ADD, REMOVE, USERS, "post-marks.content.bookmark", "post-marks.content.unbookmark", "post-marks.content.mark_favorite", "post-marks.content.mark_unfavorite", "post-marks.network.del_item", "post-marks.network.add_item", "post-marks.content.report_spam"];

before(async () => {
  world = await openWorld();
  site = world.stateOf<MarksState>("post-marks");
  await world.signIn();
});

after(async () => {
  // Close first: an assertion that fails before `close()` would leave the fake's servers open.
  const unmatched = world.fake.unmatched.map((r) => `${r.method} ${r.path}`);
  const problems = [...world.fake.problems];
  await world.close();
  assert.deepEqual(unmatched, []);
  assert.deepEqual(problems, []);
});

const counts = (): Record<string, number> => Object.fromEntries(IDS.map((id) => [id, world.fake.sent(id).length]));
const delta = (before: Record<string, number>): Record<string, number> => Object.fromEntries(Object.entries(counts()).map(([id, n]) => [id, n - (before[id] ?? 0)]).filter(([, n]) => n !== 0));
const post = (nid: string, nr: number) => site.classes[nid]?.posts.find((one) => one.nr === nr) as Record<string, unknown>;
const child = (nid: string, nr: number, id: string) => {
  for (const c of post(nid, nr).children as Array<Record<string, unknown>>) {
    if (c.id === id) return c;
    for (const r of (c.children as Array<Record<string, unknown>>) ?? []) if (r.id === id) return r;
  }
  throw new Error(`no ${id}`);
};
const run = async (args: string[]) => {
  const result = await world.run(["post-marks", ...args, "--json"]);
  return { code: result.code, out: result.json() as Record<string, any>, stdout: result.stdout };
};

test("post-marks good marks a post as good question, reads it back, and a repeat is a no-op, in 4 requests", async () => {
  const start = counts();
  const done = await run(["good", "21", "--class", ACTIVE]);
  assert.equal(done.code, 0, done.stdout);
  assert.equal(done.out.result, "marked @21 as good question");
  assert.equal(done.out.target, `@21 "Sample question with every part" in class ${ACTIVE} (SAMPLE 101)`);
  assert.equal(done.out.outcome, "applied");
  assert.deepEqual(done.out.changed, [
    { what: "good question", before: "not marked by you", after: "marked by you" },
    { what: "endorsements", before: "1", after: "2" },
  ]);
  assert.match(done.out.as_of, /read back from the site after the request/);
  assert.match(done.out.help[0], /post-marks undo-good 21 --class kfakemarks0001/);
  // The Unread and Updated lists, the post, the mark, the post again: the post was read, and stays so.
  assert.deepEqual(delta(start), { [FEED]: 1, [GET]: 2, [ADD]: 1 });
  assert.deepEqual((world.fake.sent(ADD).at(-1)?.body as { params: unknown }).params, { cid: "kfakemark0021", type: "tag_good" });
  assert.deepEqual(post(ACTIVE, 21).tag_good_arr, [ME, "ktest0000000002"]);

  const again = await run(["good", "@21", "--class", ACTIVE]);
  assert.equal(again.out.outcome, "no-op");
  assert.equal(again.out.result, "@21 is already marked as good question by this account (no-op)");
  assert.equal(world.fake.sent(ADD).length, (start[ADD] ?? 0) + 1, "nothing sent for a no-op");

  const undone = await run(["undo-good", "kfakemark0021", "--class", ACTIVE]);
  assert.equal(undone.out.outcome, "applied", undone.stdout);
  assert.deepEqual(undone.out.changed, [
    { what: "good question", before: "marked by you", after: "not marked by you" },
    { what: "endorsements", before: "2", after: "1" },
  ]);
  assert.deepEqual(post(ACTIVE, 21).tag_good_arr, ["ktest0000000002"]);
  assert.deepEqual([...(site.classes[ACTIVE]?.unread ?? [])], ["kfakemark0022"]);
});

test("post-marks good on an answer, a followup and a reply uses the page's word (thanks!, helpful!, good comment), and undo-good takes it back", async () => {
  const answer = await run(["good", "21", "--answer", "instructors", "--class", ACTIVE]);
  assert.equal(answer.code, 0, answer.stdout);
  assert.equal(answer.out.result, "marked the instructors' answer of @21 as thanks!");
  assert.deepEqual(answer.out.changed, [
    { what: "thanks!", before: "not marked by you", after: "marked by you" },
    { what: "endorsements", before: "0", after: "1" },
  ]);
  assert.deepEqual((world.fake.sent(ADD).at(-1)?.body as { params: unknown }).params, { cid: "kfakemark021i", type: "tag_endorse" });
  // The students' answer was marked already: a no-op, and its undo.
  assert.equal((await run(["good", "21", "--answer", "students", "--class", ACTIVE])).out.outcome, "no-op");
  const undoAnswer = await run(["undo-good", "21", "--answer", "s", "--class", ACTIVE]);
  assert.equal(undoAnswer.out.result, "took back the thanks! mark of the students' answer of @21");
  assert.deepEqual(child(ACTIVE, 21, "kfakemark021s").tag_endorse_arr, []);

  const followup = await run(["good", "@21_f1", "--class", ACTIVE]);
  assert.equal(followup.out.result, "marked @21_f1 as helpful!", followup.stdout);
  assert.deepEqual((world.fake.sent(ADD).at(-1)?.body as { params: unknown }).params, { cid: "kfakemark021a", type: "tag_good" });
  const instructors = await run(["good", "@21_f2", "--class", ACTIVE]);
  assert.equal(instructors.out.result, "marked @21_f2 as good comment");
  const only = await run(["good", "21_if1", "--class", ACTIVE]);
  assert.equal(only.out.target, `@21_if1 (post "Sample question with every part") in class ${ACTIVE} (SAMPLE 101)`);

  const replyByInstructor = await run(["good", "@21_f1", "--reply", "1", "--class", ACTIVE]);
  assert.equal(replyByInstructor.out.result, "marked reply 1 of @21_f1 as good comment", replyByInstructor.stdout);
  const replyByStudent = await run(["good", "@21_f1", "--reply", "2", "--class", ACTIVE]);
  assert.deepEqual(replyByStudent.out.changed, [
    { what: "helpful!", before: "not marked by you", after: "marked by you" },
    { what: "endorsements", before: "1", after: "2" },
  ]);
  const undoReply = await run(["undo-good", "@21_f1", "--reply", "2", "--class", ACTIVE]);
  assert.equal(undoReply.out.outcome, "applied");
  assert.deepEqual(child(ACTIVE, 21, "kfakemark021q").tag_good_arr, ["ktest0000000002"]);
  for (const args of [["21", "--answer", "instructors"], ["@21_f1"], ["@21_f2"], ["@21_if1"], ["@21_f1", "--reply", "1"]]) assert.equal((await run(["undo-good", ...args, "--class", ACTIVE])).out.outcome, "applied", args.join(" "));
});

test("post-marks follow, favorite and archive set the post's mark, their undo puts it back, and a repeat is a no-op", async () => {
  const unfollowed = await run(["unfollow", "21", "--class", ACTIVE]);
  assert.equal(unfollowed.out.result, "stopped following @21", unfollowed.stdout);
  assert.deepEqual(unfollowed.out.changed, [{ what: "following", before: "yes", after: "no" }]);
  assert.equal((await run(["unfollow", "21", "--class", ACTIVE])).out.result, "@21 is not followed by this account (no-op)");
  const followed = await run(["follow", "21", "--class", ACTIVE]);
  assert.deepEqual(followed.out.changed, [{ what: "following", before: "no", after: "yes" }]);
  assert.equal(post(ACTIVE, 21).is_bookmarked, true);

  const starred = await run(["favorite", "24", "--class", ACTIVE]);
  assert.equal(starred.out.result, "added @24 to your favorites", starred.stdout);
  assert.deepEqual(starred.out.changed, [{ what: "favorite", before: "no", after: "yes" }]);
  assert.equal((await run(["favorite", "24", "--class", ACTIVE])).out.outcome, "no-op");
  assert.deepEqual((await run(["unfavorite", "24", "--class", ACTIVE])).out.changed, [{ what: "favorite", before: "yes", after: "no" }]);

  // Archive: the state is the "Posts I Archived" list; the id comes from the feed, so no post is opened.
  let start = counts();
  const archived = await run(["archive", "24", "--class", ACTIVE]);
  assert.equal(archived.out.result, "archived @24", archived.stdout);
  assert.deepEqual(archived.out.changed, [{ what: "archived", before: "no", after: "yes" }]);
  assert.deepEqual(delta(start), { [FEED]: 1, [LISTS]: 2, "post-marks.network.del_item": 1 });
  assert.equal((await run(["archive", "24", "--class", ACTIVE])).out.result, "@24 is already archived (hidden from your feed) (no-op)");
  start = counts();
  const back = await run(["unarchive", "kfakemark0024", "--class", ACTIVE]);
  assert.deepEqual(back.out.changed, [{ what: "archived", before: "yes", after: "no" }]);
  assert.deepEqual(delta(start), { [LISTS]: 2, "post-marks.network.add_item": 1 });
  assert.equal(post(ACTIVE, 24).archived, undefined);
  // An updated post is archived without being opened, as the feed's menu does: its updated mark stays.
  start = counts();
  const updated = await run(["archive", "23", "--class", ACTIVE]);
  assert.equal(updated.out.outcome, "applied", updated.stdout);
  assert.equal(delta(start)[GET], undefined, "the post was not opened");
  assert.deepEqual([...(site.classes[ACTIVE]?.updated ?? [])], ["kfakemark0023"]);
  assert.equal((await run(["unarchive", "23", "--class", ACTIVE])).out.outcome, "applied");
  assert.equal(post(ACTIVE, 23).archived, undefined);
  // A followup has no follow, favorite or archive of its own.
  const wrong = await world.run(["post-marks", "follow", "@21_f1", "--class", ACTIVE]);
  assert.equal(wrong.code, 2, wrong.stdout);
  assert.match(wrong.stdout, /this mark is on a whole post, not on followup @21_f1/);
});

test("post-marks keeps an unread post unread, and does not read an updated one", async () => {
  const start = counts();
  const done = await run(["favorite", "22", "--class", ACTIVE]);
  assert.equal(done.out.outcome, "applied", done.stdout);
  assert.match(done.out.help[1], /read state: unread/);
  // Probe, read, put back; mark; read, put back.
  assert.deepEqual(delta(start), { [FEED]: 1, [MARK_UNREAD]: 3, [GET]: 2, "post-marks.content.mark_favorite": 1 });
  assert.deepEqual([...(site.classes[ACTIVE]?.unread ?? [])], ["kfakemark0022"]);
  assert.equal((await run(["unfavorite", "22", "--class", ACTIVE])).out.outcome, "applied");
  assert.deepEqual([...(site.classes[ACTIVE]?.unread ?? [])], ["kfakemark0022"]);

  const before = counts();
  const updated = await world.run(["post-marks", "good", "23", "--class", ACTIVE]);
  assert.equal(updated.code, 1, updated.stdout);
  assert.match(updated.stdout, /@23 is marked updated \(it changed since this account read it\), and reading it would clear that mark, which the site has no way to put back: nothing was sent/);
  assert.match(updated.stdout, /--mark-read/);
  assert.deepEqual(delta(before), { [FEED]: 1 });
  // --mark-read reads it as the page does: the updated mark goes, the thumbs mark is set.
  const forced = await run(["good", "23", "--class", ACTIVE, "--mark-read"]);
  assert.equal(forced.out.outcome, "applied", forced.stdout);
  assert.deepEqual([...(site.classes[ACTIVE]?.updated ?? [])], []);
  site.classes[ACTIVE]?.updated.add("kfakemark0023");
  assert.equal((await run(["undo-good", "23", "--class", ACTIVE, "--mark-read"])).out.outcome, "applied");
  site.classes[ACTIVE]?.updated.add("kfakemark0023");
});

test("post-marks says what is missing (no answer yet, no such followup, no reply), shows the site's refusal in an inactive class, and sends nothing for a dry run", async () => {
  const noAnswer = await world.run(["post-marks", "good", "24", "--answer", "instructors", "--class", ACTIVE]);
  assert.equal(noAnswer.code, 1, noAnswer.stdout);
  assert.match(noAnswer.stdout, /error: @24 has no instructors' answer yet\ncode: NOT_FOUND/);
  assert.match(noAnswer.stdout, /post-read view 24 --class kfakemarks0001/);
  const noFollowup = await world.run(["post-marks", "good", "@24_f1", "--class", ACTIVE]);
  assert.match(noFollowup.stdout, /@24 has no followup @24_f1; it has no followups/);
  const noReply = await world.run(["post-marks", "good", "@21_f2", "--reply", "1", "--class", ACTIVE]);
  assert.match(noReply.stdout, /@21_f2 has 0 replies, so there is no reply 1/);
  const noPost = await world.run(["post-marks", "follow", "99", "--class", ACTIVE]);
  assert.match(noPost.stdout, /code: NOT_FOUND/);
  const note = await world.run(["post-marks", "good", "22", "--answer", "students", "--class", ACTIVE]);
  assert.match(note.stdout, /@22 is a note: only a question has answers/);

  // The inactive class refuses the thumbs (as the real one does) and takes a favorite.
  const refused = await world.run(["post-marks", "good", "5", "--class", INACTIVE]);
  assert.equal(refused.code, 1, refused.stdout);
  assert.match(refused.stdout, /Class is no longer active/);
  assert.match(refused.stdout, /code: PZ_ERROR/);
  assert.deepEqual(post(INACTIVE, 5).tag_good_arr, []);
  assert.equal((await run(["favorite", "5", "--class", INACTIVE])).out.outcome, "applied");
  assert.equal((await run(["unfavorite", "5", "--class", INACTIVE])).out.outcome, "applied");

  const start = counts();
  const dry = await run(["good", "@21_f1", "--reply", "1", "--class", ACTIVE, "--dry-run"]);
  assert.equal(dry.out.dry_run, "nothing was sent");
  assert.equal(dry.out.target, `reply 1 of @21_f1 (post "Sample question with every part") in class ${ACTIVE} (SAMPLE 101)`);
  assert.equal(dry.out.would_send.body.params.cid, "<id of reply 1 of @21_f1, looked up when sent>");
  assert.equal(dry.out.would_send.body.params.type, "tag_good");
  const dryPost = await run(["archive", "kfakemark0024", "--class", ACTIVE, "--dry-run"]);
  assert.equal(dryPost.out.would_send.body.params.cid, "kfakemark0024");
  // The feed alone is read, for the title in the target.
  assert.deepEqual(delta(start), { [FEED]: 2 });
  const usageError = await world.run(["post-marks", "good", "21", "--reply", "1", "--class", ACTIVE]);
  assert.equal(usageError.code, 2);
  assert.match(usageError.stdout, /--reply goes with a followup/);
});

test("post-marks flag reports a post or a followup to the Piazza Team and says what the site accepted", async () => {
  const dry = await run(["flag", "@21_f1", "--class", ACTIVE, "--dry-run"]);
  assert.equal(dry.out.effect, "flag @21_f1 as inappropriate: the site notifies the Piazza Team");
  const start = counts();
  const byId = await run(["flag", "kfakemark0024", "--class", ACTIVE]);
  assert.equal(byId.code, 0, byId.stdout);
  assert.equal(byId.out.result, "flagged post kfakemark0024 as inappropriate: the site accepted the request");
  assert.equal(byId.out.outcome, "accepted");
  assert.deepEqual(byId.out.changed, [{ what: "flagged_as_inappropriate", sent: "yes" }]);
  assert.deepEqual(delta(start), { [FEED]: 1, "post-marks.content.report_spam": 1 });
  const followup = await run(["flag", "@21_f1", "--class", ACTIVE]);
  assert.equal(followup.out.outcome, "accepted", followup.stdout);
  assert.deepEqual(site.flagged, ["kfakemark0024", "kfakemark021a"]);
  const wrong = await world.run(["post-marks", "flag", "@21_f1", "--answer", "instructors", "--class", ACTIVE]);
  assert.equal(wrong.code, 2, wrong.stdout);
});

test("post-marks flag --answer reports an answer by the answer's own id; a dry run names it and sends nothing", async () => {
  const start = counts();
  const dry = await run(["flag", "21", "--answer", "students", "--class", ACTIVE, "--dry-run"]);
  assert.equal(dry.code, 0, dry.stdout);
  assert.equal(dry.out.effect, "flag the students' answer of @21 as inappropriate: the site notifies the Piazza Team");
  assert.equal(delta(start)["post-marks.content.report_spam"], undefined);
  const flagged = await run(["flag", "21", "--answer", "students", "--class", ACTIVE]);
  assert.equal(flagged.out.outcome, "accepted", flagged.stdout);
  assert.equal(site.flagged.at(-1), "kfakemark021s");
});
