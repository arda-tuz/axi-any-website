import { reconCore } from "./core.ts";

/** The shared rule set, built once for the CLI. The shim embeds the same function's source. */
export const core = reconCore();
