import { existsSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { encode } from "@toon-format/toon";
import { GLOBAL_FLAGS, type CommandKind, type CommandSpec } from "../args.ts";
import { fullRegistry } from "../cli.ts";
import { isGroup, type Registry } from "../command.ts";
import { featureRegistry, importFeature, type Features } from "../features.ts";
import type { Api } from "../http.ts";
import { FEATURES, groupNames } from "../layout.ts";

/** What a project tells the kit about its two skills. Everything else in them is generated. */
export interface SkillProject<Id extends string = string> {
  api: Api<Id>;
  /** The site's commands: the feature groups (found by scanning `src/features/`), and any registered by hand. */
  registry: Registry;
  usage: {
    /** Frontmatter description, written as a trigger: what the tool does and when to load the skill. */
    description: string;
    /** Command paths whose first example opens the "Start here" block. */
    start: string[];
    /** Rules of this site, added to the ones every site CLI has. */
    rules?: string[];
    /** The site's own sections (how its pages map onto commands, what needs care), placed before the command tables; `group`: the feature group one came from. */
    sections?: Array<{ heading: string; body: string; group?: string }>;
  };
  maintain: {
    /** Where each fact about the site lives in the code. */
    files: Array<{ fact: string; file: string }>;
    /** Facts confirmed on the live site. If one of them stops holding, that is the drift. */
    facts?: Array<{ fact: string; reliesOn: string }>;
  };
  /** The feature groups that were loaded, and which operations each declares. Filled by `loadProject`. */
  groups: Array<{ name: string; operations: string[] }>;
}

/** What `src/skill.ts` exports: the site's part. Each feature group adds its own with `defineGroupSkill`. */
export interface SkillDefinition<Id extends string = string> {
  api: Api<Id>;
  registry?: Registry;
  usage: { description: string; start?: string[]; rules?: string[]; sections?: Array<{ heading: string; body: string }> };
  maintain?: { files?: Array<{ fact: string; file: string }>; facts?: Array<{ fact: string; reliesOn: string }> };
}

export const defineSkills = <Id extends string>(project: SkillDefinition<Id>): SkillDefinition<Id> => project;

/** A feature group's part of the two skills: the default export of its optional `skill.ts`. */
export interface GroupSkill {
  /** Command paths of this group whose first example joins the "Start here" block. */
  start?: string[];
  rules?: string[];
  sections?: Array<{ heading: string; body: string }>;
  files?: Array<{ fact: string; file: string }>;
  facts?: Array<{ fact: string; reliesOn: string }>;
}

export const defineGroupSkill = (skill: GroupSkill): GroupSkill => skill;

/**
 * Load the project in `root` from its source (so the checks never test a stale build):
 * `src/skill.ts`, then every feature group's `api`, `commands` and `skill` modules. With `only`,
 * just those groups (a group's own check).
 */
export async function loadProject(root: string, only?: string[]): Promise<SkillProject> {
  const entry = join(root, "src", "skill.ts");
  if (!existsSync(entry)) throw new ToolError(`${entry} is missing: run site-kit in the root of a site CLI project`);
  const module = (await import(pathToFileURL(entry).href)) as { default?: SkillDefinition };
  const definition = module.default;
  if (!definition?.api || !definition.usage) throw new ToolError("src/skill.ts must `export default defineSkills({...})`");
  const all = groupNames(root);
  for (const name of only ?? []) if (!all.includes(name)) throw new ToolError(`there is no feature group "${name}" (src/features/ has: ${all.join(", ") || "none"})`);
  const features: Features = { dir: join(root, FEATURES), names: only ?? all };
  const project: SkillProject = {
    api: definition.api,
    registry: { ...definition.registry },
    usage: { description: definition.usage.description, start: [...(definition.usage.start ?? [])], rules: [...(definition.usage.rules ?? [])], sections: [...(definition.usage.sections ?? [])] },
    maintain: { files: [...(definition.maintain?.files ?? [])], facts: [...(definition.maintain?.facts ?? [])] },
    groups: [],
  };
  for (const name of features.names) {
    const api = await importFeature<{ operations?: Record<string, unknown> }>(features, name, "api");
    project.groups.push({ name, operations: Object.keys(api?.operations ?? {}) });
    const skill = (await importFeature<{ default?: GroupSkill }>(features, name, "skill"))?.default;
    if (!skill) continue;
    project.usage.start.push(...(skill.start ?? []));
    project.usage.rules?.push(...(skill.rules ?? []));
    project.usage.sections?.push(...(skill.sections ?? []).map((section) => ({ ...section, group: name })));
    project.maintain.files.push(...(skill.files ?? []));
    project.maintain.facts?.push(...(skill.facts ?? []));
  }
  try {
    Object.assign(project.registry, await featureRegistry(features), definition.registry);
  } catch (error) {
    throw new ToolError(error instanceof Error ? error.message : String(error));
  }
  return project;
}

export class ToolError extends Error {}

export interface IndexedCommand {
  path: string;
  kind: CommandKind;
  spec: CommandSpec;
  /** True for the kit's own commands (auth, config, api, doctor, discover, setup, update). */
  builtin: boolean;
}

export interface CommandIndex {
  leaves: IndexedCommand[];
  tops: Map<string, { summary: string; command?: IndexedCommand; subs?: Map<string, IndexedCommand>; fallback?: IndexedCommand }>;
}

/** Every command of the project, the kit's included, loaded and indexed by path. */
export async function indexCommands(project: SkillProject): Promise<CommandIndex> {
  const registry = fullRegistry(project.api, project.registry);
  const leaves: IndexedCommand[] = [];
  const tops: CommandIndex["tops"] = new Map();
  for (const [top, entry] of Object.entries(registry)) {
    const loaded = await entry.load();
    const builtin = !(top in project.registry);
    const index = (spec: CommandSpec): IndexedCommand => {
      const writes = spec.flags?.some((flag) => flag.name === "dry-run") ?? false;
      const leaf = { path: spec.path, kind: spec.kind ?? (writes ? "write" : entry.kind), spec, builtin };
      leaves.push(leaf);
      return leaf;
    };
    if (isGroup(loaded)) {
      const subs = new Map<string, IndexedCommand>();
      for (const [name, command] of Object.entries(loaded.subcommands)) subs.set(name, index(command.spec));
      const fallback = loaded.fallback ? subs.get(loaded.fallback) : undefined;
      tops.set(top, { summary: entry.summary, subs, ...(fallback ? { fallback } : {}) });
    } else {
      tops.set(top, { summary: entry.summary, command: index(loaded.spec) });
    }
  }
  return { leaves, tops };
}

/**
 * For a group's own check: add the commands of the OTHER groups that `texts` name (a row may point
 * at the one implementation of a feature, which lives in another group; a view may offer a command of another one). Only the named groups are
 * loaded, so a neighbour that is half written matters only to a row that names it. Returns what
 * could not be loaded.
 */
export async function indexNeighbours(root: string, project: SkillProject, index: CommandIndex, texts: string[]): Promise<string[]> {
  const bin = project.api.site.bin;
  const named = new Set(texts.flatMap((text) => extractInvocations(text, bin)).map((invocation) => invocation.tokens[0]).filter((word): word is string => word !== undefined && !index.tops.has(word)));
  const others = groupNames(root).filter((name) => named.has(name));
  const problems: string[] = [];
  for (const name of others) {
    try {
      const registry = await featureRegistry({ dir: join(root, FEATURES), names: [name] });
      const theirs = await indexCommands({ ...project, registry });
      const top = theirs.tops.get(name);
      if (top) index.tops.set(name, top);
    } catch (error) {
      problems.push(`a command of the group "${name}" is named, and that group cannot be loaded: ${error instanceof Error ? error.message : String(error)}`);
    }
  }
  return problems;
}

const PLACEHOLDER = /^[<[(]|\.\.\.$/;

/**
 * One invocation as it appears in a document (the tokens after the binary name), checked against
 * the commands: does the command exist, and is every flag it is shown with one of its flags?
 * Returns the command it resolved to and the problems found.
 */
export function checkInvocation(index: CommandIndex, tokens: string[]): { command?: IndexedCommand; problems: string[] } {
  const words = tokens.map((t) => t.replace(/^\[+|\]+$/g, "")).filter(Boolean);
  const first = words[0];
  if (first === undefined || PLACEHOLDER.test(first) || first.startsWith("-")) return { problems: [] };
  const top = index.tops.get(first);
  if (!top) return { problems: [`names a command that does not exist: \`${first}\``] };
  let command = top.command;
  let rest = words.slice(1);
  if (top.subs) {
    const second = rest[0];
    const sub = second !== undefined ? top.subs.get(second) : undefined;
    if (sub) {
      command = sub;
      rest = rest.slice(1);
    } else if (second !== undefined && !PLACEHOLDER.test(second) && !second.startsWith("-") && !(top.fallback?.spec.positionals ?? []).length) {
      return { problems: [`names a subcommand that does not exist: \`${first} ${second}\``] };
    } else if (top.fallback) {
      command = top.fallback;
    } else {
      return { problems: second === undefined || second.startsWith("-") ? [] : [`\`${first}\` needs a subcommand`] };
    }
  }
  if (!command) return { problems: [] };
  const known = new Set<string>(["--help"]);
  for (const flag of [...(command.spec.flags ?? []), ...GLOBAL_FLAGS]) {
    known.add(`--${flag.name}`);
    if (flag.short) known.add(`-${flag.short}`);
  }
  const problems: string[] = [];
  for (const word of rest) {
    for (const part of word.split("|")) {
      if (!/^--?[A-Za-z]/.test(part)) continue;
      const name = part.split("=")[0] as string;
      if (!known.has(name)) problems.push(`shows \`${command.path}\` with a flag it does not have: ${name}`);
    }
  }
  return { command, problems };
}

/** Split a command line into words, keeping quoted text together and dropping the quotes. */
function words(line: string): string[] {
  const out: string[] = [];
  const pattern = /"((?:[^"\\]|\\.)*)"|'([^']*)'|(\S+)/g;
  let match: RegExpExecArray | null;
  while ((match = pattern.exec(line)) !== null) out.push(match[1] !== undefined || match[2] !== undefined ? "<quoted>" : (match[3] as string));
  return out;
}

