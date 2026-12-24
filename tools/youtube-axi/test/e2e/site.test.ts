import assert from "node:assert/strict";
import { rmSync } from "node:fs";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { site } from "../../src/site.ts";
import { openWorld, PUBLIC, SIGNED_OUT, type TestWorld } from "./harness.ts";
import { MINT, refuses, worldOf } from "./youtube.ts";

/**
 * Tests of the site as a whole: the session, the home view, the surface reader, how YouTube says no. Each feature group has
 * its own test file next to its code (`src/features/<group>/<group>.test.ts`).
 */
let world: TestWorld;
before(async () => {
  world = await openWorld();
  await world.signIn();
});
after(async () => {
  await world.close();
  // Every request the CLI sent was one the page was seen sending, and the fake stayed inside the fixtures' shapes.
  assert.deepEqual(world.fake.unmatched.map((r) => `${r.method} ${r.path}`), []);
  assert.deepEqual(world.fake.problems, []);
});

test("home shows who is signed in and the number on the bell, and does not open the bell", async () => {
  const home = (await world.run(["--json"])).json() as Record<string, unknown>;
  assert.deepEqual([home.user, home.unseen_notifications], ["Sample Viewer (@sample_viewer)", 3], JSON.stringify(home));
  assert.equal(world.fake.sent("notifications").length, 0);
});

test("no command signs in or out, and every command that changes something can show it first", async () => {
  assert.notEqual((await world.run(["auth", "logout"])).code, 0);
  assert.notEqual((await world.run(["auth", "login"])).code, 0);
  for (const words of [["feed", "not-interested"], ["history", "clear"], ["playlist", "create"], ["playlist", "delete"], ["channel", "subscribe"], ["video", "like"], ["comments", "add"], ["comments", "delete"]]) {
    const help = (await world.run([...words, "--help"])).stdout;
    assert.match(help, /--dry-run/, help);
  }
});

test("the page still is what the tool relies on, and a page without it is told", async () => {
  const surface = (await world.run(["discover", "--json"])).json() as Record<string, any>;
  assert.equal(surface.breaking, "none", JSON.stringify(surface));
  assert.ok(surface.markers.length && surface.markers.every((one: { holds: string }) => one.holds === "yes"), JSON.stringify(surface.markers));
  world.fake.override("page-home", { body: "<!DOCTYPE html><html><body>LOGGED_IN</body></html>" }, 5);
  assert.notEqual(((await world.run(["discover", "--json"])).json() as Record<string, any>).breaking, "none");
  world.fake.clear();
});

test("a renamed field in an answer of the site stops the command with the CHANGED code", async () => {
  // The planted shape change of docs/scope.md. `fake.drift` changes an answer just before it is
  // sent, whoever built it (the fixture's body or a handler), for the next request only.
  world.fake.drift("player", ({ playabilityStatus, ...rest }: Record<string, any>) => ({ ...rest, playability: playabilityStatus }), 1);
  const changed = await world.run(["video", "view", MINT]);
  assert.equal(changed.code, 1, changed.stdout);
  assert.ok(changed.stdout.includes(`code: ${site.changedCode}`), changed.stdout);
  assert.match(changed.stdout, /playabilityStatus/);
  // The site is itself again, and the report of the change is on record until someone clears it.
  assert.equal((await world.run(["video", "view", MINT])).code, 0);
  assert.match((await world.run(["doctor", "--clear"])).stdout, /drift_reports: 1 deleted/);
});

test("a list in a form that the tool does not know is a changed site, not an empty list", async () => {
  world.fake.override("browse", { ...SIGNED_OUT, body: { ...(SIGNED_OUT.body as object), responseContext: { serviceTrackingParams: [{ service: "GFEEDBACK", params: [{ key: "logged_in", value: "1" }] }] }, contents: { holoCardRenderer: { title: "new" } } } }, 1);
  const changed = await world.run(["feed", "home"]);
  assert.match(changed.stdout, new RegExp(`holoCardRenderer[\\s\\S]*code: ${site.changedCode}`), changed.stdout);
  await world.run(["doctor", "--clear"]);
});

test("how YouTube says no: each refusal keeps its words, and a change is not sent twice", async () => {
  world.fake.override("browse", refuses(404, "NOT_FOUND", "Requested entity was not found."), 1);
  assert.match((await world.run(["history", "list"])).stdout, /Requested entity was not found[\s\S]*code: NOT_FOUND/);
  world.fake.override("like", refuses(403, "PERMISSION_DENIED", "The caller does not have permission"), 1);
  assert.match((await world.run(["video", "like", MINT])).stdout, /does not have permission[\s\S]*code: FORBIDDEN/);
  world.fake.override("like", refuses(400, "FAILED_PRECONDITION", "Precondition check failed."), 1);
  const before = world.fake.sent("like").length;
  assert.match((await world.run(["video", "like", MINT])).stdout, /Precondition check failed[\s\S]*code: YOUTUBE_ERROR/);
  assert.equal(world.fake.sent("like").length, before + 1);
  assert.equal(worldOf(world.fake).likes[MINT], undefined);
  await world.run(["doctor", "--clear"]);
});

test("a signed-out session is reported with the way back in, although YouTube answers with status 200", async () => {
  world.fake.requireSession(() => false, { except: PUBLIC, response: SIGNED_OUT });
  for (const words of [["feed", "home"], ["video", "like", MINT]]) assert.match((await world.run(words)).stdout, /code: AUTH_REQUIRED/, words.join(" "));
  rmSync(join(world.state, "session.json"));
  const home = await world.run([]);
  assert.equal(home.code, 0);
  assert.match(home.stdout, /session: not signed in/);
  assert.match(home.stdout, /auth import/);
});
