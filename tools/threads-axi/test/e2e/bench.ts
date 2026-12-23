import assert from "node:assert/strict";
import { after, before } from "node:test";
import { openWorld, type TestWorld } from "./harness.ts";
import { worldOf, type Json, type Threads } from "./threads.ts";

/** What every group's test file does the same way: a signed-in world, the group's commands, and what a refusal looks like. */
export interface Bench {
  world: TestWorld;
  /** The JSON answer of a command of the group that has to succeed. */
  ok: (...args: string[]) => Promise<Json>;
  /** A command of the group that has to fail with this code; its whole answer. */
  no: (code: string, ...args: string[]) => Promise<Json>;
  /** The table of a list answer: its rows, whatever the list calls them. */
  rows: (...args: string[]) => Promise<Json[]>;
  /** What the site got last for this operation: the variables of a GraphQL request, the body of another. */
  sent: (id: string) => Json;
}

/** What a command calls a number, and where the invented Threads has it. */
const COUNTS: Record<string, string> = { likes: "like_count", replies: "direct_reply_count", reposts: "repost_count", quotes: "quote_count" };
/**
 * Every post in an answer, of whatever command: its printed numbers have to be those of the site. All numbers of one post
 * differ in the invented Threads, so a column that is filled from the wrong field fails here.
 */
function sameCounts(world: Threads, value: Json, command: string): void {
  if (Array.isArray(value)) return value.forEach((one) => sameCounts(world, one, command));
  if (!value || typeof value !== "object") return;
  const post = world.posts[String(value.id)];
  if (post) for (const [column, field] of Object.entries(COUNTS)) if (column in value && value[column] !== "hidden") assert.equal(value[column], post[field] ?? 0, `${command}: ${column} of ${value.id}`);
  Object.values(value).forEach((one) => sameCounts(world, one, command));
}

export function bench(group: string): Bench {
  const it = {} as Bench;
  before(async () => {
    it.world = await openWorld();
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
    assert.equal(result.code, 0, result.stdout);
    const answer = result.json() as Json;
    sameCounts(worldOf(it.world.fake), answer, [group, ...args].join(" "));
    return answer;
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
    const body = request.body as Json;
    return typeof body?.variables === "string" ? JSON.parse(body.variables) : body;
  };
  return it;
}

/** The rows' ids: what a list shows, in order. */
export const ids = (rows: Json[]): string[] => rows.map((row) => String(row.id));
/** What a write says it changed: `{what: after}`. */
export const changed = (answer: Json): Json => Object.fromEntries((answer.changed ?? []).map((one: Json) => [one.what, one.after ?? one.sent]));
