import assert from "node:assert/strict";
import { test } from "node:test";
import { execFileSync } from "node:child_process";
import { join } from "node:path";
import { statSync, writeFileSync } from "node:fs";
import { bench, changed } from "../../../test/e2e/bench.ts";
import { FILM, FRESH, KEPT, ME, MINE, OLD, POEM, SHIP, worldOf, type Threads } from "../../../test/e2e/threads.ts";

const it = bench("write");
const site = (): Threads => worldOf(it.world.fake);
const idIn = (answer: any): string => /DNew\d{7}/.exec(JSON.stringify(answer))?.[0] as string;

test("a post of words, with a topic and who can reply; the longest text goes, one more sign does not", async () => {
  const made = await it.ok("post", "--text", "Good morning,\nall & everybody", "--topic", "#herbs", "--who", "following");
  const post = site().posts[idIn(made)];
  assert.deepEqual([post.by, post.text, post.community], [ME, "Good morning,\nall & everybody", "herbs"]);
  assert.equal(JSON.parse(it.sent("post-text").text_post_app_info).reply_control, 1);
  assert.deepEqual([changed(made).who_can_reply, changed(made).topic], ["following", "herbs"]);
  assert.ok(made.help.includes(`Undo: \`threads-axi write delete ${idIn(made)}\``), JSON.stringify(made.help));
  // Threads sends words as they were written: what looks like HTML is what somebody typed.
  const typed = 'deneme <b>&amp; "q" &#39;';
  assert.equal(changed(await it.ok("post", "--text", typed)).text, typed);
  await it.ok("post", "--text", "🌱".repeat(500));
  assert.match((await it.no("VALIDATION_ERROR", "post", "--text", "🌱".repeat(501))).error, /501 characters/);
  const sent = site().writes.length;
  await it.ok("post", "--text", "Not yet", "--dry-run");
  await it.no("VALIDATION_ERROR", "post");
  assert.equal(site().writes.length, sent);
});

test("pictures and a video: each file is sent first, then the post that names them", async () => {
  const file = (name: string, ...how: string[]): string => {
    const path = join(it.world.work, name);
    execFileSync("ffmpeg", ["-v", "error", "-y", "-f", "lavfi", "-i", "testsrc=duration=2:size=320x180:rate=5", ...how, path]);
    return path;
  };
  const [jpg, png, mp4] = [file("a.jpg", "-frames:v", "1"), file("b.png", "-frames:v", "1"), file("c.mp4")];
  site().writes.length = 0;
  await it.ok("post", "--text", "One", "--file", jpg, "--alt", "a pattern");
  assert.deepEqual(site().writes.map((one) => one.of), ["upload-picture", "post-file"]);
  assert.deepEqual([site().writes[0]?.sent.upload_media_width, site().writes[0]?.sent.type, it.sent("post-file").custom_accessibility_caption], [320, "image/jpeg", "a pattern"]);
  // A dry run knows the file that would go out.
  assert.ok(JSON.stringify(await it.ok("post", "--text", "One", "--file", jpg, "--dry-run")).includes(`(${statSync(jpg).size} bytes)`));
  site().writes.length = 0;
  const several = await it.ok("post", "--file", png, "--file", mp4);
  assert.deepEqual(site().writes.map((one) => one.of), ["upload-picture", "upload-video", "post-files"]);
  assert.equal(site().writes[1]?.sent.upload_media_duration_ms, 2000);
  assert.equal(site().posts[idIn(several)].carousel_media.length, 2);
  const text = join(it.world.work, "words.txt");
  writeFileSync(text, "no picture");
  assert.match((await it.no("VALIDATION_ERROR", "post", "--file", text)).error, /no kind of file/);
  await it.no("VALIDATION_ERROR", "post", "--file", join(it.world.work, "missing.jpg"));
  await it.no("VALIDATION_ERROR", "post", "--text", "x", "--file", jpg, "--poll", "a", "--poll", "b");
});

test("a poll", async () => {
  const made = await it.ok("post", "--text", "Tea or water?", "--poll", "Tea", "--poll", "Water");
  assert.deepEqual(site().posts[idIn(made)].poll.tallies.map((one: any) => one.text), ["Tea", "Water"]);
  assert.match((await it.no("VALIDATION_ERROR", "post", "--text", "x", "--poll", "Tea")).error, /2 to 4 answers/);
  await it.no("VALIDATION_ERROR", "post", "--text", "x", "--poll", "Tea", "--poll", "w".repeat(26));
});

