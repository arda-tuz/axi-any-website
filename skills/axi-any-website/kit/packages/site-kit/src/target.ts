import { flagString, type Parsed } from "./args.ts";
import { usage } from "./errors.ts";
import type { Site } from "./site.ts";
import { savedDefault } from "./state.ts";

/**
 * Where a command works: a space, a shop, a board. The rule is the same for reads and writes, and
 * the same on every site: the place the caller named with the flag, else the default the user
 * saved, else a usage error (exit 2) that names the command which saves one. The kit never takes
 * a target from the site's own state ("the one opened last"): two runs of one command line then
 * go to the same place.
 */
export interface Target {
  /** What requests carry: the id. */
  value: string;
  /** How output names it: the saved label, else the value. */
  label: string;
  from: "argument" | "default";
}

/** The command line that saves the default of `key`: the site's own (`defineSite({defaults})`), else `config set`. */
export function setWith(site: Site, key: string): string {
  return `${site.bin} ${site.defaults?.[key]?.setWith ?? `config set ${key} <value>`}`;
}

/** The target of `key` for this run. `flag` is the name of the flag that carries it (default: the key). */
export function target(site: Site, parsed: Parsed, key: string, flag: string = key): Target {
  const given = flagString(parsed, flag);
  if (given !== undefined && given !== "") return { value: given, label: given, from: "argument" };
  const saved = savedDefault(site, key);
  if (saved) return { value: saved.value, label: saved.label ?? saved.value, from: "default" };
  usage(`no ${key} given and no default saved`, [`Pass --${flag} <value>`, `Or save a default: \`${setWith(site, key)}\``]);
}
