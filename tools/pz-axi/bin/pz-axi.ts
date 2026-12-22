#!/usr/bin/env node
// `--version` is answered here, before the command graph is loaded: src/version.ts imports nothing.
import { tryFastPath } from "axi-site-kit/fast-path";
import { VERSION } from "../src/version.ts";

if (!tryFastPath(process.argv.slice(2), { version: VERSION })) {
  const { main } = await import("../src/cli.ts");
  await main();
}
