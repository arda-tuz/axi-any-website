import { helpFor, parseArgs, type CommandSpec, type Parsed } from "./args.ts";
import { usage } from "./errors.ts";
import { BIN } from "./version.ts";

export type Output = Record<string, unknown>;

export interface Command {
  spec: CommandSpec;
  /** A string is printed as it is (the shim's code); an object is rendered as TOON or JSON. */
  run: (parsed: Parsed) => Promise<Output | string>;
}

export interface Group {
  name: string;
  summary: string;
  subcommands: Record<string, Command>;
  /** Subcommand that runs when the first argument is not a subcommand name. */
  fallback?: string;
}

export const isGroup = (value: Command | Group): value is Group => "subcommands" in value;

export async function runCommand(command: Command, argv: string[]): Promise<Output | string> {
  if (argv.includes("--help")) return helpFor(command.spec);
  return command.run(parseArgs(command.spec, argv));
}

export function groupHelp(group: Group): Output {
  return {
    command: `${BIN} ${group.name}`,
    summary: group.summary,
    subcommands: Object.fromEntries(Object.entries(group.subcommands).map(([name, cmd]) => [`${group.name} ${name}`, cmd.spec.summary])),
    help: [`Run \`${BIN} ${group.name} <subcommand> --help\` for flags and examples`],
  };
}

export async function runGroup(group: Group, argv: string[]): Promise<Output | string> {
  const first = argv[0];
  const sub = first !== undefined ? group.subcommands[first] : undefined;
  if (sub) return runCommand(sub, argv.slice(1));
  const fallback = group.fallback ? group.subcommands[group.fallback] : undefined;
  const firstIsFlag = first === undefined || first.startsWith("-");
  if (argv.includes("--help") && (firstIsFlag || !fallback)) return groupHelp(group);
  if (fallback && firstIsFlag) return runCommand(fallback, argv);
  if (fallback && (fallback.spec.positionals ?? []).length > 0) return runCommand(fallback, argv);
  const names = Object.keys(group.subcommands).map((n) => `${group.name} ${n}`);
  usage(first === undefined ? `\`${group.name}\` needs a subcommand` : `unknown subcommand "${first}" for \`${group.name}\``, [
    `subcommands: ${names.join(", ")}`,
    `Run \`${BIN} ${group.name} --help\``,
  ]);
}
