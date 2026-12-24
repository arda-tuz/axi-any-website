import { fullUsage, helpFor, parseArgs, shortUse, type CommandKind, type CommandSpec, type Parsed } from "./args.ts";
import { usage } from "./errors.ts";
import { askFresh, setInvocation } from "./invocation.ts";

export type Output = Record<string, unknown>;

export interface Command {
  spec: CommandSpec;
  run: (parsed: Parsed) => Promise<Output>;
}

export interface Group {
  name: string;
  summary: string;
  /** Where the top-level help lists the group: `read` (the default), `write` or `setup`. Each subcommand still has its own kind. */
  kind?: CommandKind;
  subcommands: Record<string, Command>;
  /** Subcommand that runs when the first argument is not a subcommand name. */
  fallback?: string;
}

/**
 * One top-level command: a one-line summary, its kind, and a lazy loader. Only the module of the
 * command that actually runs is imported, which keeps start-up time flat as the command set grows.
 */
export interface Entry {
  summary: string;
  kind: CommandKind;
  load: () => Promise<Command | Group>;
}

export type Registry = Record<string, Entry>;

export const isGroup = (value: Command | Group): value is Group => "subcommands" in value;

export async function runCommand(bin: string, command: Command, argv: string[]): Promise<Output> {
  if (argv.includes("--help")) return helpFor(bin, command.spec);
  const parsed = parseArgs(bin, command.spec, argv);
  setInvocation(command.spec.path, argv);
  // A command that changes something decides on what the site says now, never on a kept answer.
  if (command.spec.kind === "write" || command.spec.flags?.some((flag) => flag.name === "dry-run")) askFresh();
  return command.run(parsed);
}

export function groupHelp(bin: string, group: Group): Output {
  return {
    command: `${bin} ${group.name}`,
    summary: group.summary,
    subcommands: Object.fromEntries(Object.entries(group.subcommands).map(([name, cmd]) => [`${group.name} ${name}`, cmd.spec.summary])),
    // Every flag as well, so that the next call can be the command itself.
    usage: Object.values(group.subcommands).map((cmd) => fullUsage(bin, cmd.spec, ["dry-run", "diff", "script", "chrome"])),
    help: [`Run \`${bin} ${group.name} <subcommand> --help\` for what a flag takes and for examples`],
  };
}

/** One line per top-level command: its subcommands with what each needs, or their names alone. */
export const inBrief = (loaded: Command | Group, names = false): string =>
  isGroup(loaded) ? names ? Object.keys(loaded.subcommands).join(", ") : Object.entries(loaded.subcommands).map(([sub, cmd]) => `${shortUse(sub, cmd.spec)}${sub === loaded.fallback ? " (default)" : ""}`).join(", ") : loaded.spec.summary;

export async function runGroup(bin: string, group: Group, argv: string[]): Promise<Output> {
  const first = argv[0];
  const sub = first !== undefined ? group.subcommands[first] : undefined;
  if (sub) return runCommand(bin, sub, argv.slice(1));
  const fallback = group.fallback ? group.subcommands[group.fallback] : undefined;
  const firstIsFlag = first === undefined || first.startsWith("-");
  if (argv.includes("--help") && (firstIsFlag || !fallback)) return groupHelp(bin, group);
  if (fallback && firstIsFlag) return runCommand(bin, fallback, argv);
  if (fallback && (fallback.spec.positionals ?? []).length > 0) return runCommand(bin, fallback, argv);
  const names = Object.keys(group.subcommands).map((n) => `${group.name} ${n}`);
  usage(first === undefined ? `\`${group.name}\` needs a subcommand` : `\`${group.name}\` has no such subcommand: ${first}`, [
    `subcommands: ${names.join(", ")}`,
    ...Object.values(group.subcommands).map((cmd) => fullUsage(bin, cmd.spec, ["dry-run", "diff", "script", "chrome"])),
  ]);
}

export interface LeafCommand {
  /** Full path: "books view". */
  path: string;
  top: string;
  kind: CommandKind;
  spec: CommandSpec;
}

/** Every runnable command of a registry, loaded. Used by help, the skill generator and the checks. */
export async function leafCommands(registry: Registry): Promise<LeafCommand[]> {
  const leaves: LeafCommand[] = [];
  for (const [top, entry] of Object.entries(registry)) {
    const loaded = await entry.load();
    const commands = isGroup(loaded) ? Object.values(loaded.subcommands) : [loaded];
    for (const command of commands) {
      const writes = command.spec.flags?.some((flag) => flag.name === "dry-run") ?? false;
      leaves.push({ path: command.spec.path, top, kind: command.spec.kind ?? (writes ? "write" : entry.kind), spec: command.spec });
    }
  }
  return leaves;
}
