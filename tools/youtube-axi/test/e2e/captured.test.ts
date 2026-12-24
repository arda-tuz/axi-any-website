import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { openWorld, ROOT } from "./harness.ts";
import { BO, CLIP, FILM, HERBS, MINT, OWN, SHIPS, THEIRS } from "./youtube.ts";

/**
 * YouTube's own answers, read by the commands. The groups' tests run against an invented YouTube whose answers this project
 * writes itself: a wrong idea of the site's forms would stand in both. `test/captured/` holds whole answers as they were
 * captured, every name, text and number exchanged for an invented one, and what the commands print is written down by hand
 * from those files.
 */
const ID = "AAAAAAAAAAA";
const SOME = "UC0000000000000000000000";
const EXPECTED: Array<[command: string, answers: Record<string, string>, columns: string, rows: unknown[][]]> = [
  ["feed home --limit 2", { browse: "home" }, "id kind title by channel length views when", [["vid00000015", "video", "text 21", "text 26", "@name22", "4:05:40", "430K", "1 months ago"], ["vid00000081", "short", "text 91", "-", "-", "-", "4.5M", "-"]]],
  ["feed subscriptions --limit 2", { browse: "subscriptions" }, "id kind title by channel length views when", [["vid00000017", "live", "text 21", "text 23", "-", "-", "40 watching", "-"], ["vid00000074", "video", "text 75", "text 79", "@name76", "31:54", "3.4K", "54 minutes ago"]]],
  ["history list --limit 3", { browse: "history" }, "id kind title by channel length views watched section", [["vid00000037", "short", "text 50", "-", "-", "-", "250K", "-", "text 176 / Shorts"], ["vid00000054", "short", "text 58", "-", "-", "-", "2M", "-", "text 176 / Shorts"], ["vid00000064", "video", "text 66", "text 70", "@name67", "42:52", "3.5M", "70%", "text 176"]]],
  ["playlist list", { browse: "playlists" }, "id title note", [["LL", "text 12", "5,000 videos, Private, text 13"], ["PLlist000000000028", "text 26", "20 videos, Unlisted, text 13"]]],
  ["playlist view watch-later --limit 1", { browse: "watch-later" }, "id title by channel length views watched", [["vid00000006", "text 7", "text 9", "@name10", "1:05", "53K", "44%"]]],
  ["playlist view PLx --limit 2", { browse: "playlist" }, "id title by channel length views watched", [["vid00000006", "text 7", "text 9", "@name10", "0:15", "535M", "43%"], ["vid00000035", "text 36", "text 38", "UCchan000000000000000040", "4:32", "3.4B", "-"]]],
  [`playlist with ${ID}`, { panel: "save-to" }, "id title privacy", [["watch-later", "text 10", "private"]]],
  ["search all x --limit 2", { search: "search" }, "id kind title by channel length views when note", [["vid00000011", "video", "text 12", "text 13", "@name14", "1:05", "4.1M", "2 year ago", "4K"], ["vid00000126", "video", "text 127", "text 128", "@name129", "3:35", "353K", "2 year ago", "text 134"]]],
  [`channel videos ${SOME} --limit 1`, { browse: "channel-videos" }, "id title length views when", [["vid00000019", "text 23", "21:51", "405K", "4 day ago"]]],
  [`channel shorts ${SOME} --limit 2`, { browse: "channel-shorts" }, "id title views", [["vid00000020", "text 34", "53K"], ["vid00000038", "text 41", "1.1K"]]],
  [`channel playlists ${SOME}`, { browse: "channel-playlists" }, "id title note", [["PLlist000000000026", "text 23", "54 videos"]]],
  [`channel posts ${SOME} --limit 1`, { browse: "channel-posts" }, "id title when note", [["Ugkcomment0000000000000017", "text 19", "4 months ago", "13 likes, 5 comments, video vid00000020: text 21"]]],
  [`channel search ${SOME} x --limit 1`, { browse: "channel-search" }, "id kind title length views when", [["vid00000018", "video", "text 19", "3:01:15", "224K", "2 months ago"]]],
  ["channel subscribed --limit 1", { browse: "channels" }, "id title channel note", [["UCchan000000000000000006", "text 7", "@name8", "40.3K subscribers, subscribed, bell: personalized"]]],
  [`video related ${ID} --limit 1`, { next: "watch" }, "id kind title by channel length views when", [["vid00000235", "video", "text 229", "text 96", "@name97", "4:01:55", "2.3M", "2y ago"]]],
  [`comments list ${ID} --limit 2`, { next: "comments" }, "id by text when likes replies note", [["Ugxcomment0000000000000039", "@name89", "text 87", "4 years ago", "2.4M", 122, "pinned, heart from the creator, verified"], ["Ugxcomment0000000000000049", "@name121", "text 119", "5 months ago", "515K", 455, "wrote the video, heart from the creator, verified"]]],
  [`comments replies ${ID} Ugxcomment0000000000000010`, { next: "replies" }, "id by text when likes", [["Ugxcomment0000000000000010.reply000011", "@name23", "text 21", "2 month ago", "0"], ["Ugxcomment0000000000000010.reply000018", "@name60", "text 59", "2 month ago", "5"]]],
];
const captured = (name: string): unknown => JSON.parse(readFileSync(join(ROOT, "test", "captured", `${name}.json`), "utf8"));

