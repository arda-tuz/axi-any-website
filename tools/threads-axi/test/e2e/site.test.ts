import assert from "node:assert/strict";
import { rmSync } from "node:fs";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { site } from "../../src/site.ts";
import { gone, openWorld, type TestWorld } from "./harness.ts";
import { POEM, refuses, worldOf } from "./threads.ts";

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
  await world.close();
  // Every request the CLI sent was one the page was seen sending, and the fake stayed inside the fixtures' shapes.
  assert.deepEqual(world.fake.unmatched.map((r) => `${r.method} ${r.path}`), []);
  assert.deepEqual(world.fake.problems, []);
});

test("no post of the invented Threads has the same number in two fields, so a test can tell them apart", () => {
  for (const [code, post] of Object.entries(worldOf(world.fake).posts)) {
    const counts = ["direct_reply_count", "repost_count", "quote_count", "like_count"].map((key) => post[key]).filter(Boolean);
    assert.equal(new Set(counts).size, counts.length, `${code}: ${counts.join(", ")}`);
  }
});

test("home shows who is signed in, how much is new, and the next commands", async () => {
  const home = (await world.run(["--json"])).json() as Record<string, unknown>;
  assert.equal(home.user, "@sample_reader");
  assert.deepEqual([home.new_notifications, home.unread_conversations], [2, 1], JSON.stringify(home));
});

test("no command signs in or out, and every command that changes something can show it first", async () => {
  assert.notEqual((await world.run(["auth", "logout"])).code, 0);
  assert.notEqual((await world.run(["auth", "login"])).code, 0);
  for (const words of [["react", "like"], ["write", "post"], ["people", "follow"], ["saved", "add"], ["drafts", "save"], ["messages", "send"], ["manage", "archive"]]) {
    const help = (await world.run([...words, "--help"])).stdout;
    assert.match(help, /--dry-run/, help);
  }
});

test("the site's client code still names every operation the tool uses", async () => {
  const surface = (await world.run(["discover", "--json"])).json() as Record<string, any>;
  assert.equal(surface.breaking, "none", JSON.stringify(surface));
  assert.ok(surface.markers.every((one: { holds: string }) => one.holds === "yes"), JSON.stringify(surface.markers));
  const { ids } = (await import("../../src/operation-table.ts")) as unknown as { ids?: Record<string, string> };
  void ids;
  const key = Object.keys((await import("../../contract/baseline.json", { with: { type: "json" } })).default.surface.endpoints).find((one) => one.endsWith("/BarcelonaPostPageTargetQuery")) as string;
  gone.add(key);
  const changed = (await world.run(["discover", "--json"])).json() as Record<string, any>;
  gone.clear();
  assert.match(JSON.stringify(changed.breaking), /BarcelonaPostPageTargetQuery is gone/);
});

test("a renamed field in an answer of the site stops the command with the CHANGED code", async () => {
  // The planted shape change of docs/scope.md. `fake.drift` changes an answer just before it is
  // sent, whoever built it (the fixture's body or a handler), for the next request only.
  world.fake.drift("post-one", ({ data: { media, ...rest } }: Record<string, any>) => ({ data: { ...rest, item: media } }), 1);
  const changed = await world.run(["post", "view", POEM]);
  assert.equal(changed.code, 1, changed.stdout);
  assert.ok(changed.stdout.includes(`code: ${site.changedCode}`), changed.stdout);
  assert.match(changed.stdout, /media/);
  // The site is itself again, and the report of the change is on record until someone clears it.
  assert.equal((await world.run(["post", "view", POEM])).code, 0);
  assert.match((await world.run(["doctor", "--clear"])).stdout, /drift_reports: 1 deleted/);
});

test("how Threads says no: an old token is renewed by itself, and each refusal names its reason", async () => {
  // The token of the start page is kept until Threads takes it no more: one request more, no error, for a write too.
  worldOf(world.fake).token = "test-dtsg-2";
  const liked = await world.run(["react", "like", POEM]);
  assert.equal(liked.code, 0, liked.stdout);
  assert.equal(worldOf(world.fake).writes.filter((one) => one.of === "react-like").length, 1);
  await world.run(["react", "unlike", POEM]);
  world.fake.override("post-one", { ...refuses("The GraphQL document with ID 123 was not found."), unchecked: true }, 1);
  assert.match((await world.run(["post", "view", POEM])).stdout, /npm run ids[\s\S]*code: THREADS_CHANGED/);
  world.fake.override("react-like", refuses("You are doing this too often"), 1);
  assert.match((await world.run(["react", "like", POEM])).stdout, /too often[\s\S]*code: THREADS_ERROR/);
  await world.run(["doctor", "--clear"]);
});

test("a signed-out session is reported with the way back in", async () => {
  // The browser signed out: Threads answers everything with its start page, status 200.
  const { requests } = world.fake;
  assert.ok(requests.length);
  world.fake.requireSession(() => false, { except: ["asset-4", "asset-5"], response: { status: 200, headers: { "content-type": 'text/html; charset="utf-8"' }, body: "<!DOCTYPE html><html></html>" } });
  assert.match((await world.run(["react", "like", POEM])).stdout, /code: (AUTH_REQUIRED|THREADS_CHANGED)/);
  rmSync(join(world.state, "session.json"));
  const home = await world.run([]);
  assert.equal(home.code, 0);
  assert.match(home.stdout, /session: not signed in/);
  assert.match(home.stdout, /auth import/);
});
