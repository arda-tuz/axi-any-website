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
  // The planted shape change of docs/scope.md. `fake.drift` changes an answer just before it is
  // sent, whoever built it (the fixture's body or a handler), for the next request only.
  world.fake.drift("me", ({ user_id, ...rest }: Record<string, unknown>) => ({ ...rest, person_id: user_id }), 1);
  const changed = await world.run(["auth", "status"]);
  assert.equal(changed.code, 1, changed.stdout);
  assert.ok(changed.stdout.includes(`code: ${site.changedCode}`), changed.stdout);
  assert.match(changed.stdout, /user_id/);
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

test("a page in the trash shows what it holds, which the official API leaves out", async () => {
  const shelf = world.stateOf<{ add: (n: number, one: object) => { id: string } }>("page");
  const gone = shelf.add(90, { title: "Gone", md: "Old words", alive: false, deleted: Date.UTC(2026, 4, 20) });
  world.fake.handle("block-subtree", ({ body }) => {
    if ((body as { block: { id: string } }).block.id !== gone.id) return undefined;
    const child = { id: "0a0a0000-0000-4000-8000-0000000000aa", type: "to_do", alive: true, parent_id: gone.id, parent_table: "block", version: 1, properties: { title: [["Buy mint"]], checked: [["Yes"]] } };
    const page = { id: gone.id, type: "page", alive: false, version: 1, properties: { title: [["Gone"]] }, content: [child.id] };
    return { body: { subtreeRecordMap: { __version__: 3, block: Object.fromEntries([page, child].map((one) => [one.id, { value: { value: one, role: "editor" } }])) } }, unchecked: true };
  });
  const read = (await world.run(["page", gone.id, "--json"])).json() as Record<string, string>;
  assert.equal(read.state, "in the trash");
  assert.equal(read.content, "- [x] Buy mint");
});