/**
 * Every invocation of `bin` in a Markdown document: in fenced code blocks and in inline code.
 * An invocation ends at a shell separator or a comment.
 */
export function extractInvocations(markdown: string, bin: string): Array<{ line: number; tokens: string[]; text: string }> {
  const found: Array<{ line: number; tokens: string[]; text: string }> = [];
  const take = (code: string, line: number): void => {
    for (const piece of code.split(/\s+(?:#|&&|\|\||;)\s*|\s+\|\s+/)) {
      const tokens = words(piece.trim());
      const start = tokens.indexOf(bin);
      if (start === -1) continue;
      found.push({ line, tokens: tokens.slice(start + 1), text: piece.trim() });
    }
  };
  let fenced = false;
  markdown.split("\n").forEach((text, i) => {
    if (/^\s*```/.test(text)) {
      fenced = !fenced;
      return;
    }
    if (fenced) return take(text, i + 1);
    for (const span of text.matchAll(/`([^`]+)`/g)) take(span[1] as string, i + 1);
  });
  return found;
}

/** Print the result of one check as TOON and set the exit code. */
export function report(check: string, problems: string[], ok: string, help: string[] = [], extra: Record<string, unknown> = {}): void {
  if (problems.length === 0) {
    process.stdout.write(`${encode({ check, result: "ok", detail: ok, ...extra })}\n`);
    return;
  }
  process.stdout.write(`${encode({ check, result: `FAIL: ${problems.length} problem${problems.length === 1 ? "" : "s"}`, problems, ...extra, ...(help.length ? { help } : {}) })}\n`);
  process.exitCode = 1;
}
