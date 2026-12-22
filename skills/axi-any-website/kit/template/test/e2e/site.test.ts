import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { site } from "../../src/site.ts";
import { openWorld, type TestWorld } from "./harness.ts";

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

test("home shows who is signed in", async () => {
  const result = await world.run([]);
  assert.equal(result.code, 0, result.stdout);
  assert.match(result.stdout, /user: Sample Reader/);
  assert.equal((await world.run(["--json"])).json().user, "Sample Reader");
});

test("the site's client code still names every endpoint the tool uses", async () => {
  const surface = (await world.run(["discover", "--json"])).json();
  assert.equal(surface.breaking, "none");
});

test("a renamed field in an answer of the site stops the command with the CHANGED code", async () => {
  // The planted shape change of docs/gates.md. `fake.drift` changes an answer just before it is
  // sent, whoever built it (the fixture's body or a handler), for the next request only.
  world.fake.drift("me", ({ name, ...rest }: Record<string, unknown>) => ({ ...rest, full_name: name }), 1);
  const changed = await world.run(["auth", "status"]);
  assert.equal(changed.code, 1, changed.stdout);
  assert.ok(changed.stdout.includes(`code: ${site.changedCode}`), changed.stdout);
  assert.match(changed.stdout, /name/);
  // The site is itself again, and the report of the change is on record until someone clears it.
  assert.equal((await world.run(["auth", "status"])).code, 0);
  assert.match((await world.run(["doctor", "--clear"])).stdout, /drift_reports: 1 deleted/);
});

test("a signed-out session is reported with the way back in", async () => {
  await world.run(["auth", "logout"]);
  const home = await world.run([]);
  assert.equal(home.code, 0);
  assert.match(home.stdout, /session: not signed in/);
  assert.match(home.stdout, /auth import/);
  await world.signIn();
});