test("a thread goes out post by post, each below the one before", async () => {
  site().writes.length = 0;
  const said = await it.ok("thread", "--post", "First", "--post", "Second", "--post", "Third", "--topic", "herbs", "--who", "mentioned");
  assert.deepEqual([changed(said).who_can_reply, changed(said).topic], ["mentioned", "herbs"]);
  const made = Object.entries(site().posts).filter(([, one]) => ["First", "Second", "Third"].includes(one.text));
  assert.deepEqual(made.map(([, one]) => [one.text, one.answers]), [["First", undefined], ["Second", made[0]?.[0]], ["Third", made[1]?.[0]]]);
  assert.equal(changed(said).ids, made.map(([id]) => id).join(", "));
  assert.match(said.help.join(), new RegExp(`Undo, each post by itself: \`threads-axi write delete ${made[2]?.[0]}\`, .*${made[0]?.[0]}`));
  // When one fails, the answer says which stand already.
  it.world.fake.override("post-text", { status: 400, body: { message: "Please wait", status: "fail" } }, 1);
  const failed = await it.world.run(["write", "thread", "--post", "Alone", "--post", "Never", "--json"]);
  assert.equal(failed.code, 1, failed.stdout);
  const alone = Object.keys(site().posts).find((id) => site().posts[id].text === "Alone");
  assert.equal(alone, undefined, "the first post failed");
  await it.no("VALIDATION_ERROR", "thread", "--post", "One only");
  await it.no("VALIDATION_ERROR", "thread", "--post", "a", "--post", "b", "--file", "3:x.jpg");
});

test("a change that Threads makes and answers with an error is found and reported as made", async () => {
  site().stumbles.add("post-text");
  const made = await it.ok("post", "--text", "deneme eins", "--who", "followers");
  assert.deepEqual([made.outcome, site().posts[idIn(made)].text, changed(made).who_can_reply], ["applied", "deneme eins", "followers"]);
  assert.match(made.note, /answered with an error and made the change all the same/);
  site().stumbles.add("post-text");
  const reply = await it.ok("comment", POEM, "--text", "deneme zwei");
  assert.equal(site().posts[idIn(reply)].answers, POEM);
  // The first post of a thread stands, the second was never sent: both are said, with the number of the one that stands.
  site().stumbles.add("post-text");
  const half = await it.no("THREADS_ERROR", "thread", "--post", "deneme drei", "--post", "deneme vier");
  const [first] = Object.keys(site().posts).filter((id) => site().posts[id].text === "deneme drei");
  assert.deepEqual([half.outcome, half.now.ids], ["partial", first]);
  assert.match(half.retry, /^no: a part of it is made/);
  assert.match(JSON.stringify(half.help), new RegExp(`write delete ${first}`));
  site().stumbles.add("post-delete");
  assert.equal((await it.ok("delete", first as string)).outcome, "applied");
  // Turned away for good: nothing stands there, and that is said.
  it.world.fake.override("post-text", { status: 400, body: { message: "Please wait", status: "fail" } }, 1);
  const none = await it.world.run(["write", "post", "--text", "deneme nein", "--json"]);
  assert.equal((none.json() as any).outcome, "not applied", none.stdout);
});

test("a quote, a reply, and the deletion of an own post; another person's stays", async () => {
  const quote = await it.ok("quote", POEM, "--text", "Worth reading");
  assert.equal(site().posts[idIn(quote)].quotes, POEM);
  const reply = await it.ok("comment", POEM, "--text", "deneme");
  assert.equal(site().posts[idIn(reply)].answers, POEM);
  assert.match(reply.target, /Mint grows everywhere/);
  assert.match((await it.no("VALIDATION_ERROR", "quote", SHIP, "--text", "x")).error, /does not let you quote/);
  assert.match((await it.no("VALIDATION_ERROR", "comment", KEPT, "--text", "x")).error, /only some people reply/);
  const gone = await it.ok("delete", idIn(reply));
  assert.match(JSON.stringify(gone), /deleted/);
  assert.equal(site().posts[idIn(reply)], undefined);
  assert.match((await it.no("VALIDATION_ERROR", "delete", FILM)).error, /is not yours/);
  // From the archive too, where Threads answers no request for one post.
  assert.deepEqual(changed(await it.ok("delete", OLD)), { post: "gone" });
  assert.equal(site().posts[OLD], undefined);
  assert.ok(site().posts[FILM]);
});

/** A post of somebody that shows this one as a card: its own menu is not the one that is wanted. */
const quoting = (id: string, shown: string): string => `<div data-pressable-container="true"><a href="/@bo_sails/post/DOther00001"><time>1h</time></a><div role="button" tabindex="0" aria-label="More" onclick="document.title='the wrong menu'">More</div>
<div data-pressable-container="true"><a href="/@sample_reader/post/${id}"><time>3m</time></a><span>${shown}</span></div></div>`;
/**
 * The page of a post as Threads builds it, as far as an edit touches it: posts that quote this one stand above and below, the menu has a
 * wrapper that reads like its item and does nothing, and the editor learns a moment later what was marked.
 */
