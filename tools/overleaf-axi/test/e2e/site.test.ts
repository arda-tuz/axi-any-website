import assert from "node:assert/strict";
import { rmSync } from "node:fs";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { site } from "../../src/site.ts";
import { gone, openWorld, type TestWorld } from "./harness.ts";
import { type Json, overleafOf, refuse } from "./overleaf.ts";

/**
 * Tests of the site as a whole: the session, the home view, the surface reader, how Overleaf says no. Each feature group
 * has its own test file next to its code (`src/features/<group>/<group>.test.ts`).
 */
let world: TestWorld;
const say = async (...args: string[]): Promise<string> => (await world.run(args)).stdout;

before(async () => {
  world = await openWorld();
  await world.signIn();
});
after(async () => {
  await world.close();
  assert.deepEqual(world.fake.unmatched.map((r) => `${r.method} ${r.path}`), []);
  assert.deepEqual(world.fake.problems, []);
});

test("home shows who is signed in, the projects changed last, and the next commands", async () => {
  const home = (await world.run(["--json"])).json() as Json;
  assert.equal(home.user, "sam@example.org");
  assert.deepEqual(home.last_changed.map((one: Json) => one.name), ["Sample thesis", "Twin", "Twin", "Lecture notes", "Group report"]);
  assert.match(JSON.stringify(home), /overleaf-axi projects view/);
});

test("no command signs in or out, and every command that changes something can show it first", async () => {
  for (const words of [["auth", "logout"], ["auth", "login"]]) assert.notEqual((await world.run(words)).code, 0);
  for (const words of [["files", "edit"], ["files", "delete"], ["projects", "delete"], ["review", "add"], ["share", "invite"], ["refs", "add"], ["library", "delete"], ["history", "restore-project"], ["sync", "push"]]) assert.match(await say(...words, "--help"), /--dry-run/, words.join(" "));
});

test("the site's client code still names every address the tool uses", async () => {
  const surface = (await world.run(["discover", "--json"])).json() as Json;
  assert.equal(surface.breaking, "none", JSON.stringify(surface));
  assert.ok(surface.markers.every((one: Json) => one.holds === "yes"), JSON.stringify(surface.markers));
  gone.add("/project/{}/compile");
  const changed = (await world.run(["discover", "--json"])).json() as Json;
  gone.clear();
  assert.match(JSON.stringify(changed.breaking), /compile is gone/);
});

test("a renamed field in an answer of the site stops the command with the CHANGED code", async () => {
  // The planted shape change of docs/scope.md: the answer is changed just before it is sent, for the next request only.
  world.fake.drift("projects", ({ projects, ...rest }: Json) => ({ ...rest, items: projects }), 1);
  const changed = await world.run(["projects", "list"]);
  assert.equal(changed.code, 1, changed.stdout);
  assert.ok(changed.stdout.includes(`code: ${site.changedCode}`), changed.stdout);
  assert.match(changed.stdout, /projects/);
  // The site is itself again, and the report of the change is on record until someone clears it.
  assert.equal((await world.run(["projects", "list"])).code, 0);
  assert.match(await say("doctor", "--clear"), /drift_reports: 1 deleted/);
});

test("the token of the page that a change needs is fetched anew when Overleaf has another one", async () => {
  const overleaf = overleafOf(world.fake);
  assert.equal((await world.run(["tags", "create", "One"])).code, 0);
  overleaf.token = "csrf-after-midnight";
  assert.equal((await world.run(["tags", "create", "Two"])).code, 0);
  assert.deepEqual(overleaf.tags.map((one) => one.name), ["Thesis", "One", "Two"]);
});

test("how Overleaf says no: a pause it asks for is waited out, and each refusal names its reason", async () => {
  world.fake.override("projects", { status: 429, body: "Too Many Requests" }, 1);
  assert.equal((await world.run(["projects", "list"])).code, 0);
  world.fake.override("projects", { status: 429, body: "Too Many Requests" }, 5);
  assert.match(await say("projects", "list"), /code: RATE_LIMITED/);
  world.fake.override("tag-new", refuse(403, { message: "restricted" }), 1);
  assert.match(await say("tags", "create", "Three"), /this account may not do that[\s\S]*code: FORBIDDEN/);
  world.fake.override("projects", refuse(401, { message: "not logged in" }), 1);
  assert.match(await say("projects", "list"), /code: AUTH_REQUIRED/);
});

test("a signed-out session is reported with the way back in", async () => {
  rmSync(join(world.state, "session.json"));
  const home = await world.run([]);
  assert.equal(home.code, 0);
  assert.match(home.stdout, /session: not signed in/);
  assert.match(home.stdout, /auth import/);
  await world.signIn();
});
