import assert from "node:assert/strict";
import { after, before } from "node:test";
import { openWorld, type TestWorld } from "../../../test/e2e/harness.ts";
import type { Shelf } from "./fake.ts";

/* eslint-disable @typescript-eslint/no-explicit-any */
type Json = Record<string, any>;

export interface Bench {
  world: TestWorld;
  shelf: Shelf;
  /** Run a command that has to end well, and read what it prints. */
  ok: (...args: string[]) => Promise<Json>;
  /** Run one that has to fail with this code. */
  no: (code: string, ...args: string[]) => Promise<Json>;
  /** The body of the last change of this kind that was sent. */
  sent: (of: string) => Json;
}

/** What a write printed, by name. */
export const changed = (out: Json): Json => Object.fromEntries((out.changed as Json[]).map((row) => [row.what, row.after ?? row.sent]));

/** The fake Notion of this file's tests, signed in; at the end nothing may have been asked that the real one was not seen to answer. */
export function bench(group: "page" | "trash" | "history"): Bench {
  const it = {} as Bench;
  before(async () => {
    it.world = await openWorld();
    it.shelf = it.world.stateOf(group) as Shelf;
    await it.world.signIn();
  });
  after(async () => {
    assert.deepEqual(it.world.fake.unmatched.map((one) => `${one.method} ${one.path}`), []);
    assert.deepEqual(it.world.fake.problems, []);
    await it.world.close();
  });
  const run = async (args: string[]): Promise<{ code: number | null; out: Json; stdout: string }> => {
    const ran = await it.world.run([...args, "--json"]);
    let out: Json = {};
    try {
      out = ran.json() as Json;
    } catch {
      // The caller asserts on the text.
    }
    return { code: ran.code, out, stdout: ran.stdout };
  };
  it.ok = async (...args) => {
    const { code, out, stdout } = await run(args);
    assert.equal(code, 0, `${args.join(" ")}\n${stdout}`);
    return out;
  };
  it.no = async (code, ...args) => {
    const ran = await run(args);
    assert.notEqual(ran.code, 0, `${args.join(" ")} should have failed\n${ran.stdout}`);
    assert.equal(ran.out.code, code, ran.stdout);
    return ran.out;
  };
  it.sent = (of) => {
    const hit = it.shelf.writes.filter((one) => one.of === of).at(-1);
    assert.ok(hit, `no ${of} was sent`);
    return hit.body;
  };
  return it;
}
