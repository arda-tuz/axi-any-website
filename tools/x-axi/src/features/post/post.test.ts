import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, readFileSync, rmSync, statSync, symlinkSync, writeFileSync } from "node:fs";
import { delimiter, dirname, join } from "node:path";
import { after, before, test } from "node:test";
import { openWorld, type TestWorld } from "../../../test/e2e/harness.ts";
import { afterOf } from "../../../test/e2e/timeline.ts";
import { idOf, LONG, PLAIN, THREAD, type PostState } from "./fake.ts";

let world: TestWorld;
let state: PostState;

before(async () => {
  world = await openWorld();
  state = world.stateOf<PostState>("post");
  await world.signIn();
});

after(async () => {
  assert.deepEqual(world.fake.unmatched.map((r) => `${r.method} ${r.path}`), []);
  assert.deepEqual(world.fake.problems, []);
  await world.close();
});

const run = async (...args: string[]): Promise<any> => {
  const result = await world.run(["post", ...args, "--json"]);
  assert.equal(result.code, 0, result.stdout);
  return result.json();
};
const refused = async (code: number, pattern: RegExp, ...args: string[]): Promise<void> => {
  const result = await world.run(["post", ...args]);
  assert.equal(result.code, code, result.stdout);
  assert.match(result.stdout, pattern);
};

test("post prints a long post in full: every word, link target, attachment, note and mark", async () => {
  const { post } = await run(idOf(1));
  assert.equal(post.text, LONG.replace("https://t.co/aaaaaaaaaa", "https://garden.example/a-long/path?x=1&y=2"));
  assert.deepEqual(post.links, ["https://garden.example/a-long/path?x=1&y=2"]);
  assert.deepEqual(post.attachments.map((a: any) => [a.n, a.kind, a.size, a.seconds, a.alt]), [[1, "photo", "1200x800", "-", "A pond, seen from above"], [2, "video", "1920x1080", 21, "-"], [3, "gif", "1920x1080", "-", "-"]]);
  assert.equal(post.attachments[0].url, "https://pbs.twimg.com/media/pond?format=jpg&name=orig");
  assert.match(post.attachments[1].url, /1920x1080\/dig\.mp4/);
  assert.equal(post.video_title, "Garden film: How the pond was dug");
  assert.equal(post.community_note, "The pond is older than the post says.");
  assert.equal(post.tagged, "@pond_keeper (Keeper & Co)");
  assert.equal(post.marked, "made with AI");
  assert.deepEqual(post.counts, { replies: 5, reposts: 4, quotes: 2, likes: 30, bookmarks: 6, views: 987 });
  // A comment is a row: the same numbers in columns.
  const [row] = (await run(idOf(1))).comments;
  assert.deepEqual([row.replies, row.reposts, row.quotes, row.likes, row.views], [21, 32, 43, 54, 7600]);
});

test("post prints every word of a post three quotes deep, which X sends cut, and asks for no more than that", async () => {
  const words = LONG.replace("https://t.co/aaaaaaaaaa", "https://garden.example/a-long/path?x=1&y=2");
  assert.equal((await run(idOf(10), "--comments", "0")).post.quoted.quoted.text, words);
  assert.equal((await run("view", idOf(10), idOf(7))).posts[0].quoted.quoted.text, words);
  assert.equal(world.fake.sent("posts-whole").length, 2);
  // Whole already: asked for once, printed without a mark.
  assert.equal((await run(idOf(14))).post.quoted.quoted.text, PLAIN);
  world.fake.override("posts-whole", { status: 500, body: "" }, 1);
  assert.match((await run(idOf(10))).post.quoted.quoted.text, new RegExp(`X cuts long texts here, this one after \\d+ characters: run \`x-axi post ${idOf(12)}\``));
});

test("post prints the quoted post and the post that one quotes, and says so when a quoted post is gone", async () => {
  const { quoted } = (await run(idOf(1))).post;
  assert.equal(quoted.by, "@second_writer (The second_writer)");
  assert.equal(quoted.quoted.text, "The innermost post & its picture");
  assert.equal(quoted.quoted.attachments[0].url, "https://pbs.twimg.com/media/inner?format=jpg&name=orig");
  const gone = (await run(idOf(6))).post.quoted;
  assert.deepEqual(gone, { id: idOf(900), by: "@gone_writer", text: "(X does not show this post: This Post was deleted by the Post author.)" });
});

