import { builtins, isGroup, type Registry } from "axi-site-kit";
import { readdirSync } from "node:fs";
import { api } from "./api.ts";

/**
 * The kit's `api` in the form that is true here; an entry of the same name replaces the kit's. It is a tool for upkeep and has
 * no `--diff`, so it does not stand among the commands that change state, and it says what a write of it needs.
 */
const kit = builtins(api);
const FEATURES = new URL("./features/", import.meta.url);

export const registry: Registry = {
  api: {
    kind: "setup",
    summary: "Call one declared operation of X directly, for upkeep and for what no command covers; one marked `write` changes the account",
    load: async () => {
      // Every group declares its own operations: all of them have to be there before the command lists them.
      for (const entry of readdirSync(FEATURES, { withFileTypes: true })) if (entry.isDirectory()) await import(new URL(`${entry.name}/api${import.meta.url.endsWith(".ts") ? ".ts" : ".js"}`, FEATURES).href);
      const command = await kit.api?.load();
      if (!command || isGroup(command)) throw new Error("the kit's `api` is not a single command any more: see src/registry.ts");
      return { ...command, spec: { ...command.spec, kind: "setup", notes: [...(command.spec.notes ?? []), "An operation that `--list` marks as `write` changes the account; --dry-run shows the request"] } };
    },
  },
};
