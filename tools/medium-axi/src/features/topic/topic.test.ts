import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { openTool, type Tool } from "../../../test/e2e/harness.ts";

let it: Tool;
before(async () => void (it = await openTool()));
after(() => it.close());

test("the newest stories on a topic, however it is spelled", async () => {
  const herbs = await it.ok("topic", "posts", "herbs");
  assert.deepEqual(herbs.stories.map((one: any) => [one.id, one.author]), [["@ed_lane/5f6071829304", "Ed Lane"]]);
  for (const spelled of ["Indoor Herbs", "#indoor_herbs", "https://medium.com/tag/indoor-herbs/recommended"]) {
    assert.equal((await it.ok("topic", "posts", spelled)).page, "https://medium.com/tag/indoor-herbs");
    assert.equal(it.world.fake.sent("feed-topic").at(-1)?.path, "/feed/tag/indoor-herbs");
  }
  assert.match(await it.no("topic", "posts", " "), /names no topic/);
  assert.match(herbs.showing, /there may be more below/);
});

test("the archive, the page of a topic and all topics", async () => {
  assert.equal((await it.hands("topic", "stories", "herbs")).page, "https://medium.com/tag/herbs/recommended");
  assert.equal((await it.hands("topic", "stories", "herbs", "--year", "latest")).page, "https://medium.com/tag/herbs/archive");
  assert.equal((await it.hands("topic", "stories", "herbs", "--year", "2025/06")).page, "https://medium.com/tag/herbs/archive/2025/06");
  for (const year of ["2035", "2025/13", "2011", "soon"]) assert.match(await it.no("topic", "stories", "herbs", "--year", year), /has no archive/, year);
  assert.equal((await it.hands("topic", "view", "herbs")).page, "https://medium.com/tag/herbs");
  assert.equal((await it.hands("topic", "explore")).page, "https://medium.com/explore-topics");
});

test("follow and mute press the button of this topic only", async () => {
  // The buttons of the neighbours are called 'Follow <name>', so the name has to be whole.
  for (const [command, name] of [["follow", "Follow"], ["unfollow", "Following"], ["mute", "Mute"], ["unmute", "Unmute"]] as const) {
    const { calls, answer } = await it.hands("topic", command, "herbs");
    assert.ok(calls.includes(`^${name}$`), `${command}: ${calls}`);
    assert.match(calls, /C\([^)]*,'main'/);
    assert.equal(answer.target, "the topic herbs");
  }
});
