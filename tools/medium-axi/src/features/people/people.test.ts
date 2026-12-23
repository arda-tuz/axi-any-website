import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { openTool, type Tool } from "../../../test/e2e/harness.ts";

let it: Tool;
before(async () => void (it = await openTool()));
after(() => it.close());

test("the newest stories of a writer, by day and by number", async () => {
  const all = await it.ok("people", "posts", "@ann_reed");
  assert.equal(all.page, "https://medium.com/@ann_reed");
  assert.match(all.tabs, /people reposts @ann_reed/);
  assert.deepEqual(all.stories.map((one: any) => [one.id, one.title, one.published, one.topics]), [
    ["@ann_reed/0a1b2c3d4e5f", "Herbs on a sill", "2026-12-21 08:30", "gardening, herbs"],
    ["@ann_reed/1b2c3d4e5f60", "A long year of thyme", "2026-12-01 09:00", "gardening"],
  ]);
  assert.equal(all.stories[1].text, "1200 words");
  const one = await it.ok("people", "posts", "https://medium.com/@ann_reed", "--limit", "1");
  // A feed is the newest part of a longer list: never "all".
  assert.equal(one.count, "1 story shown (the site gives no total)");
  assert.match(one.help[0], /1 more of this feed/);
  assert.match(all.showing, /there may be more below/);
  for (const day of ["foo", "2026-13-45", "2026-02-30"]) assert.match(await it.no("people", "posts", "@ann_reed", "--since", day), /is no day/);
  for (const limit of ["0", "26"]) assert.match(await it.no("people", "posts", "@ann_reed", "--limit", limit), /1 to 25/);
  assert.equal((await it.ok("people", "posts", "@ann_reed", "--since", "2026-12-15")).stories.length, 1);
  assert.match((await it.ok("people", "posts", "@ann_reed", "--since", "2026-12-22")).stories, /^0 stories.*since 2026-12-22/);
});

test("a writer who is not there is an error with the way to search", async () => {
  assert.match(await it.no("people", "posts", "@nobody"), /NOT_FOUND/);
  assert.match(await it.no("people", "posts", "ann reed"), /names no writer[\s\S]*--in people/);
});

test("a profile and its tabs open the right page", async () => {
  const pages: Array<[string, string]> = [["stories", ""], ["view", "/about"], ["reposts", "/reposts"], ["activity", "/activity"], ["lists", "/lists"], ["following", "/following"]];
  for (const [command, path] of pages) assert.equal((await it.hands("people", command, "@ann_reed")).page, `https://medium.com/@ann_reed${path}`);
  // An address on a name of its own is the same writer.
  assert.equal((await it.hands("people", "view", "https://annreed.medium.com")).page, "https://medium.com/@annreed/about");
});

test("a profile that may move to a domain of its own says what to do when the batch stops there", async () => {
  const { answer } = await it.hands("people", "stories", "@ann_reed");
  assert.match(answer.help.join("\n"), /send the other calls again, unchanged, as a second browser_batch/);
  assert.match((await it.hands("people", "follow", "@ann_reed")).answer.help.join("\n"), /as a second browser_batch/);
});

test("the profile is read once the button with the owner's own relation is there", async () => {
  const { calls } = await it.hands("people", "view", "@ann_reed");
  assert.match(calls, /Follow\|Following[\s\S]*:has\(main\):has\(aside\)/);
});

test("the followers leave out whose page it is", async () => {
  const { page, calls } = await it.hands("people", "followers", "@ann.reed");
  assert.equal(page, "https://medium.com/@ann.reed/followers");
  assert.match(calls, /\(\?!ann\\\.reed\$\)/);
});

test("follow, mute and block, and the way back", async () => {
  // The menu of the site has a link 'Following': only the button in the page of the writer counts, in a wide window and in a narrow one.
  for (const command of ["follow", "unfollow", "view"]) assert.match((await it.hands("people", command, "@ann_reed")).calls, /'main,aside'/, command);
  assert.match((await it.hands("people", "follow", "@ann_reed")).calls, /\^Follow\$/);
  assert.match((await it.hands("people", "unfollow", "@ann_reed")).calls, /'Following'[\s\S]*'Unfollow'/);
  for (const [on, off, name] of [["mute", "unmute", "Mute author"], ["block", "unblock", "Block this author"]] as const) {
    const act = await it.hands("people", on, "@ann_reed");
    assert.ok(act.calls.includes(name));
    assert.ok(act.answer.help.some((line: string) => line.includes(`people ${off} @ann_reed`)));
    assert.match((await it.hands("people", off, "@ann_reed")).calls, new RegExp(`Un${name.toLowerCase()}`, "i"));
  }
});
