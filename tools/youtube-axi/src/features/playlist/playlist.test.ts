import assert from "node:assert/strict";
import { test } from "node:test";
import { bench, cells, changed, ids } from "../../../test/e2e/bench.ts";
import { CLIP, FILM, GONE, HERBS, MINT, MIX, OLD, SAGE, SHIP, SHIPS, refuses, THEIRS } from "../../../test/e2e/youtube.ts";

const it = bench("playlist");
const titles = async (id: string): Promise<string[]> => ids(await it.rows("view", id, "--all"));

test("the own playlists, and which of them hold a video", async () => {
  const rows = await it.rows("list");
  assert.deepEqual(ids(rows), ["WL", "LL", HERBS, SHIPS]);
  assert.match(rows[2]?.note, /3 videos/);
  const held = await it.ok("with", MINT);
  assert.deepEqual(cells(held.playlists, "id", "title", "privacy"), [[HERBS, "Herbs", "unlisted"]]);
  assert.equal(held.looked_in, "3 playlists");
  assert.match((await it.ok("with", SHIP)).playlists, /^0 playlists/);
});

test("a playlist in its order: the same video twice, told apart by its entry, and no suggestion from below it", async () => {
  const list = await it.ok("view", HERBS, "--all", "--fields", "title,by,length,views,when,entry");
  assert.deepEqual(cells(list.videos, "id", "by", "length", "views", "when"), [[MINT, "Ann Herb", "12:34", "1.2M", "3 weeks ago"], [SAGE, "Ann Herb", "1:01", "9K", "1 month ago"], [MINT, "Ann Herb", "12:34", "1.2M", "3 weeks ago"]]);
  assert.equal(new Set(list.videos.map((row: any) => row.entry)).size, 3);
  assert.deepEqual([list.playlist_by, list.about, list.description], ["Sample Viewer", "Unlisted, 3 videos, 41 views", "All of them"]);
  assert.match(JSON.stringify(await it.ok("view", HERBS, "--limit", "1")), /of 3/);
  assert.match((await it.ok("view", SHIPS)).videos, /^0 videos/);
  await it.no("NOT_FOUND", "view", "PLnone000000000");
  assert.match(JSON.stringify(await it.no("NOT_FOUND", "view", "PLnone000000000")), /no playlist PLnone000000000.*playlist list/);
  // By its names and by its address.
  assert.deepEqual(await titles("watch-later"), [FILM]);
  assert.deepEqual(ids(await it.rows("view", `https://www.youtube.com/playlist?list=${THEIRS}`)), it.tube.playlists[THEIRS].videos);
});

test("make a playlist, fill it, order it, change it, delete it", async () => {
  const made = await it.ok("create", "Deneme", "--description", "For a test", "--videos", `${MINT},${SAGE}`);
  const { id } = changed(made);
  assert.deepEqual([it.tube.playlists[id].privacy, it.tube.playlists[id].description, it.tube.playlists[id].videos], ["PRIVATE", "For a test", [MINT, SAGE]]);
  assert.equal(changed(await it.ok("add", id, SHIP, FILM)).added, `${SHIP} "A ship is a garden that floats", ${FILM} "Watch it grow"`);
  assert.deepEqual(await titles(id), [MINT, SAGE, SHIP, FILM]);
  // To the top, below another one, and nothing when it stands there.
  assert.equal(changed(await it.ok("move", id, FILM)).stands, "at the top");
  assert.equal(changed(await it.ok("move", id, FILM, "--after", SAGE)).stands, `below ${SAGE}`);
  assert.deepEqual(await titles(id), [MINT, SAGE, FILM, SHIP]);
  assert.equal((await it.ok("move", id, FILM, "--after", SAGE)).outcome, "no-op");
  assert.match(changed(await it.ok("remove", id, SAGE)).taken_out, /Sage does not/);
  assert.deepEqual(await titles(id), [MINT, FILM, SHIP]);
  const other = await it.ok("edit", id, "--title", "Deneme 2", "--description", "", "--privacy", "unlisted", "--order", "popular");
  assert.deepEqual(changed(other), { title: "Deneme 2", description: "", privacy: "unlisted", order: "popular" });
  assert.equal((await it.ok("edit", id, "--title", "Deneme 2")).outcome, "no-op");
  assert.match(JSON.stringify(await it.ok("delete", id, "--dry-run")), /Deneme 2/);
  assert.ok(id in it.tube.playlists);
  assert.equal(changed(await it.ok("delete", id)).exists, "no");
  assert.ok(!(id in it.tube.playlists));
});

test("one entry of a video that stands twice goes alone", async () => {
  const [, , last] = (await it.ok("view", HERBS, "--all", "--fields", "entry")).videos;
  await it.ok("remove", HERBS, last.entry);
  assert.deepEqual(await titles(HERBS), [MINT, SAGE]);
});

