import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { site } from "../../src/site.ts";
import { openTool, type Tool } from "./harness.ts";

/** Medium as a whole: no session, the home view, the check of the feeds' form. */
let it: Tool;
before(async () => void (it = await openTool()));
after(() => it.close());

test("home says where to begin, without a request and without a session", async () => {
  const home = await it.ok();
  assert.ok(home.start.length >= 6);
  assert.equal(it.world.fake.sent("feed").length, 0);
  assert.doesNotMatch((await it.world.run(["--help"])).stdout, /auth/);
});

test("the feeds still have the form the tool reads", async () => {
  assert.equal((await it.ok("discover")).breaking, "none");
});

test("a feed that lost its form or its address stops the check, and names which", async () => {
  it.world.fake.override("feed-topic", { body: "<html>moved</html>" }, 1);
  const surface = await it.world.run(["discover", "--json"]);
  assert.match(surface.stdout, /\/feed\/tag\/\{\}/);
  assert.notEqual(surface.json().breaking, "none");
});

test("Medium's check for browsers in front of a feed is named as what it is", async () => {
  it.world.fake.override("feed-topic", { status: 403, body: "Just a moment..." }, 1);
  const refused = await it.no("topic", "posts", "herbs");
  assert.match(refused, /check for browsers/);
  assert.doesNotMatch(refused, new RegExp(site.changedCode));
  it.world.fake.override("feed-topic", { status: 403, headers: { "content-type": "text/html" }, body: "<html><title>Just a moment...</title></html>" }, 1);
  assert.match(await it.no("topic", "posts", "herbs"), /code: BLOCKED/);
});