test("post prints a poll with its votes, a poll of pictures, and the box of a link", async () => {
  const { poll } = (await run(idOf(4))).post;
  assert.deepEqual(poll, { total_votes: 4, ended: "2026-01-06 10:00", final: true, choices: [{ choice: "Oak", votes: 3, percent: 75 }, { choice: "Elm", votes: 1, percent: 25 }] });
  const pictures = (await run(idOf(5))).post.poll;
  assert.equal(pictures.final, false);
  assert.deepEqual(pictures.choices[0], { choice: "Red", votes: 2, percent: 100, picture: "https://pbs.twimg.com/card_img/1/red" });
  assert.deepEqual((await run(idOf(7))).post.link_preview, { kind: "link", title: "Trees of the valley", description: "A walk | in pictures", site: "garden.example", url: "https://garden.example/trees" });
});

test("post prints the first comments with their nested replies and attachments, without advertising, and says how many X counts", async () => {
  const answer = await run(idOf(1));
  assert.deepEqual(answer.comments.map((c: any) => [c.id, c.level, c.answers, c.by]), [[idOf(40), 1, "post", "@first_guest (The first_guest)"], [idOf(41), 2, idOf(40), "@sample_writer (The sample_writer)"], [idOf(42), 1, "post", "@second_guest (The second_guest)"]]);
  assert.equal(answer.comments[0].text, "Lovely | pond\nsecond line");
  assert.match(answer.comments[0].attached, /photo https:\/\/pbs\.twimg\.com\/media\/guest\?format=jpg&name=orig \(alt: My own pond\); quotes @second_writer \([^)]+\) \d+: "What I quote" \[quotes @third_writer/);
  assert.match(answer.comments_shown, /^2 comments and 1 nested reply; X counts 5 replies to this post; more below$/);
  const one = await run(idOf(1), "--comments", "1");
  assert.equal(one.comments.length, 2);
  const none = await run(idOf(1), "--comments", "0");
  assert.equal(none.comments, "not printed: X counts 5 replies");
  assert.equal((await run(idOf(7))).comments, "0 comments");
});

test("post reads several posts in the order given, and says what it cannot find", async () => {
  const { posts } = await run("view", idOf(7), `https://x.com/sample_writer/status/${idOf(4)}`, idOf(901));
  assert.deepEqual(posts.map((p: any) => p.id), [idOf(7), idOf(4), idOf(901)]);
  assert.match(posts[2].text, /X does not show this post/);
  await refused(1, /code: NOT_FOUND/, idOf(901));
  await refused(2, /is not a post/, "tree");
});

test("post thread reads all parts from any of them, also behind the second request", async () => {
  const whole = await run("thread", idOf(22));
  assert.deepEqual(whole.posts.map((p: any) => p.text), Array.from({ length: THREAD }, (_, i) => `Part ${i + 1}`));
  assert.equal(whole.author, "@sample_writer (Sample Writer)");
  assert.match(whole.count, /9 posts: this is the whole thread/);
  const middle = await run(idOf(22));
  assert.deepEqual(middle.above.map((p: any) => p.text), ["Part 1", "Part 2"]);
  assert.deepEqual(middle.thread_goes_on.map((p: any) => p.text), ["Part 4", "Part 5", "Part 6"]);
  assert.match(middle.thread_is_longer, /post thread/);
  assert.match((await run("thread", idOf(7))).count, /1 post: the author wrote no thread/);
  await refused(1, /code: NOT_FOUND/, "thread", idOf(901));
});

test("a post says where it stood in the list it was opened from, what lies beside it and what can be done with it", async () => {
  const thread = await run("thread", idOf(22));
  assert.equal(thread.page, `https://x.com/i/status/${idOf(22)}`);
  assert.match(thread.open, /x-axi post <id>/);
  const { page, place, tabs, actions } = await run(thread.posts[1].id);
  assert.equal(page, `https://x.com/i/status/${idOf(21)}`);
  assert.match(place.in, /^the thread around post \d+22/);
  assert.equal(place.above, `${idOf(20)} Part 1`);
  assert.equal(place.below, `${idOf(22)} Part 3`);
  assert.match(tabs, /Post \(this one\).*x-axi post quotes/);
  const commands = actions.map((one: any) => one.command);
  for (const wanted of [`x-axi write comment ${idOf(21)}`, `x-axi react repost ${idOf(21)}`, "x-axi people @sample_writer"]) assert.ok(commands.some((command: string) => command.startsWith(wanted)), wanted);
  assert.ok(!commands.some((command: string) => command.startsWith("x-axi post look")));
  assert.equal((await run(idOf(1))).actions[0].command, `x-axi post look ${idOf(1)}`);
});

