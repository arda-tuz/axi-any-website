import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { openTool, type Tool } from "../../../test/e2e/harness.ts";

let it: Tool;
before(async () => void (it = await openTool()));
after(() => it.close());

test("a search in each of the five places", async () => {
  for (const [place, path] of [["stories", "posts"], ["people", "users"], ["publications", "publications"], ["topics", "tags"], ["lists", "lists"]] as const)
    assert.equal((await it.hands("search", "herbs & pots", "--in", place)).page, `https://medium.com/search/${path}?q=herbs%20%26%20pots`);
  assert.equal((await it.hands("search", "herbs")).page, "https://medium.com/search/posts?q=herbs");
  assert.match(await it.no("search"), /words/);
  assert.match(await it.no("search", " "), /the words are empty/);
});
