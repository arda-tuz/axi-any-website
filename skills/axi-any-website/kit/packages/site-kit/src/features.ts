import { existsSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import type { CommandKind } from "./args.ts";
import { inBrief, isGroup, type Command, type Group, type Output, type Registry } from "./command.ts";
import type { Site } from "./site.ts";

/**
 * Feature groups at run time. A group is a folder of the CLI's `features` folder, named like the
 * top-level command it adds; nothing lists the groups by hand. The folder is scanned (one
 * `readdir`), and a group's modules are imported only when they are needed: its `commands` when
 * that command runs, its `home` for the home view, every `api` for the commands that work on all
 * operations (`api`, `doctor`, `discover`), every `commands` for `--help`.
 *
 * `<PREFIX>_FEATURES=a,b` limits the scan to those groups (a group's own test run uses it, so a
 * neighbour that is half written cannot break it).
 */
export interface Features {
  dir: string;
  /** Group names, sorted. */
  names: string[];
}

const NAME = /^[a-z][a-z0-9-]*$/;

export function findFeatures(site: Site, dir: string | URL | undefined): Features {
  if (dir === undefined) return { dir: "", names: [] };
  const path = typeof dir === "string" ? dir : fileURLToPath(dir);
  if (!existsSync(path)) return { dir: path, names: [] };
  const only = process.env[`${site.envPrefix}_FEATURES`]?.split(",").map((name) => name.trim()).filter(Boolean);
  const names = readdirSync(path, { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && NAME.test(entry.name) && (!only || only.includes(entry.name)))
    .map((entry) => entry.name)
    .sort();
  return { dir: path, names };
}

/** The module `<group>/<base>` as built (`.js`) or as source (`.ts`), or undefined when the group has none. */
export function featureFile(features: Features, group: string, base: string): string | undefined {
  for (const ext of [".js", ".ts"]) {
    const file = join(features.dir, group, `${base}${ext}`);
    if (existsSync(file)) return file;
  }
  return undefined;
}

export async function importFeature<T>(features: Features, group: string, base: string): Promise<T | undefined> {
  const file = featureFile(features, group, base);
  return file ? ((await import(pathToFileURL(file).href)) as T) : undefined;
}

/** A group's command: the default export of its `commands` module, a command or a command group. */
export async function loadCommands(features: Features, group: string): Promise<Command | Group> {
  const module = await importFeature<{ default?: Command | Group }>(features, group, "commands");
  const loaded = module?.default;
  if (!loaded || (!isGroup(loaded) && !("spec" in loaded))) throw new Error(`${join(features.dir, group, "commands")} must \`export default\` a command or a command group`);
  const name = isGroup(loaded) ? loaded.name : loaded.spec.path;
  if (name !== group) throw new Error(`the feature group "${group}" exports the command "${name}": a group's folder and its top-level command have the same name`);
  return loaded;
}

/** Groups that add a command. */
export const commandGroups = (features: Features): string[] => features.names.filter((group) => featureFile(features, group, "commands") !== undefined);

/** Import every group's `api` module, so that the site's operation table is complete. */
export async function loadAllApis(features: Features): Promise<void> {
  await Promise.all(features.names.map((group) => importFeature(features, group, "api")));
}

export const kindOf = (loaded: Command | Group): CommandKind => (isGroup(loaded) ? (loaded.kind ?? "read") : (loaded.spec.kind ?? "read"));

/** Every group as a registry entry, with its summary and kind: loads all of them (help, the generators, the checks). */
export async function featureRegistry(features: Features): Promise<Registry> {
  const registry: Registry = {};
  const loaded = await Promise.all(commandGroups(features).map(async (group) => ({ group, command: await loadCommands(features, group) })));
  for (const { group, command } of loaded) {
    registry[group] = { summary: isGroup(command) ? command.summary : command.spec.summary, kind: kindOf(command), load: async () => command };
  }
  return registry;
}

/** Above so many commands the map gives their names alone. */
const NAMES_ABOVE = 200;

/** Every command of the groups in a few words, for the home view and for a command that does not exist: the way to the right one in a single call. */
export async function commandMap(features: Features): Promise<Record<string, string>> {
  const groups = commandGroups(features);
  const loaded = await Promise.all(groups.map((group) => loadCommands(features, group)));
  // With hundreds of commands the map says their names; `<bin> <group> --help` has the rest.
  const many = loaded.reduce((sum, one) => sum + (isGroup(one as Command | Group) ? Object.keys((one as Group).subcommands).length : 1), 0) > NAMES_ABOVE;
  return Object.fromEntries(groups.map((group, i) => [group, inBrief(loaded[i] as Command | Group, many)]));
}

/** The groups' parts of the home view (`home` modules, default export), each run in parallel with the others. */
export function featureHomes(features: Features): Array<() => Promise<Output>> {
  return features.names
    .filter((group) => featureFile(features, group, "home") !== undefined)
    .map((group) => async () => {
      const module = await importFeature<{ default?: () => Promise<Output> }>(features, group, "home");
      if (typeof module?.default !== "function") throw new Error(`${join(features.dir, group, "home")} must \`export default\` an async function that returns the group's part of the home view`);
      return module.default();
    });
}
