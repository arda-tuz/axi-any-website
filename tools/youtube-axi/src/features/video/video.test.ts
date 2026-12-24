import assert from "node:assert/strict";
import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { delimiter, join } from "node:path";
import { test } from "node:test";
import { bench, cells, changed, ids } from "../../../test/e2e/bench.ts";
import { FILM, GONE, LIVE, MINT, OLD, SAGE, SHIP, SOON } from "../../../test/e2e/youtube.ts";

const it = bench("video");

test("a video: every fact of the page, with the own like and subscription", async () => {
  const { video, actions, help } = await it.ok("view", MINT);
  const { description, chapters, cover, ...facts } = video;
  assert.deepEqual(facts, { id: MINT, title: "Mint in a pot & how to keep it", by: "Ann Herb", channel: "@herb_ann", subscribers: "51.2K", kind: "video", length: "12:34", published: "2026-12-01", views: "1,204,567", likes: "51,310", comments: "5", category: "Howto & Style", you: "neither liked nor disliked, subscribed, bell: personalized", subtitles: "en (automatic), tr, en-GB", keywords: "mint, pots" });
  assert.deepEqual(chapters, [{ at: "0:00", title: "Seeds" }, { at: "1:35", title: "Water" }]);
  assert.match(cover, new RegExp(MINT));
  assert.ok(description.length < 1700);
  assert.match(JSON.stringify(help), /--full/);
  assert.match((await it.ok("view", `https://youtu.be/${MINT}?t=5`, "--full")).video.description, /^How mint grows\.\n.*The end\.$/s);
  assert.ok(actions.some((one: any) => one.command === `youtube-axi video like ${MINT}`));
  const ship = await it.ok("view", SHIP);
  assert.match(ship.video.you, /^liked, not subscribed/);
  assert.ok(ship.actions.some((one: any) => one.command === `youtube-axi video unlike ${SHIP}`));
});

test("what runs now, what has not begun, what is gone, and several at once", async () => {
  assert.equal((await it.ok("view", LIVE)).video.kind, "live now");
  const soon = (await it.ok("view", SOON)).video;
  assert.deepEqual([soon.kind, soon.does_not_play], ["not begun yet", "Premieres in 67 days"]);
  assert.match(JSON.stringify(await it.no("NOT_FOUND", "view", GONE)), /Video unavailable\. This video has been removed by the uploader/);
  assert.deepEqual(ids((await it.ok("view", SAGE, FILM, SAGE)).videos), [SAGE, FILM]);
  // One that is gone does not take the others with it.
  const some = await it.ok("view", SAGE, GONE);
  assert.deepEqual([ids(some.videos), ids(some.missing)], [[SAGE], [GONE]]);
  await it.no("NOT_FOUND", "view", GONE, "AAgone00002");
  await it.no("VALIDATION_ERROR", "view", "https://example.com/watch?v=AAmint00001");
});

