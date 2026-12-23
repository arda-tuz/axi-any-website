import assert from "node:assert/strict";
import { rmSync } from "node:fs";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { site } from "../../src/site.ts";
import { gone, openWorld, type TestWorld } from "./harness.ts";
import { worldOf } from "./substack.ts";

/**
 * Tests of the site as a whole: the session, the home view, the surface reader. Each feature
 * group has its own test file next to its code (`src/features/<group>/<group>.test.ts`).
 */
let world: TestWorld;

before(async () => {
  world = await openWorld();
  await world.signIn();
});

after(async () => {
  // Every request the CLI sent was one the page was seen sending, and the fake stayed inside the fixtures' shapes.
  assert.deepEqual(world.fake.unmatched.map((r) => `${r.method} ${r.path}`), []);
  assert.deepEqual(world.fake.problems, []);
  await world.close();
});

test("no post or note of the invented Substack has the same number in two fields, so a test can tell them apart", () => {
  const { posts, notes } = worldOf(world.fake);
  for (const thing of [...Object.values(posts), ...Object.values(notes)]) {
    const counts = ["reaction_count", "comment_count", "children_count", "descendants_count", "restacks", "wordcount"].filter((key) => key in thing).map((key) => thing[key]);
    assert.ok(counts.length >= 4 && !counts.includes(0) && new Set(counts).size === counts.length, `${thing.id}: ${counts.join(", ")}`);
  }
});

test("home shows who is signed in, how much is new, and the next commands", async () => {
  const result = await world.run([]);
  assert.equal(result.code, 0, result.stdout);
  assert.match(result.stdout, /user: @?"?@sample_reader/);
  const home = (await world.run(["--json"])).json();
  assert.equal(home.user, "@sample_reader");
  assert.ok("activity" in home.new, JSON.stringify(home));
});

test("no command signs in or out, and every command that changes something can show it first", async () => {
  assert.notEqual((await world.run(["auth", "logout"])).code, 0);
  assert.notEqual((await world.run(["auth", "login"])).code, 0);
  for (const words of [["note", "like"], ["post", "comment"], ["pub", "subscribe"], ["people", "follow"], ["drafts", "save"], ["messages", "delete"]]) {
    const help = (await world.run([...words, "--help"])).stdout;
    assert.match(help, /--dry-run/, help);
  }
});

test("the site's client code still names every endpoint the tool uses", async () => {
  const surface = (await world.run(["discover", "--json"])).json();
  assert.equal(surface.breaking, "none", JSON.stringify(surface));
  assert.ok(surface.markers.every((one: { holds: string }) => one.holds === "yes"), JSON.stringify(surface.markers));
  gone.add("/api/v1/inbox/top");
  const changed = (await world.run(["discover", "--json"])).json();
  gone.clear();
  assert.match(JSON.stringify(changed.breaking), /inbox\/top is gone/);
});

test("a renamed field in an answer of the site stops the command with the CHANGED code", async () => {
  // The planted shape change of docs/scope.md. `fake.drift` changes an answer just before it is
  // sent, whoever built it (the fixture's body or a handler), for the next request only.
  world.fake.drift("post-one", ({ post, ...rest }: Record<string, any>) => ({ ...rest, post: { ...post, title: undefined, headline: post.title } }), 1);
  const changed = await world.run(["post", "view", "p-901"]);
  assert.equal(changed.code, 1, changed.stdout);
  assert.ok(changed.stdout.includes(`code: ${site.changedCode}`), changed.stdout);
  assert.match(changed.stdout, /title/);
  // The site is itself again, and the report of the change is on record until someone clears it.
  assert.equal((await world.run(["post", "view", "p-901"])).code, 0);
  assert.match((await world.run(["doctor", "--clear"])).stdout, /drift_reports: 1 deleted/);
});

test("how Substack says no: a pause it asks for is waited out, and each refusal names its reason", async () => {
  // One 429 costs a second and nothing else: a write too, because Substack turned it away unread.
  world.fake.override("note-like", { status: 429, body: "Too Many Requests" }, 1);
  const liked = await world.run(["note", "like", "c-701"]);
  assert.equal(liked.code, 0, liked.stdout);
  assert.equal((await world.run(["note", "unlike", "c-701"])).code, 0);
  world.fake.override("post-one", { status: 429, body: "Too Many Requests" }, 5);
  assert.match((await world.run(["post", "view", "p-901"])).stdout, /code: RATE_LIMITED/);
  world.fake.override("post-one", { status: 402, body: { error: "" } }, 1);
  assert.match((await world.run(["post", "view", "p-901"])).stdout, /only paid subscribers/);
  world.fake.override("post-one", { status: 403, headers: { "content-type": "text/html" }, body: '<html><title>Just a moment...</title><script src="/cdn-cgi/challenge-platform/x"></script></html>' }, 1);
  assert.match((await world.run(["post", "view", "p-901"])).stdout, /check against automation[\s\S]*code: BLOCKED/);
  world.fake.override("post-one", { status: 401, body: { errors: [{ msg: "Please sign in" }] } }, 1);
  assert.match((await world.run(["post", "view", "p-901"])).stdout, /code: AUTH_REQUIRED/);
});

test("a signed-out session is reported with the way back in", async () => {
  rmSync(join(world.state, "session.json"));
  const home = await world.run([]);
  assert.equal(home.code, 0);
  assert.match(home.stdout, /session: not signed in/);
  assert.match(home.stdout, /auth import/);
  await world.signIn();
});
