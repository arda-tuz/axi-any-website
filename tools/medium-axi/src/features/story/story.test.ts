import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { openTool, type Tool } from "../../../test/e2e/harness.ts";

let it: Tool;
before(async () => void (it = await openTool()));
after(() => it.close());

const STORY = "@ann_reed/0a1b2c3d4e5f";

test("a fresh story comes from its feed: words, lists, code and links", async () => {
  const { story, page, actions } = await it.ok("story", "view", STORY);
  assert.deepEqual([story.title, story.author, story.published, story.updated, story.topics], ["Herbs on a sill", "Ann Reed", "2026-12-21 08:30", "2026-12-20 10:00", "gardening, herbs"]);
  for (const words of ["Why herbs", "Basil & mint grow on", "Light", "Water", "water(2)", "https://herbs.example/guide"]) assert.ok(story.text.includes(words), words);
  assert.doesNotMatch(story.text, /_\/stat/);
  assert.equal(page, "https://medium.com/@ann_reed/herbs-on-a-sill-0a1b2c3d4e5f");
  assert.ok(actions.length >= 5);
  // The same story by its link, and one whose feed stands on a domain of its own.
  assert.equal((await it.ok("story", "view", "https://medium.com/@ann_reed/herbs-on-a-sill-0a1b2c3d4e5f?source=x")).story.id, "0a1b2c3d4e5f");
  assert.equal((await it.ok("story", "view", "https://herbs.example/own-domain-story-4e5f60718293")).story.text, "From a domain of its own.");
});

test("a long story is cut with its size, and whole with --full", async () => {
  const cut = await it.ok("story", "view", "@ann_reed/1b2c3d4e5f60");
  assert.match(cut.help[0], /--full/);
  const whole = await it.ok("story", "view", "@ann_reed/1b2c3d4e5f60", "--full");
  assert.ok(whole.story.text.length > 6000 && cut.story.text.length < 4500);
  assert.equal(whole.story.text.match(/Thyme likes dry soil/g).length, 300);
});

test("a story the feed does not hold whole is read through the browser", async () => {
  const member = await it.hands("story", "view", "kitchen-notes/3d4e5f607182");
  assert.equal(member.answer.start, "Only the start of the soup.");
  assert.match(member.answer.error, /only the start/);
  assert.equal(member.page, "https://medium.com/p/3d4e5f607182");
  assert.match((await it.hands("story", "view", "@ann_reed/aaaaaaaaaaaa")).answer.error, /not among the newest/);
  assert.match((await it.hands("story", "view", "0a1b2c3d4e5f")).answer.error, /does not say in which feed/);
  assert.match((await it.hands("story", "view", "@nobody/0a1b2c3d4e5f")).answer.error, /not among the newest/);
  assert.match((await it.hands("story", "view", STORY, "--page")).answer.error, /the page was asked for/);
  assert.match(await it.no("story", "view", "herbs"), /names no story/);
});

test("a story on a domain of its own is opened there, one that may move says what to do, and the history is mentioned", async () => {
  assert.equal((await it.hands("story", "clap", "herbs.example/4e5f60718293")).page, "https://herbs.example/p/4e5f60718293");
  assert.equal((await it.hands("story", "save", "https://herbs.example/own-domain-story-4e5f60718293")).page, "https://herbs.example/p/4e5f60718293");
  const view = (await it.hands("story", "view", STORY, "--page")).answer.help.join("\n");
  assert.match(view, /reading history[\s\S]*library forget @ann_reed\/0a1b2c3d4e5f/);
  assert.match(view, /as a second browser_batch/);
  assert.match((await it.hands("story", "respond", "0a1b2c3d4e5f", "--text", "Hi")).answer.help.join("\n"), /as a second browser_batch/);
});

test("the responses are rows with their ids", async () => {
  const { page, calls, answer } = await it.hands("story", "responses", STORY, "--limit", "5");
  assert.equal(page, "https://medium.com/p/0a1b2c3d4e5f");
  assert.match(calls, /responses/);
  assert.match(answer.rows, /<id> \| writer[\s\S]*`>` in front: an answer/);
  assert.ok(calls.includes("'> '.repeat"));
  assert.doesNotMatch(calls, /repl\(y\|ies\)/);
  assert.match((await it.hands("story", "responses", STORY, "--replies")).calls, /repl\(y\|ies\)/);
});

test("claps, saves and reposts press what the page shows", async () => {
  const clap = await it.hands("story", "clap", STORY, "--times", "3");
  assert.equal(clap.answer.claps, 3);
  assert.match(clap.calls, /headerClapButton[\s\S]*Undo claps/);
  assert.match(await it.no("story", "clap", STORY, "--times", "51"), /1 to 50/);
  assert.match((await it.hands("story", "unclap", STORY)).calls, /Undo claps/);
  const save = await it.hands("story", "save", STORY, "--list", "Agents", "--only");
  assert.match(save.answer.target, /into the list 'Agents' only/);
  // Medium puts a new story into the reading list as well: said before, and undone as well.
  const both = await it.hands("story", "save", STORY, "--list", "Agents");
  assert.match(both.answer.target, /'Agents'; a story that was in no list yet goes into 'Reading list' as well/);
  assert.ok(both.answer.help.some((line: string) => line.endsWith(`\`medium-axi story unsave ${STORY}\``)));
  assert.match(save.calls, /Agents[\s\S]*Reading list/);
  assert.doesNotMatch((await it.hands("story", "save", STORY)).calls, /Agents/);
  assert.match((await it.hands("story", "unsave", STORY, "--list", "Agents")).answer.target, /out of the list 'Agents'/);
  assert.match((await it.hands("story", "repost", STORY)).calls, /Repost options/);
  const note = await it.hands("story", "repost", STORY, "--note", "Worth it");
  assert.equal(note.answer.note, "Worth it");
  assert.match(note.calls, /Repost note/);
  assert.match((await it.hands("story", "unrepost", STORY)).calls, /Undo repost/);
});

test("an answer is handed over whole, to a story and to a response", async () => {
  const text = 'It\'s "good"\nand short';
  const answer = await it.hands("story", "respond", STORY, "--text", text);
  assert.equal(answer.answer.text, text);
  assert.ok(answer.calls.includes("and short"));
  const deeper = await it.hands("story", "respond", STORY, "--to", "half of it", "--text", "Which half?");
  assert.match(deeper.answer.target, /the response 'half of it'/);
  assert.match(deeper.calls, /Reply[\s\S]*Replying to/);
  assert.match(await it.no("story", "respond", STORY), /--text/);
  const gone = await it.hands("story", "delete-response", STORY, "--text", "Which half?");
  assert.match(gone.calls, /Which half\?[\s\S]*Delete response[\s\S]*Delete Response/);
});

test("the menu of a story", async () => {
  assert.match((await it.hands("story", "less", STORY)).calls, /Show less like this/);
  assert.match((await it.hands("story", "mute-topics", STORY)).calls, /Mute topics/);
  const mute = await it.hands("story", "mute-pub", STORY);
  assert.match(mute.calls, /'Mute publication'/);
  assert.match(mute.answer.help.join("\n"), /story unmute-pub @ann_reed\/0a1b2c3d4e5f/);
  assert.match((await it.hands("story", "unmute-pub", STORY)).calls, /'Unmute publication'/);
});
