import { enableCompileCache } from "node:module";
import { tryFastPath as answered } from "axi-sdk-js/fast-path";

/**
 * The start of every site CLI's `bin/`. `--version` is answered here, before any command module
 * loads (`axi-sdk-js/fast-path` imports nothing, and neither does this file beyond it and a Node
 * built-in). For every other run it turns on Node's compile cache, so the modules the run goes on
 * to load are compiled once and read back from disk on later runs. `NODE_COMPILE_CACHE` moves the
 * cache folder (default: Node's own, under the temp folder), `NODE_DISABLE_COMPILE_CACHE=1` turns it off.
 */
export function tryFastPath(...args: Parameters<typeof answered>): boolean {
  if (answered(...args)) return true;
  try {
    enableCompileCache();
  } catch {
    // A cache that cannot be used costs a few milliseconds, never the run.
  }
  return false;
}