test("post download saves every file of the post and its quotes once, the best video, and goes on after a cut", async () => {
  const out = join(world.work, "media");
  world.fake.cut("post-video", 1000, 1);
  const first = await run("download", idOf(1), "--out", out);
  assert.match(first.result, /^4 of 4 attachments on disk/);
  assert.deepEqual(first.files.map((f: any) => [f.post, f.n, f.kind, f.status]), [[idOf(1), 1, "photo", "downloaded"], [idOf(1), 2, "video", "downloaded"], [idOf(1), 3, "gif", "downloaded"], [idOf(3), 1, "photo", "downloaded"]]);
  for (const file of first.files) assert.equal(statSync(file.path).size, file.bytes);
  assert.equal(readFileSync(first.files[1].path).subarray(4, 8).toString(), "ftyp");
  assert.ok(existsSync(first.manifest));
  assert.ok(world.fake.sent("post-video").every((r) => r.path.includes("1920x1080") && r.headers.cookie === undefined));
  const sent = world.fake.sent("post-video").length;
  const again = await run("download", idOf(1), "--out", out);
  assert.deepEqual([...new Set(again.files.map((f: any) => f.status))], ["exists"]);
  assert.equal(world.fake.sent("post-video").length, sent);
  assert.match((await run("download", idOf(4), "--out", out)).files, /0 attachments/);
});

test("post download says which file failed and exits with 1", async () => {
  world.fake.override("post-picture", { status: 404, body: "" }, 1);
  const result = await world.run(["post", "download", idOf(3), "--out", join(world.work, "failed"), "--json"]);
  assert.equal(result.code, 1);
  assert.match(result.json().result, /^0 of 1 attachment on disk.*1 failed/);
  assert.equal(result.json().files[0].status, "failed");
});

/** Real files, because ffmpeg has to read them: a picture, and a film of 4 seconds. */
const drawn = (name: string, ...how: string[]): Buffer => {
  const path = join(world.work, name);
  execFileSync("ffmpeg", ["-v", "error", "-y", "-f", "lavfi", "-i", "testsrc=duration=4:size=320x180:rate=5", ...how, path]);
  return readFileSync(path);
};
const sizeOf = (path: string): string => execFileSync("ffprobe", ["-v", "error", "-show_entries", "stream=width,height", "-of", "csv=p=0", path]).toString().trim();
const files = (): void => {
  world.fake.override("post-picture", { body: drawn("one.jpg", "-frames:v", "1"), headers: { "content-type": "image/jpeg" } }, 50);
  world.fake.override("post-video", { body: drawn("film.mp4"), headers: { "content-type": "video/mp4" } }, 50);
};

test("post look puts the pictures and video frames of a post and its quotes on one labelled sheet, with X's own subtitles", async () => {
  files();
  const seen = await run("look", idOf(1));
  assert.match(seen.on_the_sheets, /^4 files as \d+ pictures/);
  assert.equal(seen.sheets.length, 1);
  assert.match(sizeOf(seen.sheets[0]), /^15\d\d,\d+$/);
  const [film] = seen.said;
  assert.deepEqual([film.id, film.n, film.from, film.language], [idOf(1), 2, "X's own subtitles", "en"]);
  assert.equal(film.words, "0:01 First we dig a hole for the pond.\n0:31 Then comes the water.");
  // Small files are enough for a sheet.
  assert.ok(world.fake.sent("post-video").slice(-2).every((r) => !r.path.includes("1920x1080")));
  const more = await run("look", idOf(1), "--frames", "9", "--no-speech");
  assert.equal(more.said, undefined);
  assert.match(more.on_the_sheets, /^4 files as (1[2-9]|20) pictures/);
  assert.equal((await run("look", idOf(4))).sheets, "0 pictures and videos on these posts");
  assert.equal((await run("look", idOf(1), idOf(4), "--no-speech")).nothing_to_see_on, idOf(4), "of several posts the ones without a picture are named");
  await refused(1, /there is no post 99999999999999999999/, "view", "9".repeat(20));
  await refused(2, /--frames is 1 to 60/, "look", idOf(1), "--frames", "0");
});