test("the words of a video below its chapters, by language, by time, by search, into a file", async () => {
  const whole = await it.ok("transcript", MINT);
  assert.match(whole.said, /^# Seeds\n.*Hello and welcome this is mint\n# Water\n.*now water, but not too much of it/);
  assert.match((await it.ok("transcript", MINT, "--language", "tr")).said, /Merhaba bu nane/);
  // A language by its beginning, and a person's subtitles before YouTube's own.
  assert.match((await it.ok("transcript", MINT, "--language", "en-GB")).said, /Hullo mint, then/);
  assert.match((await it.ok("transcript", MINT, "--language", "en")).subtitles, /en-GB, written by a person/);
  assert.match(JSON.stringify(await it.no("NOT_FOUND", "transcript", MINT, "--language", "fr")), /It has: en by YouTube/);
  // The words go over the end of a line.
  const found = await it.ok("transcript", MINT, "--search", "not too much");
  assert.deepEqual([found.found, found.places[0]], ["'not too much' is said 1 time", { at: "1:35", said: "now water, but not too much of it goodbye" }]);
  // From the beginning of a word, never from its middle.
  assert.equal((await it.ok("transcript", MINT, "--search", "wat")).places.length, 1);
  assert.match((await it.ok("transcript", MINT, "--search", "ater")).places, /^0 places/);
  assert.match(JSON.stringify(await it.no("VALIDATION_ERROR", "transcript", MINT, "--from", "20:00")), /ends at 12:34/);
  const piece = (await it.ok("transcript", MINT, "--from", "1:37", "--to", "2:00")).said;
  assert.match(piece, /now water/);
  assert.doesNotMatch(piece, /goodbye|welcome/);
  const out = join(it.world.work, "words.txt");
  assert.equal((await it.ok("transcript", MINT, "--out", out)).written.path, out);
  assert.match(readFileSync(out, "utf8"), /# Water\n1:35 now water, but not\n1:39 too much of it/);
  assert.match(JSON.stringify(await it.no("NOT_FOUND", "transcript", SAGE)), /has no subtitles.*--listen/);
  assert.match(JSON.stringify(await it.no("NOT_FOUND", "transcript", SHIP)), /shows no transcript.*although it has subtitles/);
});

test("a video as frames on a sheet, from YouTube's own small pictures", async () => {
  const seen = await it.ok("look", MINT, "--frames", "6");
  assert.equal(seen.sheets.length, 1);
  assert.ok(readFileSync(seen.sheets[0]).length > 1000);
  assert.match(seen.frames, /^6, from .*every 5 s$/);
  const [asked] = it.world.fake.sent("frames");
  assert.deepEqual([asked?.path.endsWith("/M0.jpg"), asked?.query.sigh, asked?.headers.cookie], [true, "rs$third", undefined]);
  assert.match((await it.ok("look", MINT, "--from", "10:00", "--to", "10:20")).frames, /^4, from 10:00 to 10:15/);
  assert.match(JSON.stringify(await it.no("NOT_FOUND", "look", LIVE)), /no frames/);
  await it.no("VALIDATION_ERROR", "look", MINT, "--frames", "0");
});

test("what stands beside a video, with its next part", async () => {
  assert.deepEqual(ids(await it.rows("related", MINT, "--limit", "9")), [SAGE, SHIP, FILM, OLD]);
  assert.deepEqual(cells(await it.rows("related", MINT, "--limit", "1"), "by", "channel"), [["Ann Herb", "@herb_ann"]]);
  await it.no("NOT_FOUND", "related", GONE);
});

test("the film goes through yt-dlp without the account, whole, as a piece, or as sound to write down", async () => {
  // In the place of yt-dlp and of the speech recognition: a program that writes what it was asked, and a file.
  const tools = join(it.world.work, "tools");
  const asked = join(it.world.work, "asked.txt");
  mkdirSync(tools);
  const tool = (name: string, body: string): void => (writeFileSync(join(tools, name), `#!${process.execPath}\nconst fs = require("fs"); const args = process.argv.slice(2);\n${body}\n`), chmodSync(join(tools, name), 0o755));
  tool("uvx", `fs.appendFileSync(${JSON.stringify(asked)}, args.join(" ") + "\\n"); const out = args[args.indexOf("-o") + 1].replace("%(id)s", args.at(-1).slice(-11)).replace(/%\\([^)]*\\)[\\d.]*[sB]/g, "x"); if (args.at(-1).endsWith("${GONE}")) { console.error("ERROR: [youtube] gone: Video unavailable"); process.exit(1); } if (args.at(-1).endsWith("${SOON}")) { console.error("ERROR: [youtube] soon: Sign in to confirm you\u2019re not a bot. Use --cookies"); process.exit(1); } fs.mkdirSync(require("path").dirname(out), { recursive: true }); fs.writeFileSync(out, "film"); console.log(out);`);
  tool("uv", `for (const file of args.filter((a) => /-sound\\./.test(a))) console.log(JSON.stringify({ file, language: "en", lines: [{ at: 1, text: " Sage is" }, { at: 3, text: " quiet." }] }));`);
  const run = async (...args: string[]): Promise<any> => (await it.world.run(["video", ...args, "--json"], { env: { PATH: `${tools}${delimiter}${process.env.PATH}` } })).json();
  const folder = join(it.world.work, "films");
  const saved = await run("download", MINT, "--to-folder", folder, "--quality", "720");
  assert.ok(existsSync(saved.saved[0].path), JSON.stringify(saved));
  assert.ok(saved.saved[0].path.includes(`[${MINT}]`));
  assert.equal(saved.saved[0].saved, "now");
  // The same once more is there at once, without yt-dlp.
  assert.equal((await run("download", MINT, "--to-folder", folder, "--quality", "720")).saved[0].saved, "it was there already");
  await run("download", MINT, "--audio", "--from", "1:00", "--to", "1:30", "--to-folder", folder);
  const lines = readFileSync(asked, "utf8").split("\n");
  assert.match(lines[0] as string, /height<=720/);
  assert.match(lines[1] as string, /ba\[ext=m4a\].*--download-sections \*60-90/);
  assert.doesNotMatch(lines.join(), /cookie/i);
  assert.match(JSON.stringify(await run("download", GONE, "--to-folder", folder)), /yt-dlp could not fetch.*Video unavailable.*DOWNLOAD_ERROR/);
  // YouTube asks for a person: said as it is, with what still works, and never answered by the tool.
  const asksForPerson = await run("download", SOON, "--to-folder", folder);
  assert.equal(asksForPerson.code, "BLOCKED");
  assert.match(JSON.stringify(asksForPerson.help), /video transcript.*video look/);
  const heard = await run("transcript", SAGE, "--listen");
  assert.match(heard.said, /Sage is quiet\./, JSON.stringify(heard));
  assert.match(heard.subtitles, /written down on this computer/);
});

test("like, dislike and take back", async () => {
  const like = await it.ok("like", MINT);
  assert.deepEqual([changed(like).you, like.target], ["liked", `video ${MINT} "Mint in a pot & how to keep it"`]);
  assert.deepEqual(it.sent("like").target, { videoId: MINT });
  assert.equal(changed(await it.ok("dislike", MINT)).you, "disliked");
  assert.equal(it.tube.likes[MINT], "DISLIKE");
  assert.equal(changed(await it.ok("unlike", MINT)).you, "neither");
  assert.equal(it.tube.likes[MINT], undefined);
  const before = it.tube.writes.length;
  await it.ok("like", MINT, "--dry-run");
  assert.equal(it.tube.writes.length, before);
});
