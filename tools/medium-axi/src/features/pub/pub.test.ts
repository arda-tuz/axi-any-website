import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { openTool, type Tool } from "../../../test/e2e/harness.ts";

let it: Tool;
before(async () => void (it = await openTool()));
after(() => it.close());

test("the newest stories of a publication, by name, by its own domain and by topic", async () => {
  const notes = await it.ok("pub", "posts", "kitchen-notes");
  assert.deepEqual(notes.stories.map((one: any) => [one.id, one.title, one.author, one.text]), [
    ["kitchen-notes/2c3d4e5f6071", "Pots & pans", "Bo Sails", "2 words"],
    ["kitchen-notes/3d4e5f607182", "Member soup", "Cy Dale", "start only"],
  ]);
  const own = await it.ok("pub", "posts", "https://herbs.example/some/page");
  assert.equal(own.page, "https://herbs.example");
  assert.deepEqual(own.stories.map((one: any) => one.id), ["herbs.example/4e5f60718293"]);
  const soup = await it.ok("pub", "posts", "kitchen-notes", "--tag", "Soup");
  assert.equal(soup.page, "https://medium.com/kitchen-notes/all?topic=soup");
  assert.equal(it.world.fake.sent("feed-tagged").at(-1)?.path, "/feed/kitchen-notes/tagged/soup");
  // A domain of its own has no feed for a topic: its stories are looked through.
  assert.equal((await it.ok("pub", "posts", "herbs.example", "--tag", "herbs")).stories.length, 1);
  assert.match((await it.ok("pub", "posts", "herbs.example", "--tag", "soup")).stories, /^0 stories/);
  assert.match(await it.no("pub", "posts", "no-such-notes"), /NOT_FOUND/);
  assert.match(await it.no("pub", "posts", "@ann_reed"), /names no publication/);
});

test("a publication by name or by its own domain, through the browser", async () => {
  assert.equal((await it.hands("pub", "stories", "kitchen-notes", "--tag", "soup")).page, "https://medium.com/kitchen-notes/all?topic=soup");
  assert.equal((await it.hands("pub", "view", "herbs.example")).page, "https://herbs.example/about");
  // A name whose pages stand on a domain of its own: the feed says so, and `medium.com/<name>/about` is a 404 there.
  assert.equal((await it.hands("pub", "view", "own-notes")).page, "https://herbs.example/about");
  assert.equal((await it.hands("pub", "follow", "own-notes")).page, "https://herbs.example/about");
  assert.equal((await it.hands("pub", "stories", "own-notes")).page, "https://herbs.example/all");
  assert.match(await it.no("pub", "view", "no-such-notes"), /NOT_FOUND/);
  assert.match((await it.hands("pub", "view", "kitchen-notes")).calls, /404: no such page/);
  // Its own button, not the one of an editor (which opens a menu), and not the link of the site's menu.
  for (const command of ["view", "follow", "unfollow"]) assert.match((await it.hands("pub", command, "kitchen-notes")).calls, /button:not\(\[aria-controls\]\)/, command);
  assert.match((await it.hands("pub", "follow", "kitchen-notes")).calls, /\^Follow\$.*already so/);
  assert.match((await it.hands("pub", "unfollow", "kitchen-notes")).calls, /\^Following\$.*already so/);
});