const editPage = (id: string, shown: string, scripts: string[]): string => `<!DOCTYPE html><html><head><meta charset="utf-8"></head><body>
${quoting(id, shown)}
<div data-pressable-container="true"><a href="/@sample_reader/post/${id}"><time>3m</time></a><span id="shown">${shown}</span><div role="button" tabindex="0" aria-label="More" id="more">More</div></div>
${quoting(id, shown)}
<script>
const put = (html) => document.body.insertAdjacentHTML("beforeend", html);
more.onclick = () => { put('<div role="menu"><div role="group" tabindex="0"><div role="menuitem" tabindex="0" id="item"><span>Edit</span><span>11:20</span></div></div></div>'); item.onclick = open_; };
const open_ = () => {
  document.querySelector("[role=menu]").remove();
  put('<div role="dialog"><div id="box" contenteditable="true" role="textbox"><p>old words</p></div><div role="button" tabindex="0" id="done">Done</div></div>');
  let marked = false;
  document.addEventListener("selectionchange", () => { const all = getSelection().toString().trim() === box.innerText.trim(); setTimeout(() => (marked = all), 200); });
  let old = box.innerHTML;
  // Text that comes before the editor knows what is marked lands behind the old one.
  const insert = (html) => { old = box.innerHTML = marked ? html : old + html; };
  box.addEventListener("input", () => insert(box.innerHTML));
  box.addEventListener("paste", (event) => { event.preventDefault(); insert(event.clipboardData.getData("text/html")); });
  // The page shortens a link and takes the sign from a topic.
  done.onclick = () => { document.body.dataset.saved = JSON.stringify(box.innerText); shown.innerText = box.innerText.replace(/https?:\\/\\//g, "").replace(/#/g, ""); document.querySelector("[role=dialog]").remove(); };
};
(async () => { let said; try { for (const one of ${JSON.stringify(scripts).replace(/</g, "\\u003c")}) said = await (0, eval)("(async () => " + one + ")()"); } catch (error) { said = String(error); } document.body.dataset.said = String(said); })();
</script></body></html>`;
/** What the printed steps do in a real browser: what the last one said, and the text that was saved. */
function inChrome(id: string, shown: string, handed: any): { said: string; saved: string | undefined } {
  const path = join(it.world.work, "page.html");
  writeFileSync(path, editPage(id, shown, handed.batch.filter((one: any) => one.name === "javascript_tool").map((one: any) => one.input.text)));
  const dom = execFileSync("google-chrome", ["--headless", "--disable-gpu", "--no-sandbox", `--user-data-dir=${join(it.world.work, "chrome")}`, "--virtual-time-budget=60000", "--dump-dom", `file://${path}`], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] });
  const data = (name: string): string | undefined => new RegExp(`data-${name}="([^"]*)"`).exec(dom)?.[1]?.replace(/&quot;/g, '"').replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&");
  const saved = data("saved");
  return { said: data("said") ?? dom.slice(-600), saved: saved && JSON.parse(saved) };
}

test("the change of a text is checked, and the page does it by the printed steps", async () => {
  const before = site().writes.length;
  const handed = await it.no("NEEDS_BROWSER", "edit", FRESH, "--text", "Good morning\nto you");
  assert.match(JSON.stringify(handed), new RegExp(`/@sample_reader/post/${FRESH}`));
  assert.deepEqual(inChrome(FRESH, "Good mornig", handed), { said: "done", saved: "Good morning\nto you" });
  // The first line holds a link, which the page shortens, and signs of HTML: nothing of the old text is looked for.
  site().posts[FRESH].text = "https://example.com/x &amp; <b>";
  const next = await it.no("NEEDS_BROWSER", "edit", FRESH, "--text", "https://example.org/y\n<b>&amp; more #herbs");
  assert.deepEqual(inChrome(FRESH, "example.com/x &amp;amp; &lt;b&gt;", next), { said: "done", saved: "https://example.org/y\n<b>&amp; more #herbs" });
  site().posts[FRESH].text = "Good mornig";
  assert.equal(site().writes.length, before);
  assert.match((await it.no("VALIDATION_ERROR", "edit", MINE, "--text", "x")).error, /minutes old/);
  assert.match((await it.no("VALIDATION_ERROR", "edit", POEM, "--text", "x")).error, /is not yours/);
  assert.match(JSON.stringify(await it.ok("edit", FRESH, "--text", "Good mornig")), /has this text already/);
});