test("a mix: YouTube makes it for the reader, and it goes on around its last video", async () => {
  const mix = await it.ok("view", MIX, "--limit", "2");
  assert.deepEqual([ids(mix.videos), mix.page], [[MINT, SAGE], `https://www.youtube.com/watch?v=${MINT}&list=${MIX}`]);
  assert.match(mix.view, /Mix - Mint in a pot/);
  assert.deepEqual(await titles(MIX), [MINT, SAGE, SHIP, FILM, CLIP, OLD]);
  assert.match(JSON.stringify(await it.no("NOT_FOUND", "view", "RDnothing0000")), /no mix/);
});

test("a video that is not in the list is not reported as taken out, and every place it stands at is counted", async () => {
  const before = it.tube.writes.length;
  const none = await it.ok("remove", HERBS, FILM);
  assert.equal(none.outcome, "no-op");
  assert.match(none.result, /"Watch it grow" is not in|AAfilm\w+ is not in/);
  assert.equal(it.tube.writes.length, before);
  // One is there, the other is not: the one goes, and the other is named.
  await it.ok("add", HERBS, SHIP);
  const part = changed(await it.ok("remove", HERBS, SHIP, FILM));
  assert.match(part.taken_out, /A ship is a garden/);
  assert.match(part.not_in_it, new RegExp(FILM));
  // The same video a second time: the way back takes out the new entry, not the old one.
  const list = await titles(HERBS);
  const more = await it.ok("add", HERBS, MINT);
  assert.deepEqual(await titles(HERBS), [...list, MINT]);
  const undo = /Undo: `youtube-axi playlist ([^`]+)`/.exec(JSON.stringify(more.help))?.[1] as string;
  assert.match(undo, /^remove PLherbs0000000001 [0-9A-F]{16}$/);
  await it.ok(...undo.split(" "));
  assert.deepEqual(await titles(HERBS), list);
  await it.ok("add", HERBS, MINT);
  const twice = await it.ok("remove", HERBS, MINT);
  assert.match(twice.result, /2 entries/);
  assert.match(changed(twice).taken_out, /\(2 times\)/);
  assert.match(JSON.stringify(twice.help), new RegExp(`add ${HERBS} ${MINT} ${MINT}`));
  assert.ok(!(await titles(HERBS)).includes(MINT));
  // Watch later holds a video once, and YouTube says "succeeded" without adding one.
  assert.equal((await it.ok("add", "watch-later", FILM)).outcome, "no-op");
});

test("a change counts at once: what is read next is asked of a copy of YouTube's data that knows it", async () => {
  const { id } = changed(await it.ok("create", "Deneme late", "--videos", SAGE));
  assert.ok(ids(await it.rows("with", SAGE)).includes(id));
  await it.ok("add", id, SHIP);
  assert.deepEqual(await titles(id), [SAGE, SHIP]);
  await it.ok("remove", id, SAGE);
  assert.deepEqual(await titles(id), [SHIP]);
  assert.equal((await it.ok("remove", id, SAGE)).outcome, "no-op");
  assert.ok(!JSON.stringify((await it.ok("with", SAGE)).playlists).includes(id));
  await it.ok("delete", id);
  await it.no("NOT_FOUND", "view", id);
});

test("somebody's playlist is kept among the own, and leaves them", async () => {
  assert.equal(changed(await it.ok("save", THEIRS)).kept, "yes");
  assert.ok(ids(await it.rows("list")).includes(THEIRS));
  assert.equal(changed(await it.ok("unsave", THEIRS)).kept, "no");
  assert.ok(!ids(await it.rows("list")).includes(THEIRS));
});

test("what YouTube does not take is an error, and what cannot be asked is said before a request", async () => {
  const theirs = await it.no("FORBIDDEN", "add", THEIRS, MINT);
  assert.equal(theirs.outcome, "not applied");
  // A dry run promises nothing that cannot happen.
  for (const args of [["delete", THEIRS], ["edit", THEIRS, "--title", "Deneme"], ["remove", THEIRS, MINT]]) assert.match(JSON.stringify(await it.no("FORBIDDEN", ...args, "--dry-run")), /by Ann Herb, not yours/);
  // One wrong id among several: nothing is put in, and the wrong one is named.
  assert.match(JSON.stringify(await it.no("NOT_FOUND", "add", HERBS, SAGE, GONE)), new RegExp(GONE));
  // The videos are there and the second step is refused: the new playlist is named with its way back.
  it.world.fake.override("playlist-edit", refuses(400, "INVALID_ARGUMENT", "Sorry, something went wrong."), 1);
  const half = await it.no("YOUTUBE_ERROR", "create", "Deneme half", "--description", "words");
  assert.match(JSON.stringify(half), /PLmade\d+/);
  assert.equal(half.outcome, "partial");
  const before = it.world.fake.requests.length;
  assert.match(JSON.stringify(await it.no("VALIDATION_ERROR", "remove", "liked", MINT)), /video unlike/);
  await it.no("VALIDATION_ERROR", "delete", "watch-later");
  await it.no("VALIDATION_ERROR", "edit", HERBS);
  await it.no("VALIDATION_ERROR", "create", "x".repeat(151));
  await it.no("VALIDATION_ERROR", "create", "a < b");
  await it.no("VALIDATION_ERROR", "edit", HERBS, "--description", "a > b");
  await it.no("VALIDATION_ERROR", "view", "no such name");
  assert.equal(it.world.fake.requests.length, before);
});
