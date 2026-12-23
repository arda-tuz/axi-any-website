import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { openTool, type Tool } from "../../../test/e2e/harness.ts";

let it: Tool;
before(async () => void (it = await openTool()));
after(() => it.close());

test("each page of the settings", async () => {
  assert.equal((await it.hands("settings")).page, "https://medium.com/me/settings/account");
  assert.equal((await it.hands("settings", "view", "--tab", "privacy")).page, "https://medium.com/me/settings/privacy");
  assert.match(await it.no("settings", "view", "--tab", "theme"), /account, publishing/);
});
