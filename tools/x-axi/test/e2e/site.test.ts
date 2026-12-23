import assert from "node:assert/strict";
import { readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { site } from "../../src/site.ts";
import { openWorld, ROOT, type TestWorld } from "./harness.ts";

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
  assert.match(result.stdout, /user: sample_reader/);
  const home = (await world.run(["--json"])).json();
  assert.equal(home.user, "sample_reader");
  // What is there now: the newest posts and what is unread, each with the command that goes on.
  assert.deepEqual([home.newest_in_following[0].text, home.unread_notifications, home.unread_chats], ["Newest", 9, 2]);
  assert.match(home.help.join("\n"), /x-axi feed[\s\S]*x-axi notifications --new/);
});

test("auth has no login and no logout, and every command's flags are what the skill says of them", async () => {
  for (const name of ["login", "logout"]) {
    const refused = await world.run(["auth", name]);
    assert.equal(refused.code, 2, refused.stdout);
    assert.match(refused.stdout, /subcommands: auth status, auth import/);
  }
  assert.match((await world.run(["auth", "status"])).stdout, /session: valid/);
  const skill = readFileSync(join(ROOT, "skills", "x-axi", "SKILL.md"), "utf8");
  assert.doesNotMatch(skill, /auth log(?:in|out)/);
  // "Each of them takes --dry-run and --diff", says the skill of the commands that change state.
  const changing = skill.split("## Commands that change state")[1]?.split("\n## ")[0] ?? "";
  // One row per group: its name, then its subcommands that change something.
  const commands = [...changing.matchAll(/^\| `x-axi ([a-z-]+)` \| ([^|]+) \|/gm)].flatMap(([, group, names]) => [...(names as string).matchAll(/`([a-z-]+)(?: <[^`]*)?`/g)].map(([, name]) => [group as string, name as string]));
  assert.ok(commands.length >= 30, changing);
  for (const command of commands) {
    const help = (await world.run([...command, "--help"])).stdout;
    assert.ok(help.includes("--dry-run") && help.includes("--diff"), `${command.join(" ")}: ${help}`);
  }
});

test("the site's client code still names every endpoint the tool uses", async () => {
  const surface = (await world.run(["discover", "--json"])).json();
  assert.equal(surface.breaking, "none");
});

test("a renamed field in an answer of the site stops the command with the CHANGED code", async () => {
  // The planted shape change of docs/scope.md. `fake.drift` changes an answer just before it is
  // sent, whoever built it (the fixture's body or a handler), for the next request only.
  world.fake.drift("pinned-tabs", (body: any) => ({ data: { pinned_timelines: { tabs: body.data.pinned_timelines.pinned_timelines } } }), 1);
  const changed = await world.run(["feed", "tabs"]);
  assert.equal(changed.code, 1, changed.stdout);
  assert.ok(changed.stdout.includes(`code: ${site.changedCode}`), changed.stdout);
  assert.match(changed.stdout, /pinned_timelines/);
  // The site is itself again, and the report of the change is on record until someone clears it.
  assert.equal((await world.run(["feed", "tabs"])).code, 0);
  assert.match((await world.run(["doctor", "--clear"])).stdout, /drift_reports: 1 deleted/);
});

test("how X says no: a limit, a request it takes from its page only, a changed switch", async () => {
  const reset = String(Math.floor(Date.now() / 1000) + 600);
  world.fake.override("pinned-tabs", { status: 429, headers: { "x-rate-limit-reset": reset }, body: "Rate limit exceeded" }, 1);
  const limited = await world.run(["feed", "tabs"]);
  assert.match(limited.stdout, /code: RATE_LIMITED/);
  assert.match(limited.stdout, /retry: "?yes: after (59\d|600) s/);
  world.fake.override("pinned-tabs", { status: 404, body: "" }, 1);
  assert.match((await world.run(["feed", "tabs"])).stdout, /turned pinned-tabs away[\s\S]*retry: no/);
  world.fake.override("pinned-tabs", { status: 422, body: { errors: [{ message: "Validation failed", code: "GRAPHQL_VALIDATION_FAILED", path: ["variable", "some_switch"] }] } }, 1);
  assert.match((await world.run(["feed", "tabs"])).stdout, /some_switch[\s\S]*npm run ids/);
  // An error that arrives with status 200.
  world.fake.override("pinned-tabs", { status: 200, body: { errors: [{ message: "Could not authenticate you", code: 32 }] } }, 1);
  assert.match((await world.run(["feed", "tabs"])).stdout, /code: AUTH_REQUIRED/);
});

test("a signed-out session is reported with the way back in", async () => {
  rmSync(join(world.state, "session.json"));
  const home = await world.run([]);
  assert.equal(home.code, 0);
  assert.match(home.stdout, /session: not signed in/);
  assert.match(home.stdout, /auth import/);
  await world.signIn();
});
