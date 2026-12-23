import assert from "node:assert/strict";
import { test } from "node:test";
import { bench, changed, ids } from "../../../test/e2e/bench.ts";
import { KEEL, MINT, SAGE, tree, worldOf, type Substack } from "../../../test/e2e/substack.ts";

const it = bench("post");
const site = (): Substack => worldOf(it.world.fake);

test("a post by id or address: its text as the page draws it, its numbers, its neighbours", async () => {
  const mint = await it.ok("view", "https://herbs.substack.com/p/mint?utm_source=x");
  assert.equal(mint.post.id, `p-${MINT}`);
  assert.equal(mint.post.text, "## Where\n\nMint grows everywhere.\n\n- in pots\n- in beds");
  assert.deepEqual([mint.post.likes, mint.post.comments, mint.post.restacks, mint.post.topics], [51, 23, 14, "Growing"]);
  assert.equal(mint.post_after, "substack-axi post view https://herbs.substack.com/p/sage");
  assert.match(JSON.stringify((await it.no("NOT_FOUND", "view", "p-1")).help), /search posts/);
  await it.no("NOT_FOUND", "view", "https://herbs.substack.com/p/nosuch");
});

test("a long text is cut with its size and whole with --full; the free part of a paid post is named as such", async () => {
  const short = await it.ok("view", `p-${SAGE}`);
  assert.match(short.post.text_cut, /^the first \d+ of \d+ characters$/);
  assert.match((await it.ok("view", `p-${SAGE}`, "--full")).post.text, /The end\.$/);
  assert.equal(short.post.audio, "https://files.example/sage.mp3");
  const paid = await it.ok("view", `p-${KEEL}`);
  assert.match(paid.post.shown, /only the free beginning/);
  assert.match(JSON.stringify(paid.unavailable), /closed the comments/);
  assert.ok(!paid.actions.some((act: any) => /post comment /.test(act.command)));
});

test("post view --translate gives title and text in the reader's language and says so", async () => {
  const one = await it.ok("view", `p-${MINT}`, "--translate");
  assert.deepEqual([one.post.title, one.post.text], ["Mint, translated", "Keep the pot wet."]);
  assert.match(one.post.language, /translated by Substack into en/);
});

test("a text in the reader's own language is printed as it is, with the reason", async () => {
  const one = await it.ok("view", `p-${SAGE}`, "--translate");
  assert.equal(one.post.title, "Sage");
  assert.match(one.post.language, /^en, not translated: Substack gives no translation/);
});

test("a publication that moved to another host is followed there", async () => {
  site().moved = "sages.example";
  assert.equal((await it.ok("view", "https://www.sages.example/p/sage")).post.id, `p-${SAGE}`);
  assert.equal(site().moved, undefined, "the old host was asked first");
});

test("a domain that is no longer Substack's is named as such, whatever it answers", async () => {
  // As latent.space does it: some of Substack's addresses, with numbers that are not Substack's.
  it.world.fake.override("post-slug", { status: 404, body: { error: "Endpoint not found" } }, 1);
  const gone = await it.no("NOT_FOUND", "view", "https://left.example/p/mint");
  assert.match(gone.error, /has left Substack/);
  assert.match(JSON.stringify(gone.help), /search pubs/);
});

test("Share links lose the reader's token, with --full they stay as the site sends them", async () => {
  const plain = "https://herbs.substack.com/p/mint";
  const shared = `${plain}?utm_source=substack&amp;utm_medium=email&amp;utm_content=share&amp;action=share&amp;token=secret`;
  const { body_html } = site().posts[MINT];
  site().posts[MINT].body_html = `<p><a href="${shared}">Share</a> <a href="https://garden.example/?token=mine&amp;a=1">Other</a></p>`;
  assert.equal((await it.ok("view", `p-${MINT}`)).post.text, `Share (${plain}) Other (https://garden.example/?token=mine&a=1)`);
  assert.match((await it.ok("view", `p-${MINT}`, "--full")).post.text, /action=share&token=secret/);
  site().posts[MINT].body_html = body_html;
});

