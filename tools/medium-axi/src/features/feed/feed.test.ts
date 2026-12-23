import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { openTool, type Tool } from "../../../test/e2e/harness.ts";

let it: Tool;
before(async () => void (it = await openTool()));
after(() => it.close());

test("the home page, what the followed ones wrote, and what steers it", async () => {
  assert.equal((await it.hands("feed")).page, "https://medium.com/");
  assert.equal((await it.hands("feed", "home", "--activity")).page, "https://medium.com/?feed=social");
  assert.equal((await it.hands("feed", "following")).page, "https://medium.com/me/following-feed/all");
  assert.equal((await it.hands("feed", "following", "--topic", "Herbs")).page, "https://medium.com/me/following-feed/topics/herbs");
  for (const [show, path] of [["following", "following"], ["muted", "settings/mute"], ["suggestions", "following/suggestions"]] as const) assert.equal((await it.hands("feed", "tuning", "--show", show)).page, `https://medium.com/me/${path}`);
  assert.match(await it.no("feed", "tuning", "--show", "loud"), /following, muted, suggestions/);
});

test("a list longer than one screen is scrolled for real, a short one is read at once", async () => {
  const names = async (limit: string): Promise<string[]> => (await it.hands("feed", "home", "--limit", limit)).answer.batch.map((call: any) => call.input.action);
  assert.ok((await names("30")).includes("scroll"));
  assert.ok(!(await names("5")).includes("scroll"));
  // The home page draws five stories by itself: ten need a scroll already. Elsewhere ten stand there.
  assert.ok((await names("10")).includes("scroll"));
  assert.ok(!(await it.hands("feed", "following", "--limit", "10")).answer.batch.some((call: any) => call.input.action === "scroll"));
  assert.match(await it.no("feed", "home", "--limit", "0"), /--limit is 1 or more/);
});

test("a list says how much of it was read, and waits for the marks that come late", async () => {
  const { answer, calls } = await it.hands("feed", "home", "--limit", "5");
  assert.match(answer.rows, /the last line says how many rows were read/);
  assert.match(calls, /no more came[\s\S]*there may be more/);
  assert.match(calls, /<2000/);
});

test("what the owner follows: five of each kind with what is hidden, or all of one kind", async () => {
  const five = await it.hands("feed", "tuning");
  assert.match(five.calls, /\^See all/);
  assert.match(five.answer.rows, /'See all \(n\)' in the last line/);
  const boxes = new Set<string>();
  for (const kind of ["writers", "publications", "topics"]) {
    const all = await it.hands("feed", "tuning", "--all", kind);
    assert.ok(all.calls.includes("[role=dialog][aria-modal=true] a:has(h2)"), all.calls);
    assert.ok(all.answer.batch.filter((call: any) => call.input.action === "scroll").length > 3);
    boxes.add(/div:has\(>div>h2\)>:[\w-]+(?:\(\d\))?/.exec(all.calls)?.[0] ?? "");
  }
  assert.equal(boxes.size, 3);
  assert.match(await it.no("feed", "tuning", "--all", "topics", "--show", "muted"), /what the owner follows/);
});