test("every list takes YouTube's own answers right, field by field", async () => {
  const world = await openWorld({ log: false });
  await world.signIn();
  const answer = async (command: string, answers: Record<string, string>): Promise<any> => {
    for (const [id, name] of Object.entries(answers)) world.fake.override(id, { body: captured(name), unchecked: true }, 1);
    const result = await world.run([...command.split(" "), "--json"]);
    assert.equal(result.code, 0, `${command}: ${result.stdout}`);
    return result.json();
  };
  try {
    for (const [command, answers, columns, rows] of EXPECTED) {
      const list = Object.values(await answer(command, answers)).find((value: any) => Array.isArray(value) && value[0]?.id !== undefined) as any[] | undefined;
      assert.ok(list, command);
      assert.deepEqual(list.map((row) => columns.split(" ").map((column) => row[column])), rows, command);
    }
    const { video } = await answer(`video view ${ID}`, { player: "player", next: "watch" });
    assert.deepEqual([video.title, video.by, video.channel, video.subscribers, video.length, video.views, video.likes, video.comments, video.you, video.subtitles], ["text 21", "text 28", "@name33", "2.4M", "36:41", "43,302,113", "515,513", "15K", "neither liked nor disliked, subscribed, bell: personalized", "en (automatic)"]);
    const { said } = await answer(`video transcript ${ID}`, { player: "player", panel: "transcript" });
    assert.equal(said, "# text 29\n0:31 text 9 text 23\n0:46 text 32 text 38\n# text 43");
  } finally {
    await world.close();
  }
});

test("every change takes YouTube's own answer to it as what it is: made", async () => {
  // The answers in the fixtures are the ones YouTube gave to a real change, with other words. A command that reads something
  // else out of one would call a change that was made "unknown".
  const CHANGES: Array<[group: string, operation: string, command: string[]]> = [
    ["video", "like", ["video", "like", MINT]],
    ["video", "dislike", ["video", "dislike", MINT]],
    ["video", "unlike", ["video", "unlike", MINT]],
    ["channel", "subscribe", ["channel", "subscribe", BO]],
    ["channel", "unsubscribe", ["channel", "unsubscribe", BO]],
    ["comments", "comment-write", ["comments", "add", MINT, "--text", "text 17"]],
    ["comments", "comment-act", ["comments", "delete", MINT, OWN]],
    ["playlist", "playlist-create", ["playlist", "create", "words"]],
    ["playlist", "playlist-edit", ["playlist", "add", HERBS, FILM]],
    ["playlist", "playlist-delete", ["playlist", "delete", SHIPS]],
    ["playlist", "playlist-save", ["playlist", "save", THEIRS]],
    ["playlist", "playlist-unsave", ["playlist", "unsave", THEIRS]],
    ["history", "history-change", ["history", "remove", CLIP]],
  ];
  const world = await openWorld({ log: false });
  await world.signIn();
  try {
    for (const [group, operation, command] of CHANGES) {
      const { response } = JSON.parse(readFileSync(join(ROOT, "src", "features", group, "fixtures", `${operation}.json`), "utf8")) as { response: { body: unknown } };
      // The fixture of a new comment is cut to its status; the whole answer stands beside the captured lists.
      world.fake.override(operation, { body: operation === "comment-write" ? captured("comment-written") : response.body, unchecked: true }, 1);
      const result = await world.run([...command, "--json"]);
      assert.equal(result.code, 0, `${command.join(" ")}: ${result.stdout}`);
      assert.equal((result.json() as Record<string, unknown>).outcome, "applied", `${command.join(" ")}: ${result.stdout}`);
    }
  } finally {
    await world.close();
  }
});
