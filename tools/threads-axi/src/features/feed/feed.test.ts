import assert from "node:assert/strict";
import { test } from "node:test";
import { bench, changed, ids } from "../../../test/e2e/bench.ts";
import { FILM, POEM, POEM2, POLL, SHIP } from "../../../test/e2e/threads.ts";

const it = bench("feed");

test("Home: both timelines by pages, a repost under its author, and the people between the posts", async () => {
  const first = await it.ok("list");
  assert.deepEqual(ids(first.posts), [POEM, POEM2, FILM]);
  assert.deepEqual(first.people_suggested_between_the_posts, ["@harbor.news (Harbor News)", "@cem_quiet (Cem Quiet)"]);
  const [poem, , film] = first.posts;
  assert.equal(poem.by, "@herb_ann");
  assert.match(poem.note, /part 1 of 2/);
  assert.equal(film.by, "@herb_ann");
  assert.match(film.note, /reposted by @bo_sails/);
  // A conversation is not cut in the middle: the part behind the cursor begins with the next one.
  const next = /--after (\S+?)[`"]/.exec(JSON.stringify(first))?.[1] as string;
  assert.deepEqual(ids(await it.rows("list", "--after", next)), [POLL, SHIP]);
  assert.deepEqual(ids(await it.rows("--limit", "1")), [POEM]);
  assert.deepEqual(ids(await it.rows("list", "following")), [SHIP]);
  assert.match(JSON.stringify((await it.no("VALIDATION_ERROR", "list", "latest")).help), /for-you, following/);
});

test("the tabs of Home hold the own feeds, each with the command that opens it", async () => {
  const tabs = await it.rows("tabs");
  assert.deepEqual(tabs.map((one: any) => [one.name, one.kind]), [["For you", "timeline"], ["Following", "timeline"], ["Ghost posts", "ghost posts"], ["robots", "feed"], ["Harbor", "feed"]]);
  assert.equal(tabs[3].open, "threads-axi feeds read 17940000000000001");
});

test("the tabs of Home are put into another order, and back", async () => {
  const made = await it.ok("arrange", "robots", "following");
  assert.deepEqual(changed(made), { "Home opens with": "robots", order: "robots, Following, For you, Ghost posts, Harbor" });
  assert.equal(made.help[0], "Undo: `threads-axi feed arrange for-you following ghost-posts 17940000000000001 17940000000000002`");
  assert.match((await it.ok("arrange", "17940000000000001")).result, /no-op/);
  await it.ok("arrange", ...made.help[0].slice(0, -1).split(" ").slice(4));
  assert.deepEqual((await it.rows("tabs")).map((one: any) => one.name), ["For you", "Following", "Ghost posts", "robots", "Harbor"]);
  assert.match(JSON.stringify((await it.no("VALIDATION_ERROR", "arrange", "zebras")).help), /for-you \(For you\)/);
  await it.no("VALIDATION_ERROR", "arrange", "following", "Following");
});

test("not interested hides a post and says why; show-again takes it back", async () => {
  const gone = await it.ok("not-interested", POLL, "--reason", "topic,repetitive");
  assert.match(gone.target, /DPoll000003 by @herb_ann: "Tea or coffee\?"/);
  assert.deepEqual(it.sent("feed-reason").input.reasons, ["DONT_LIKE_THIS_TOPIC", "REPETITIVE"]);
  assert.ok(!ids(await it.rows("list", "--all")).includes(POLL));
  await it.ok("show-again", POLL);
  assert.ok(ids(await it.rows("list", "--all")).includes(POLL));
  await it.no("VALIDATION_ERROR", "not-interested", POLL, "--reason", "boring");
});