test("the comments as a tree, in the order asked for, the deleted one too", async () => {
  const all = await it.ok("comments", `p-${MINT}`);
  assert.deepEqual(all.comments.map((row: any) => [row.id, row.level, row.answers]), [["c-705", 1, "post"], ["c-704", 2, "c-705"], ["c-720", 1, "post"], ["c-721", 1, "post"]]);
  assert.equal(all.hidden_by_the_moderation, 1);
  assert.equal(all.comments[2].by, "(deleted)");
  // The site takes a word it does not know without a complaint: the order of the rows is the proof.
  assert.deepEqual(ids(await it.rows("comments", `p-${MINT}`, "--sort", "newest")), ["c-721", "c-705", "c-704", "c-720"]);
  assert.deepEqual(ids(await it.rows("comments", `p-${MINT}`, "--sort", "oldest")), ["c-720", "c-705", "c-704", "c-721"]);
  assert.match(JSON.stringify(await it.ok("comments", `p-${SAGE}`)), /0 comments/);
});

test("who liked and restacked a post", async () => {
  const likers = await it.ok("likers", `p-${MINT}`);
  assert.deepEqual(ids(likers.people), ["31-ann-herb", "32-bo-sails"]);
  // Substack names fewer than it counts: the answer says so instead of calling itself whole.
  assert.deepEqual([likers.count, likers.showing], ["2 of 51 people", "all 2 Substack gives here; it counts 51"]);
  assert.deepEqual(ids(await it.rows("restackers", "https://herbs.substack.com/p/mint")), ["32-bo-sails"]);
});

test("a comment is written under the post or below another comment, and nothing goes out on a dry run", async () => {
  await it.ok("comment", `p-${MINT}`, "--text", "Nice", "--dry-run");
  assert.equal(it.world.fake.sent("post-comment").length, 0);
  const done = await it.ok("comment", `p-${MINT}`, "--text", "Nice", "--to", "c-705");
  assert.equal(it.sent("post-comment").parent_id, 705);
  const id = Number(changed(done).comment.slice(2));
  assert.ok(site().notes[id]);
  assert.ok((await it.rows("comments", `p-${MINT}`)).some((row) => row.id === `c-${id}` && row.level === 2));
  assert.equal(site().notes[id].post_id, MINT);
  await it.no("VALIDATION_ERROR", "comment", `p-${MINT}`);
  const why = await it.no("VALIDATION_ERROR", "comment", `p-${MINT}`, "--text", "Nice", "--diff");
  assert.match(JSON.stringify(why.help), /no state before it.*post comments <post> --sort newest/);
});

test("the words of a link are kept beside its address, and a text that arrives otherwise is not called applied", async () => {
  const done = await it.ok("comment", `p-${MINT}`, "--text", "See [my garden](https://garden.example), or https://herbs.example");
  assert.equal(done.outcome, "applied", JSON.stringify(done));
  assert.equal(changed(done).text, "See my garden (https://garden.example), or https://herbs.example");
  it.world.fake.drift("post-comment", (answer: Record<string, any>) => ({ ...answer, body_json: tree("See") }), 1);
  const lost = await it.ok("comment", `p-${MINT}`, "--text", "See this");
  assert.equal(lost.outcome, "unknown");
  assert.match(lost.note, /text is "See"/);
});

test("like, save and restack a post, and back", async () => {
  for (const [on, off, set] of [["like", "unlike", site().liked], ["save", "unsave", site().saved], ["restack", "unrestack", site().restacked]] as const) {
    assert.equal((await it.ok(on, `p-${MINT}`)).outcome, "applied");
    assert.ok(set.has(`p-${MINT}`));
    assert.equal((await it.ok(on, `p-${MINT}`)).outcome, "no-op");
    assert.equal((await it.ok(off, `p-${MINT}`)).outcome, "applied");
    assert.equal(set.size, 0);
  }
});
