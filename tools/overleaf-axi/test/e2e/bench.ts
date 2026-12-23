import assert from "node:assert/strict";
import { after, before } from "node:test";
import { openWorld, type TestWorld } from "./harness.ts";
import { overleafOf, type Json, type Overleaf, type Project } from "./overleaf.ts";

/** What every group's test file does the same way: a signed-in world, the group's commands, and what a refusal looks like. */
export interface Bench {
  world: TestWorld;
  /** The invented Overleaf behind it, to look at after a change. */
  site: Overleaf;
  /** The project most tests are about: chapters, a picture, a bibliography, comments, a member, a history. */
  thesis: Project;
  /** Runs any command; its stdout, whatever the exit code. */
  say: (...args: string[]) => Promise<string>;
  /** The JSON answer of a command of the group that has to succeed. */
  ok: (...args: string[]) => Promise<Json>;
  /** A command of the group that has to fail with this code; its whole answer. */
  no: (code: string, ...args: string[]) => Promise<Json>;
  /** The last request the site got for this fixture. */
  sent: (id: string) => Json;
}

export function bench(group: string): Bench {
  const it = {} as Bench;
  before(async () => {
    it.world = await openWorld();
    it.site = overleafOf(it.world.fake);
    it.thesis = it.site.named("Sample thesis");
    await it.world.signIn();
  });
  after(async () => {
    // Closed first: a fake that still listens would keep a failed run alive.
    await it.world.close();
    // Every request was one the page was seen sending, and the fake stayed inside the fixtures' shapes.
    assert.deepEqual(it.world.fake.unmatched.map((request) => `${request.method} ${request.path}`), []);
    assert.deepEqual(it.world.fake.problems, []);
  });
  it.say = async (...args) => (await it.world.run([group, ...args], { cwd: it.world.work })).stdout;
  it.ok = async (...args) => {
    const result = await it.world.run([group, ...args, "--json"], { cwd: it.world.work });
    assert.equal(result.code, 0, `${group} ${args.join(" ")}\n${result.stdout}`);
    return result.json() as Json;
  };
  it.no = async (code, ...args) => {
    const result = await it.world.run([group, ...args, "--json"], { cwd: it.world.work });
    assert.notEqual(result.code, 0, result.stdout);
    const answer = result.json() as Json;
    assert.equal(answer.code, code, `${group} ${args.join(" ")}\n${result.stdout}`);
    return answer;
  };
  it.sent = (id) => {
    const request = it.world.fake.sent(id).at(-1);
    assert.ok(request, `nothing was sent to ${id}`);
    return request.body;
  };
  return it;
}

/** What a write says it changed: `{what: after}`. */
export const changed = (answer: Json): Json => Object.fromEntries((answer.changed ?? []).map((one: Json) => [one.what, one.after ?? one.sent]));
