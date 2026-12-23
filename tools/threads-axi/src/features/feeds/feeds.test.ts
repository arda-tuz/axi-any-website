import assert from "node:assert/strict";
import { test } from "node:test";
import { bench, changed, ids } from "../../../test/e2e/bench.ts";
import { ANN, BO, FILM, NEWS, POEM, worldOf } from "../../../test/e2e/threads.ts";

const it = bench("feeds");
const [ROBOTS, HARBOR, GARDENS] = ["17940000000000001", "17940000000000002", "17940000000000003"];
const feeds = (): Record<string, any> => worldOf(it.world.fake).feeds;

test("the own feeds, what is in one, and its posts", async () => {
  assert.deepEqual((await it.rows("mine")).map((row: any) => [row.id, row.name]), [[ROBOTS, "robots"], [HARBOR, "Harbor"]]);
  const one = await it.ok("view", "robots");
  assert.deepEqual([one.feed.about, one.feed.by, one.feed.public, one.feed.topics, one.feed.you], ["Machines", "you", "no", "robotics, drones", "it is yours"]);
  assert.deepEqual(one.people, [{ id: "@herb_ann", name: "Ann Herb" }, { id: "@harbor.news", name: "Harbor News" }]);
  assert.deepEqual(ids(await it.rows("robots", "--all")), [POEM, FILM]);
  assert.match(JSON.stringify((await it.no("NOT_FOUND", "read", "zebras")).help), /robots \(17940000000000001\), Harbor/);
  await it.no("NOT_FOUND", "view", "17949999999999999");
});

test("a feed is made, changed and deleted", async () => {
  await it.no("VALIDATION_ERROR", "create", "empty");
  const made = await it.ok("create", "sea", "things", "--person", "@bo_sails", "--person", "@harbor.news", "--topic", "ships", "--topic", "tides", "--public");
  const { id, name } = changed(made);
  assert.equal(name, "sea things");
  assert.ok(made.help.includes(`Undo: \`threads-axi feeds delete ${id}\``), JSON.stringify(made.help));
  assert.deepEqual(feeds()[id], { name: "sea things", about: "", open: true, topics: ["ships", "tides"], people: [BO, NEWS], by: "90010000001" });
  // Threads replaces the whole feed. Its topics and people are sent again, and a topic by the word that names just this one:
  // shown as "Ship News", it is `shipnews`, and the shown words name another topic.
  feeds()[id].topics = ["shipnews", "tides"];
  assert.deepEqual(changed(await it.ok("edit", id, "--name", "Sea", "--private")), { name: "Sea", public: "no" });
  assert.deepEqual([feeds()[id].name, feeds()[id].open, feeds()[id].people, feeds()[id].topics], ["Sea", false, [BO, NEWS], ["shipnews", "tides"]]);
  assert.equal(changed(await it.ok("edit", id, "--topic", "ships")).topics, "ships");
  assert.deepEqual(feeds()[id].topics, ["ships"]);
  await it.ok("delete", "Sea");
  assert.equal(feeds()[id], undefined);
});

test("people and topics go in and out", async () => {
  assert.deepEqual(changed(await it.ok("add", "robots", "--person", "@bo_sails")), { "@bo_sails": "in" });
  assert.deepEqual(feeds()[ROBOTS].people, [ANN, NEWS, BO]);
  assert.match((await it.ok("add", "robots", "--person", "@bo_sails")).result, /no-op/);
  await it.ok("take-out", "robots", "--person", "@bo_sails");
  await it.ok("add", "robots", "--topic", "herbs");
  assert.deepEqual(feeds()[ROBOTS].topics, ["robotics", "drones", "herbs"]);
  await it.ok("take-out", "robots", "--topic", "robotics");
  // With one topic left that is a community, Threads shows the feed under the community's name. The change says so.
  assert.deepEqual(changed(await it.ok("take-out", "robots", "--topic", "Drones")), { name: "Herb Threads", 'the topic "Drones"': "out" });
  assert.equal((await it.rows("mine"))[0].name, "Herb Threads");
  assert.match((await it.ok("take-out", ROBOTS, "--topic", "drones")).result, /not in it \(no-op\)/);
  // Made with that one topic only, it has the other name from the start, and the output says why.
  const herbs = changed(await it.ok("create", "my", "herbs", "--topic", "herbs"));
  assert.equal(herbs.name, "Herb Threads");
  assert.match(herbs.why_this_name, /"my herbs" again/);
  await it.no("VALIDATION_ERROR", "add", ROBOTS, "--person", "@bo_sails", "--topic", "herbs");
});

test("a feed of somebody is followed and left", async () => {
  assert.deepEqual(changed(await it.ok("follow", `https://www.threads.com/custom_feed/${GARDENS}/`)), { following: "yes" });
  assert.equal(feeds()[GARDENS].followed, true);
  assert.match((await it.ok("follow", GARDENS)).result, /no-op/);
  await it.ok("unfollow", GARDENS);
  assert.equal(feeds()[GARDENS].followed, false);
  assert.match((await it.no("VALIDATION_ERROR", "follow", ROBOTS)).error, /is yours/);
});
