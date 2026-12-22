import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { test } from "node:test";
import { forgetProject, theProject } from "./support.ts";

test("the scaffolded project is removed (set KIT_E2E_KEEP=1 to keep it for a look)", () => {
  const { root } = theProject();
  if (process.env.KIT_E2E_KEEP === "1") {
    process.stdout.write(`kept: ${root}\n`);
    return;
  }
  forgetProject();
  assert.equal(existsSync(root), false);
});
