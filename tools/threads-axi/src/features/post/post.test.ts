import assert from "node:assert/strict";
import { test } from "node:test";
import { execFileSync } from "node:child_process";
import { chmodSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { delimiter, join } from "node:path";
import { bench, ids } from "../../../test/e2e/bench.ts";
import { COVERED, FILM, FIRST, KEPT, MINE, OLD, PINNED, POEM, POEM2, POLL, SHIP, UNDER } from "../../../test/e2e/threads.ts";

const it = bench("post");

test("a post is read whole: its words, files, poll, quote, numbers, the posts above it, the thread and the replies", async () => {
  const one = await it.ok("view", POEM);
  assert.equal(one.post.text, "Mint grows everywhere.\nIn pots & in beds.");
  assert.deepEqual(one.post.has, ['photo 1: 1200x900, "Mint in a pot"', "video 2: 1200x900, 13 s"]);
  assert.deepEqual([one.post.views, one.post.sent_on, one.post.by], [1204, 9, "@herb_ann (Ann Herb), verified"]);
  assert.deepEqual(ids(one.author_goes_on), [POEM2]);
  assert.deepEqual(one.replies.map((row: any) => [row.id, row.level, row.answers]), [[PINNED, 1, "post"], [FIRST, 1, "post"], [UNDER, 2, FIRST], [COVERED, 1, "post"]]);
  assert.match(one.replies[0].note, /pinned by the author/);
  assert.match(one.replies[3].note, /hidden behind a cover/);
  assert.match(one.not_shown, /not available/);
  assert.ok(one.actions.some((act: any) => act.command === `threads-axi react like ${POEM}`));
  // The address of the page does as well, and a reply comes with what stands above it.
  const reply = await it.ok(`https://www.threads.com/@herb_ann/post/${UNDER}`);
  assert.deepEqual(ids(reply.above), [POEM, FIRST]);
  assert.equal(reply.replies, "0 replies");
  const poll = await it.ok("view", POLL, "--replies", "0");
  assert.match(poll.post.poll, /^poll 1 Tea, 2 Coffee; until 2026-11-30 09:30; the counts show after a vote/);
  assert.equal(poll.post.community, "herbs");
  assert.ok(poll.actions.some((act: any) => act.command === `threads-axi react vote ${POLL} --option <1-2>`));
  const ship = await it.ok("view", SHIP);
  assert.match(ship.post.has[0], new RegExp(`^quotes ${POEM} by @herb_ann: Mint grows everywhere. In pots & in beds.`));
  assert.match(JSON.stringify(ship.unavailable), /repost: Threads does not allow it/);
  assert.ok(!ship.actions.some((act: any) => act.command.includes("react repost")));
  assert.match(JSON.stringify((await it.ok("view", KEPT)).unavailable), /reply: the author lets only some people/);
  const own = await it.ok("view", MINE);
  assert.ok(own.actions.some((act: any) => act.command === `threads-axi write delete ${MINE}`));
});

test("several posts at once, and a post that is not there", async () => {
  assert.deepEqual(ids(await it.rows("view", FILM, POLL, FILM)), [FILM, POLL]);
  assert.match(JSON.stringify((await it.ok("view", FILM)).post.has), /link https:\/\/garden\.example\/mint/);
  // The archive is where a post stands that answers no request for one post.
  const old = await it.ok("view", OLD);
  assert.deepEqual([old.post.text, /archive/.test(old.archived), old.actions.some((one: any) => one.command === `threads-axi manage unarchive ${OLD}`)], ["An old thought", true, true]);
  assert.match((await it.no("NOT_FOUND", "view", "DNone000099")).error, /DNone000099/);
  await it.no("VALIDATION_ERROR", "view", "hello world");
});

test("the thread of an author from its first post to its last", async () => {
  for (const code of [POEM, POEM2]) assert.deepEqual((await it.rows("thread", code)).map((row: any) => [row.n, row.id]), code === POEM ? [[1, POEM], [2, POEM2]] : [[1, POEM], [2, POEM2]]);
  assert.deepEqual(ids(await it.rows("thread", FILM)), [FILM]);
});

test("likes, reposts and quotes of a post, and how many Threads does not name", async () => {
  const likers = await it.ok("likers", POEM);
  assert.deepEqual(likers.people.map((row: any) => [row.id, row.private, row.you]), [["@bo_sails", "yes", "follows you"], ["@herb_ann", "no", "you follow"], ["@harbor.news", "no", "restricted"]]);
  assert.match(likers.showing, /it counts 51/);
  assert.deepEqual(ids(await it.rows("reposters", POEM)), ["@harbor.news", "@bo_sails"]);
  const [quote] = await it.rows("quotes", POEM);
  assert.deepEqual([quote.id, quote.by, quote.text], [SHIP, "@bo_sails", "A ship is a garden that floats"]);
});

test("the files of a post are saved once, with a list of what is what", async () => {
  const out = join(it.world.work, "media");
  it.world.fake.cut("file-video", 100, 1);
  const saved = await it.ok("download", POEM, "--out", out);
  assert.deepEqual(saved.files.map((row: any) => [row.post, row.kind, row.shows, row.state]), [[POEM, "photo", "Mint in a pot", "downloaded"], [POEM, "video", "-", "downloaded"]]);
  assert.ok(readFileSync(join(out, saved.files[0].file)).length > 100);
  // The largest picture is taken, and no cookie goes to the file host.
  const [asked] = it.world.fake.sent("file-picture");
  assert.equal(asked?.path, "/v/t51/mint.jpg");
  assert.equal(asked?.headers.cookie, undefined);
  const before = it.world.fake.sent("file-picture").length;
  assert.deepEqual((await it.ok("download", POEM, "--out", out)).files.map((row: any) => row.state), ["exists", "exists"]);
  assert.equal(it.world.fake.sent("file-picture").length, before);
  assert.match((await it.ok("download", POLL, "--out", out)).files, /0 files/);
  assert.equal((await it.ok("download", SHIP, "--out", out)).files.length, 2, "the files of the quoted post");
  assert.equal((await it.ok("download", POEM2, "--thread", "--out", out)).files.length, 2);
});

test("the pictures of a post on one sheet", async () => {
  // Real files, because ffmpeg has to read them.
  const drawn = (name: string, ...how: string[]): Buffer => {
    const path = join(it.world.work, name);
    execFileSync("ffmpeg", ["-v", "error", "-y", "-f", "lavfi", "-i", "testsrc=duration=4:size=320x180:rate=5", ...how, path]);
    return readFileSync(path);
  };
  it.world.fake.override("file-picture", { body: drawn("one.jpg", "-frames:v", "1"), headers: { "content-type": "image/jpeg" } }, 50);
  it.world.fake.override("file-video", { body: drawn("film.mp4"), headers: { "content-type": "video/mp4" } }, 50);
  // In the place of the recognition itself, which needs a model of a gigabyte: a program that answers as the script does.
  const tools = join(it.world.work, "tools");
  mkdirSync(tools);
  writeFileSync(join(tools, "uv"), `#!${process.execPath}\nfor (const file of process.argv.slice(2).filter((a) => a.endsWith(".mp4"))) console.log(JSON.stringify({ file, language: "tr", lines: [{ at: 0.4, text: " Merhaba" }, { at: 2, text: " bahçe." }] }));\n`);
  chmodSync(join(tools, "uv"), 0o755);
  const seen = (await it.world.run(["post", "look", POEM, "--json"], { env: { PATH: `${tools}${delimiter}${process.env.PATH}` } })).json() as any;
  assert.match(seen.on_the_sheets, /^2 files/);
  assert.equal(seen.sheets.length, 1);
  assert.deepEqual([seen.said[0].id, seen.said[0].language], [POEM, "tr"]);
  assert.match(seen.said[0].words, /Merhaba bahçe\./);
  assert.match((await it.ok("look", POLL)).sheets, /^0 pictures/);
  // Without the words nothing listens, and the page of a post says beforehand how long the videos are.
  assert.equal(((await it.world.run(["post", "look", POEM, "--no-speech", "--json"])).json() as any).said, undefined);
  assert.ok((await it.ok("view", FILM)).actions.some((one: any) => /13 s of video.*--no-speech/.test(one.action)));
  await it.no("VALIDATION_ERROR", "look", POEM, "--frames", "0");
});
