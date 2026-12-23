import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { openTool, type Tool } from "../../../test/e2e/harness.ts";

let it: Tool;
before(async () => void (it = await openTool()));
after(() => it.close());

test("both tabs of the notifications", async () => {
  const all = await it.hands("notifications");
  assert.equal(all.page, "https://medium.com/me/notifications");
  assert.doesNotMatch(all.calls, /tablist/);
  assert.match((await it.hands("notifications", "list", "--responses")).calls, /tablist/);
});
