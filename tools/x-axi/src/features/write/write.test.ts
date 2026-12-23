import assert from "node:assert/strict";
import { truncateSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { openWorld, type TestWorld } from "../../../test/e2e/harness.ts";
import { CLOSED, HERBS, OTHER, OWN, REPOST, SECRET, SHIPS, type WriteState } from "./fake.ts";

let world: TestWorld;
let state: WriteState;

before(async () => {
  world = await openWorld();
  state = world.stateOf<WriteState>("write");
  await world.signIn();
});

after(async () => {
  assert.deepEqual(world.fake.unmatched.map((r) => `${r.method} ${r.path}`), []);
  assert.deepEqual(world.fake.problems, []);
  await world.close();
});

const call = async (code: number, ...args: string[]): Promise<any> => {
  const result = await world.run(["write", ...args, "--json"]);
  assert.equal(result.code, code, result.stdout);
  return result.json();
};
const file = (name: string, bytes: Buffer | string): string => {
  const path = join(world.work, name);
  writeFileSync(path, bytes);
  return path;
};
const png = (name: string): string => file(name, Buffer.from("\x89PNG\r\n\x1a\n........", "latin1"));
const box = (name: string, body: Buffer): Buffer => {
  const head = Buffer.alloc(8);
  head.writeUInt32BE(body.length + 8);
  head.write(name, 4, "latin1");
  return Buffer.concat([head, body]);
};
const film = (name: string, seconds: number): string => {
  const mvhd = Buffer.alloc(100);
  mvhd.writeUInt32BE(1000, 12);
  mvhd.writeUInt32BE(seconds * 1000, 16);
  return file(name, Buffer.concat([box("ftyp", Buffer.from("isom0000")), box("free", Buffer.alloc(5)), box("moov", box("mvhd", mvhd))]));
};

/** All that the recipe runs in the page, over every part of it, with the texts it writes once put back where they are used. */
const page = (answer: any): string =>
  [...answer.batch, ...(answer.batch_2 ?? [])]
    .map((one: any) => String(one.input.text ?? "").replace(/^await\(async\(\)=>\{const ((?:\$\d='(?:[^'\\]|\\.)*',)*)([^]*)$/, (_, once: string, rest: string) => [...once.matchAll(/(\$\d)=('(?:[^'\\]|\\.)*'),/g)].reduce((text, [, name, value]) => text.replaceAll(name as string, () => value as string), rest)))
    .join("\n");
const presses = (answer: any): number => page(answer).split(".click()").length - 1;

test("write post never pretends: it checks the text, prints it with the filled composer, the steps and the read-back, and fails", async () => {
  const answer = await call(1, "post", "--text", "Good morning & hello");
  assert.deepEqual([answer.outcome, answer.as, answer.text, answer.length], ["needs-browser", "@sample_reader", "Good morning & hello", "20 of 280"]);
  assert.equal(answer.page, "https://x.com/compose/post?text=Good%20morning%20%26%20hello");
  assert.match(answer.error, /^not posted/);
  assert.ok(answer.steps.some((step: string) => step.startsWith("Press 'Post'")));
  assert.equal(answer.read_back, "x-axi people posts me --limit 3 --full --fresh");
  assert.deepEqual(answer.batch.map((one: any) => one.name), ["navigate", "javascript_tool"]);
  assert.equal(answer.batch[0].input.url, answer.page);
  assert.match(page(answer), /C\('Post','\[role=dialog\]','Good morning & hello'\)[\s\S]*\/sample_reader\\\/status/);
  assert.equal((await call(1, "post", "--text-file", file("post.txt", "One\r\n\r\nTwo\n"))).text, "One\n\nTwo");
});

test("write post counts as X counts, and knows the limit of the account", async () => {
  // A link is 23, an emoji 2 whatever it is made of, a wide sign 2.
  assert.equal((await call(1, "post", "--text", "a https://example.com/a/very/long/path/that/goes/on/and/on 👩‍👩‍👧 🇹🇷 日 é example.org")).length, "60 of 280");
  assert.equal((await call(1, "post", "--text", "x".repeat(280))).length, "280 of 280");
  assert.match((await call(2, "post", "--text", "x".repeat(281))).error, /counts 281 on X; this account can write 280/);
  state.premium = true;
  const long = await call(1, "post", "--text", "x".repeat(3000));
  assert.equal(long.length, "3000 of 25000");
  // Too long for an address: the text is pasted.
  assert.equal(long.page, "https://x.com/compose/post");
  assert.ok(long.steps.some((step: string) => step.startsWith("Paste `text` above")));
  assert.match(page(long), /F\('x{3000}'/);
  await call(2, "post", "--text", "x".repeat(25_001));
  state.premium = false;
  await call(2, "post");
  await call(2, "post", "--text", "a", "--text-file", "b");
  await call(2, "post", "--text-file", join(world.work, "missing.txt"));
});

test("write post --media checks that every file exists and fits X's rules", async () => {
  const answer = await call(1, "post", "--text", "Look", "--media", png("one.png"), "--media", film("clip.mp4", 21));
  assert.deepEqual(answer.files.map((f: any) => [f.kind, f.seconds, f.path]), [["photo", "-", join(world.work, "one.png")], ["video", 21, join(world.work, "clip.mp4")]]);
  assert.ok(answer.steps.some((step: string) => /Add media.*2 files/.test(step)));
  assert.equal((await call(1, "post", "--media", png("one.png"))).text, "(no text)");
  const wrong = async (pattern: RegExp, ...files: string[]): Promise<void> => assert.match((await call(2, "post", "--text", "Look", ...files.flatMap((path) => ["--media", path]))).error, pattern);
  await wrong(/there is no file/, join(world.work, "none.png"));
  await wrong(/no kind of file that X takes/, file("fake.png", "just some text"));
  await wrong(/is empty/, file("empty.png", ""));
  await wrong(/5 files; a post takes 4/, ...["1", "2", "3", "4", "5"].map((n) => png(`${n}.png`)));
  await wrong(/named twice/, png("one.png"), png("one.png"));
  await wrong(/200 s \(limit 140 s\): this account cannot/, film("long.mp4", 200));
  const gif = file("big.gif", "GIF89a..........");
  truncateSync(gif, 16 * 1024 * 1024);
  await wrong(/takes a GIF up to 15.0 MB/, gif);
  const photo = png("big.png");
  truncateSync(photo, 6 * 1024 * 1024);
  assert.match((await call(1, "post", "--media", photo)).notes[0], /makes it smaller than 5 MB/);
  state.premium = true;
  assert.equal((await call(1, "post", "--media", film("long.mp4", 200))).notes, undefined);
  assert.match((await call(1, "post", "--media", film("longer.mp4", 700))).notes[0], /700 s \(limit 600 s\)/);
  state.premium = false;
});

test("write post --poll checks the choices and the time, and says what to press", async () => {
  const answer = await call(1, "post", "--text", "Tea or coffee?", "--poll", " Tea ", "--poll", "Coffee", "--poll", "Water", "--poll-for", "36h");
  assert.deepEqual(answer.poll, { choices: ["Tea", "Coffee", "Water"], runs_for: "1d 12h" });
  // Another length than X's own day is chosen in a calendar, by hand: the recipe ends before the post is sent.
  assert.equal(presses(answer), 2);
  assert.match(page(answer), /F\('Water',\/\^Choice 3/);
  assert.match(answer.help.join("\n"), /NOT done after the batch.*set 'Ends in 24h' to 1d 12h, then press 'Post' once/);
  const day = await call(1, "post", "--text", "Yes?", "--poll", "Yes", "--poll", "No");
  assert.equal(presses(day), 2);
  assert.match(page(day), /C\('Post','\[role=dialog\]','Yes\?'\)/);
  const steps = answer.steps.join("\n");
  assert.match(steps, /'Add poll'.*'Add choice' once/);
  assert.match(steps, /'Choice 1': "Tea"; 'Choice 2': "Coffee"; 'Choice 3': "Water"/);
  // X's button counts in hours up to two days, and its window is a calendar, not a length of time.
  assert.match(steps, /says 'Ends in 24h'\. A calendar .* the day and the time 1d 12h from now, .*'Ends in 36h'/);
  assert.ok(steps.indexOf("'Add poll'") < steps.indexOf("Press 'Post'"));
  assert.equal((await call(1, "post", "--text", "Yes?", "--poll", "Yes", "--poll", "No")).poll.runs_for, "1d");
  const three = (await call(1, "post", "--text", "Yes?", "--poll", "Yes", "--poll", "No", "--poll-for", "3d", "--who-can-reply", "following")).steps.join("\n");
  assert.match(three, /the day 3 days from now and keep the time, .*'Ends in 3d'[\s\S]*an open lock with the label 'Who can reply: Everyone'.*choose 'Accounts you follow'/);
  assert.equal((await call(1, "post", "--text", "Yes?", "--poll", "x".repeat(25), "--poll", "No", "--poll-for", "7d")).poll.runs_for, "7d");
  const wrong = async (pattern: RegExp, ...args: string[]): Promise<void> => assert.match((await call(2, "post", ...args)).error, pattern);
  await wrong(/2 to 4 choices, this one 1/, "--text", "Yes?", "--poll", "Yes");
  await wrong(/2 to 4 choices, this one 5/, "--text", "Yes?", ...["1", "2", "3", "4", "5"].flatMap((n) => ["--poll", n]));
  await wrong(/choice 2 of the poll has 26 characters/, "--text", "Yes?", "--poll", "Yes", "--poll", "x".repeat(26));
  await wrong(/choice 1 of the poll has 0 characters/, "--text", "Yes?", "--poll", " ", "--poll", "No");
  for (const time of ["4m", "7d1m", "0h"]) await wrong(/from 5 minutes to 7 days/, "--text", "Yes?", "--poll", "Yes", "--poll", "No", "--poll-for", time);
  for (const time of ["soon", "3", "m"]) await wrong(/no length of time/, "--text", "Yes?", "--poll", "Yes", "--poll", "No", "--poll-for", time);
  await wrong(/--poll-for needs a poll/, "--text", "Yes?", "--poll-for", "3d");
  await wrong(/no pictures and no video/, "--text", "Yes?", "--poll", "Yes", "--poll", "No", "--media", png("one.png"));
  await wrong(/the text is empty|needs a question/, "--poll", "Yes", "--poll", "No");
});

test("write post --who-can-reply and --community name the menu entries, and refuse a community the owner is not in", async () => {
  const limited = await call(1, "post", "--text", "Friends only", "--who-can-reply", "network");
  assert.equal(limited.who_can_reply, "only accounts the author follows, and those they follow");
  assert.ok(limited.steps.some((step: string) => step.includes("choose 'Accounts you follow & who they follow'")));
  assert.match(page(limited), /C\('Accounts you follow & who they follow','\[role=menu\]'\)/);
  assert.match((await call(2, "post", "--text", "Hi", "--who-can-reply", "friends")).error, /not one of everyone, verified/);
  for (const name of [HERBS, `https://x.com/i/communities/${HERBS}`, "herb & growers"]) {
    const answer = await call(1, "post", "--text", "Hello", "--community", name);
    assert.deepEqual(answer.community, { id: HERBS, name: "Herb & growers", url: `https://x.com/i/communities/${HERBS}`, rules: ["Be kind.", "No ads."] });
    assert.match(answer.steps[1], /'My Communities' choose 'Herb & growers'/);
    assert.match(page(answer), /'Posting to Herb & growers'/);
  }
  assert.match((await call(1, "post", "--text", "Hello", "--community", SHIPS)).error, /not a member of the community Ships/);
  assert.equal((await call(1, "post", "--text", "Hello", "--community", "1000000000000000999")).code, "NOT_FOUND");
  assert.match((await call(2, "post", "--text", "Hello", "--community", HERBS, "--who-can-reply", "verified")).error, /in a community its members can reply/);
});

test("write thread checks every post and gives the steps in order", async () => {
  const cover = png("cover.png");
  const answer = await call(1, "thread", "--post", "First", "--post", "Second", "--post", "Third", "--media", `2:${cover}`);
  assert.deepEqual(answer.posts.map((p: any) => [p.n, p.text, p.files?.length ?? 0]), [[1, "First", 0], [2, "Second", 1], [3, "Third", 0]]);
  assert.equal(answer.page, "https://x.com/compose/post?text=First");
  assert.equal(answer.steps.filter((step: string) => step.startsWith("Press 'Add another post'")).length, 2);
  assert.ok(answer.steps.some((step: string) => step.includes("'Post all'")));
  assert.deepEqual(answer.then_upload.paths, [cover]);
  assert.match(page(answer), /F\('Second'.*,1\)[\s\S]*F\('Third'.*,1\);\(await C\('Post all','\[role=dialog\]','Third'\)/);
  assert.deepEqual((await call(1, "thread", "--text-file", file("thread.txt", "One\nmore\n---\nTwo\n"))).posts.map((p: any) => p.text), ["One\nmore", "Two"]);
  await call(2, "thread", "--post", "Alone");
  await call(2, "thread", "--post", "One", "--post", " ");
  assert.match((await call(2, "thread", "--post", "One", "--post", "x".repeat(281))).error, /^post 2 counts 281/);
  assert.match((await call(2, "thread", "--post", "One", "--post", "Two", "--media", `3:${cover}`)).error, /there is no post 3/);
  await call(2, "thread", "--post", "One", "--post", "Two", "--media", cover);
});

test("write quote and write comment check the post they are about, and open the composer on it", async () => {
  const quote = await call(1, "quote", `https://x.com/sample_writer/status/${OTHER}`, "--text", "Worth reading");
  assert.deepEqual([quote.quotes.by, quote.quotes.text], ["@sample_writer", "What do you think?"]);
  assert.equal(quote.page, `https://x.com/compose/post?quote_tweet_id=${OTHER}&text=Worth%20reading`);
  const comment = await call(1, "comment", OTHER, "--text", "A lot", "--media", png("one.png"));
  assert.equal(comment.answers.id, OTHER);
  assert.equal(comment.page, `https://x.com/compose/post?in_reply_to=${OTHER}&text=A%20lot`);
  assert.equal(comment.read_back, "x-axi people replies me --limit 3 --full --fresh");
  assert.match((await call(1, "comment", CLOSED, "--text", "Me too")).error, /limited who can reply/);
  assert.equal((await call(1, "quote", CLOSED, "--text", "Me too")).outcome, "needs-browser");
  assert.equal((await call(1, "quote", SECRET, "--text", "Look")).code, "FORBIDDEN");
  assert.match((await call(2, "comment", REPOST, "--text", "Hi")).error, new RegExp(`is a repost.*${OTHER}`));
  assert.equal((await call(1, "comment", "2000000000000004999", "--text", "Hi")).code, "NOT_FOUND");
  await call(2, "quote", OTHER);
});

test("write delete deletes an own post at once, names it, and reads back that it is gone", async () => {
  const planned = await call(0, "delete", OWN, "--dry-run");
  assert.match(planned.target, /^post \d+ by @sample_reader: deneme/);
  assert.match(planned.way_back, /^none: /);
  assert.equal(planned.would_send.operation, "write-delete");
  assert.equal((await call(1, "delete", OTHER)).code, "FORBIDDEN");
  assert.match((await call(2, "delete", REPOST)).error, /is a repost/);
  assert.deepEqual(state.deleted, []);
  state.slow = 1;
  const done = await call(0, "delete", OWN);
  assert.equal(done.outcome, "applied");
  assert.deepEqual(done.changed, [{ what: "post", before: "there", after: "gone" }]);
  assert.deepEqual(state.deleted, [OWN]);
  assert.equal((await call(1, "delete", OWN)).code, "NOT_FOUND");
});

test("write delete says so when X refuses it or keeps the post", async () => {
  state.deleted = [];
  world.fake.override("write-delete", { status: 404, body: "" }, 1);
  assert.match((await call(1, "delete", OWN)).error, /nothing was changed/);
  state.slow = 9;
  assert.notEqual((await world.run(["write", "delete", OWN, "--json"])).json().outcome, "applied");
  state.slow = 0;
});
