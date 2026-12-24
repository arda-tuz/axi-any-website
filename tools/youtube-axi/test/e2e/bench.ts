import assert from "node:assert/strict";
import { after, before } from "node:test";
import { openWorld, type TestWorld } from "./harness.ts";
import { worldOf, type Json, type YouTube } from "./youtube.ts";

/** What every group's test file does the same way: a signed-in world, the group's commands, and what a refusal looks like. */
export interface Bench {
  world: TestWorld;
  /** The invented YouTube behind it. */
  tube: YouTube;
  /** The JSON answer of a command of the group that has to succeed. */
  ok: (...args: string[]) => Promise<Json>;
  /** A command of the group that has to fail with this code; its whole answer. */
  no: (code: string, ...args: string[]) => Promise<Json>;
  /** The table of a list answer: its rows, whatever the list calls them. */
  rows: (...args: string[]) => Promise<Json[]>;
  /** The body of the last request that the site got for this operation. */
  sent: (id: string) => Json;
}

export function bench(group: string): Bench {
  const it = {} as Bench;
  before(async () => {
    it.world = await openWorld();
    it.tube = worldOf(it.world.fake);
    await it.world.signIn();
  });
  after(async () => {
    // Closed first: a fake that still listens would keep a failed run alive.
    await it.world.close();
    // Every request was one the page was seen sending, and the fake stayed inside the fixtures' shapes.
    assert.deepEqual(it.world.fake.unmatched.map((request) => `${request.method} ${request.path}`), []);
    assert.deepEqual(it.world.fake.problems, []);
  });
  it.ok = async (...args) => {
    const result = await it.world.run([group, ...args, "--json"]);
    assert.equal(result.code, 0, `${args.join(" ")}: ${result.stdout}${result.stderr}`);
    return result.json() as Json;
  };
  it.no = async (code, ...args) => {
    const result = await it.world.run([group, ...args, "--json"]);
    assert.notEqual(result.code, 0, result.stdout);
    const answer = result.json() as Json;
    assert.equal(answer.code, code, result.stdout);
    return answer;
  };
  it.rows = async (...args) => {
    const answer = await it.ok(...args);
    const found = Object.values(answer).find((value) => Array.isArray(value) && value.length && typeof value[0] === "object" && "id" in value[0]);
    assert.ok(found, JSON.stringify(answer));
    return found as Json[];
  };
  it.sent = (id) => {
    const request = it.world.fake.sent(id).at(-1);
    assert.ok(request, `nothing was sent to ${id}`);
    return request.body as Json;
  };
  return it;
}

/** The rows' ids: what a list shows, in order. */
export const ids = (rows: Json[]): string[] => rows.map((row) => String(row.id));
/** These columns of every row. */
export const cells = (rows: Json[], ...columns: string[]): unknown[][] => rows.map((row) => columns.map((column) => row[column]));
/** What a write says it changed: `{what: after}`. */
export const changed = (answer: Json): Json => Object.fromEntries((answer.changed ?? []).map((one: Json) => [one.what, one.after ?? one.sent]));