test("post look writes the sound down where X has no subtitles, and says what is missing when it cannot", async () => {
  files();
  world.fake.override("post-playlist", { body: "#EXTM3U\n", headers: { "content-type": "application/x-mpegURL" } }, 50);
  // In the place of the recognition itself, which needs a model of a gigabyte: a program that answers as the script does.
  const tools = join(world.work, "tools");
  mkdirSync(tools);
  writeFileSync(join(tools, "uv"), `#!${process.execPath}\nfor (const file of process.argv.slice(2).filter((a) => a.endsWith(".mp4"))) console.log(JSON.stringify({ file, language: "tr", lines: [{ at: 0.4, text: " Merhaba" }, { at: 2, text: " bahçe." }] }));\n`);
  chmodSync(join(tools, "uv"), 0o755);
  // The files of a look stay for a day: this one begins without them.
  rmSync(dirname((await run("look", idOf(1), "--no-speech")).sheets[0]), { recursive: true });
  const look = async (path: string): Promise<any> => (await world.run(["post", "look", idOf(1), "--json"], { env: { PATH: path } })).json();
  const [heard] = (await look(`${tools}${delimiter}${process.env.PATH}`)).said;
  assert.deepEqual([heard.from, heard.language, heard.words], ["written down on this computer from the sound", "tr", "0:00 Merhaba bahçe."]);
  const bare = join(world.work, "bare");
  mkdirSync(bare);
  symlinkSync(execFileSync("sh", ["-c", "command -v ffmpeg"]).toString().trim(), join(bare, "ffmpeg"));
  const deaf = await look(bare);
  assert.equal(deaf.sheets.length, 1);
  assert.match(deaf.said[0].words, /`uv` is not installed/);
  const blind = await look(tools);
  assert.equal(blind.sheets, "none could be made");
  assert.match(blind.not_shown[0], /ffmpeg is not installed/);
  assert.match(blind.said[0].words, /Merhaba/);
});

test("post quotes pages through the quotes in both orders", async () => {
  const first = await run("quotes", idOf(2));
  assert.equal(first.quotes.length, 20);
  const cursor = afterOf(first);
  assert.deepEqual((await run("quotes", idOf(2), "--after", cursor)).quotes.map((q: any) => q.text), Array.from({ length: 20 }, (_, i) => `Quote ${21 + i}`));
  assert.equal((await run("quotes", idOf(2), "--limit", "44")).quotes.at(-1).text, "Quote 44");
  await run("quotes", idOf(2), "--latest");
  assert.equal(state.asked.filter((a) => a.of === "quotes").at(-1)?.variables.product, "Latest");
  const exact = await run("quotes", idOf(2), "--limit", "3", "--fields", "text");
  assert.deepEqual(exact.quotes.map((q: any) => q.text), ["Quote 1", "Quote 2", "Quote 3"]);
  assert.deepEqual((await run("quotes", idOf(2), "--limit", "2", "--after", afterOf(exact))).quotes.map((q: any) => q.text), ["Quote 4", "Quote 5"]);
  await refused(2, /was not printed for this list/, "quotes", idOf(2), "--after", "garbage");
  await refused(2, /was not printed for this list/, "quotes", idOf(2), "--latest", "--after", afterOf(exact));
  const all = await run("quotes", idOf(2), "--all", "--full");
  assert.equal(all.quotes.length, 45);
  assert.match(all.showing, /whole list|the end/);
  assert.match((await run("quotes", idOf(4))).quotes, /0 quotes of post/);
  // A post that is not there has no "0 quotes": it is a mistake.
  await refused(1, /code: NOT_FOUND/, "quotes", idOf(901));
});

test("post reposters lists the people, or says that there are none", async () => {
  assert.deepEqual((await run("reposters", idOf(1))).accounts.map((p: any) => p.user), ["@guest_one", "@guest_two", "@guest_three"]);
  const one = await run("reposters", idOf(1), "--limit", "1");
  assert.deepEqual(one.accounts.map((p: any) => [p.user, p.bio]), [["@guest_one", "Grows trees, see https://trees.example/"]]);
  assert.deepEqual((await run("reposters", idOf(1), "--after", afterOf(one))).accounts.map((p: any) => p.user), ["@guest_two", "@guest_three"]);
  await refused(2, /was not printed for this list/, "reposters", idOf(1), "--after", "garbage");
  assert.match((await run("reposters", idOf(4))).accounts, /0 accounts/);
  await refused(1, /code: NOT_FOUND/, "reposters", idOf(901));
});

test("a list of people goes on below a page that X marks as the last one while its cursor names a place below", async () => {
  const all = await run("reposters", idOf(2), "--all");
  assert.deepEqual(all.accounts.map((p: any) => p.user), ["@guest_four", "@guest_five"]);
  assert.doesNotMatch(JSON.stringify(all.help), /--after/);
});

test("post history shows the versions of an edited post, and says when there is only one", async () => {
  const { versions } = await run("history", idOf(8));
  assert.deepEqual(versions.map((v: any) => [v.version, v.text]), [["latest", "The words after the edit"], ["1", "The words before the edit"]]);
  assert.equal((await run(idOf(8))).post.edited, "1 time");
  assert.match((await run("history", idOf(4))).versions, /0 earlier versions/);
  await refused(1, /code: NOT_FOUND/, "history", idOf(901));
});
