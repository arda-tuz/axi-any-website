import { usage } from "./errors.ts";

/** `list` splits its value on commas and may repeat; `repeat` may repeat and keeps each value whole. */
export type FlagType = "boolean" | "string" | "int" | "list" | "repeat";

export interface FlagSpec {
  /** Long name without the leading dashes. */
  name: string;
  short?: string;
  type: FlagType;
  desc: string;
  /** Placeholder shown in help, e.g. "<id>". */
  value?: string;
  choices?: readonly string[];
  /** Values that are accepted and dropped: the columns a list always shows, so naming them is not an error. */
  always?: readonly string[];
  default?: string | number | boolean;
  /** The command cannot run without it: its absence is a usage error, help says "(required)" and the usage line shows it. */
  required?: boolean;
}

export interface PositionalSpec {
  name: string;
  desc: string;
  required?: boolean;
  variadic?: boolean;
}

export type CommandKind = "read" | "write" | "setup";

export interface CommandSpec {
  /** Command path after the binary name, e.g. "books view". */
  path: string;
  summary: string;
  positionals?: PositionalSpec[];
  flags?: FlagSpec[];
  /** Two or three complete invocations, starting with the binary name. */
  examples: string[];
  notes?: string[];
  /** Names of flags that a call nearly always needs, though the parser lets it pass without (`--text`, where `--text-file` does too): help, map and skill show them like required ones. */
  needs?: string[];
  /** Old flag name (with dashes) -> a sentence pointing at its replacement. */
  renamed?: Record<string, string>;
  /** Overrides the kind of the registry entry for this one command (a write inside a read group). */
  kind?: CommandKind;
  /**
   * What the output of a read command is, in the terms of a browser. `list`: rows that can be opened; it prints `page` and
   * `open`. `item`: one opened thing; it prints `page` and `actions`. `{ none: <why> }`: neither (a file is saved, a number is
   * asked). `site-kit verify-nav` holds the recorded output of the tests against it.
   */
  screen?: "list" | "item" | { none: string };
  /** True for the placeholder commands a fresh scaffold ships with; `verify-parity --final` rejects them. */
  example?: boolean;
  /**
   * True for a command that always hands over to a browser (`defineHandOver` sets it): a
   * `needs-browser` row may name it, and the skills list it apart from the commands that do the thing.
   */
  handsOver?: boolean;
  /** What a command that hands over does itself first (`prepares` of `defineHandOver` sets it): `keeps the note as a draft`. */
  prepares?: string;
}

export type FlagValue = string | number | boolean | string[] | undefined;

export interface Parsed {
  flags: Record<string, FlagValue>;
  positionals: string[];
  /** True when the caller asked for JSON instead of TOON. */
  json: boolean;
}

/** Flags every command accepts. `--help` is handled before parsing. */
export const GLOBAL_FLAGS: FlagSpec[] = [
  { name: "json", type: "boolean", desc: "Print JSON instead of TOON" },
  { name: "fresh", type: "boolean", desc: "Ask the site again instead of using an answer this tool kept from a moment ago" },
];

/** The flag every write command gets from `defineWrite`. */
export const DRY_RUN_FLAG: FlagSpec = { name: "dry-run", type: "boolean", desc: "Show the target, the effect and the exact request; do not send it" };

function flagLabel(flag: FlagSpec): string {
  const names = flag.short ? `--${flag.name}, -${flag.short}` : `--${flag.name}`;
  if (flag.type === "boolean") return names;
  return `${names} ${flag.value ?? (flag.type === "int" ? "<n>" : "<value>")}`;
}

/** A flag as it is typed: `--title <text>`. */
export const flagUse = (flag: FlagSpec): string => (flag.type === "boolean" ? `--${flag.name}` : `--${flag.name} ${flag.value ?? (flag.type === "int" ? "<n>" : "<value>")}`);

export function usageLine(bin: string, spec: CommandSpec): string {
  const parts = [bin, spec.path];
  for (const p of spec.positionals ?? []) {
    const name = p.variadic ? `<${p.name}>...` : `<${p.name}>`;
    parts.push(p.required ? name : `[${name}]`);
  }
  const needed = (spec.flags ?? []).filter((f) => isNeeded(spec, f));
  for (const f of needed) parts.push(flagUse(f));
  if ((spec.flags ?? []).length > needed.length) parts.push("[flags]");
  return parts.filter(Boolean).join(" ");
}

/** Required, by the parser or by the command itself (`needs`). */
const isNeeded = (spec: CommandSpec, flag: FlagSpec): boolean => Boolean(flag.required || spec.needs?.includes(flag.name));

/** The usage with every flag of the command: enough to call it without asking for its help first. */
export function fullUsage(bin: string, spec: CommandSpec, leave: string[] = []): string {
  const flags = (spec.flags ?? []).filter((f) => !leave.includes(f.name)).map((f) => (isNeeded(spec, f) ? flagUse(f) : `[${flagUse(f)}]`));
  return [usageLine(bin, { ...spec, flags: [] }), ...flags].join(" ");
}

/** A command as a map shows it: its name and what it cannot do without, `comment <post>`. */
export function shortUse(name: string, spec: CommandSpec): string {
  const unknown = spec.needs?.find((flag) => !spec.flags?.some((f) => f.name === flag));
  if (unknown) throw new Error(`${spec.path}: needs names --${unknown}, which is no flag of it`);
  const needed = (spec.positionals ?? []).filter((p) => p.required).map((p) => `<${p.name}>`);
  return [name, ...needed, ...(spec.flags ?? []).filter((f) => isNeeded(spec, f)).map(flagUse)].join(" ");
}

/** Structured help for one command, generated from its declaration; rendered as TOON or JSON by the caller. */
export function helpFor(bin: string, spec: CommandSpec): Record<string, unknown> {
  const out: Record<string, unknown> = {
    command: `${bin} ${spec.path}`.trim(),
    summary: spec.summary,
    usage: usageLine(bin, spec),
  };
  if (spec.positionals?.length) {
    out.arguments = Object.fromEntries(spec.positionals.map((p) => [p.name, `${p.desc}${p.required ? " (required)" : ""}`]));
  }
  const flags = [...(spec.flags ?? []), ...GLOBAL_FLAGS];
  out.flags = Object.fromEntries(
    flags.map((f) => {
      const extras: string[] = [];
      if (f.required) extras.push("required");
      if (f.choices) extras.push(`one of: ${f.choices.join(", ")}`);
      if (f.default !== undefined) extras.push(`default: ${String(f.default)}`);
      return [flagLabel(f), extras.length ? `${f.desc} (${extras.join("; ")})` : f.desc];
    }),
  );
  if (spec.notes?.length) out.notes = spec.notes;
  out.examples = spec.examples;
  return out;
}

function unknownFlag(bin: string, spec: CommandSpec, token: string): never {
  const renamed = spec.renamed?.[token];
  if (renamed) usage(`flag ${token} is not valid for \`${spec.path}\``, [renamed, `usage: ${usageLine(bin, spec)}`]);
  const valid = [...(spec.flags ?? []), ...GLOBAL_FLAGS].map((f) => `--${f.name}`);
  usage(`unknown flag ${token} for \`${spec.path}\``, [
    `valid flags for \`${spec.path}\`: ${valid.join(", ")} (--help always allowed)`,
    `usage: ${usageLine(bin, spec)}`,
  ]);
}

function coerce(bin: string, spec: CommandSpec, flag: FlagSpec, raw: string): string | number {
  if (flag.type === "int") {
    if (!/^-?\d+$/.test(raw)) usage(`--${flag.name} expects a whole number, got "${raw}"`, [`usage: ${usageLine(bin, spec)}`]);
    return Number(raw);
  }
  if (flag.choices && !flag.choices.includes(raw) && !flag.always?.includes(raw)) {
    usage(`--${flag.name} must be one of: ${flag.choices.join(", ")}`, [
      ...(flag.always ? [`always shown: ${flag.always.join(", ")}`] : []),
      `usage: ${usageLine(bin, spec)}`,
    ]);
  }
  return raw;
}

/**
 * Strict parser: an unknown flag, a missing value, a bad number or an extra positional is a usage
 * error (exit 2) reported before any request is made.
 */
export function parseArgs(bin: string, spec: CommandSpec, argv: string[]): Parsed {
  const all = [...(spec.flags ?? []), ...GLOBAL_FLAGS];
  const byLong = new Map(all.map((f) => [f.name, f]));
  const byShort = new Map(all.filter((f) => f.short).map((f) => [f.short as string, f]));
  const flags: Record<string, FlagValue> = {};
  const positionals: string[] = [];
  let onlyPositionals = false;

  for (let i = 0; i < argv.length; i++) {
    const token = argv[i] as string;
    // A negative number is a value (`-3`), unless the command has a short flag of that name.
    if (onlyPositionals || token === "-" || !token.startsWith("-") || (/^-\d/.test(token) && !byShort.has(token.slice(1)))) {
      positionals.push(token);
      continue;
    }
    if (token === "--") {
      onlyPositionals = true;
      continue;
    }
    let flag: FlagSpec | undefined;
    let inline: string | undefined;
    if (token.startsWith("--")) {
      const eq = token.indexOf("=");
      const name = eq === -1 ? token.slice(2) : token.slice(2, eq);
      inline = eq === -1 ? undefined : token.slice(eq + 1);
      flag = byLong.get(name);
      if (!flag) unknownFlag(bin, spec, eq === -1 ? token : token.slice(0, eq));
    } else {
      flag = byShort.get(token.slice(1));
      if (!flag) unknownFlag(bin, spec, token);
    }
    if (flag.type === "boolean") {
      if (inline !== undefined) usage(`--${flag.name} takes no value`, [`usage: ${usageLine(bin, spec)}`]);
      flags[flag.name] = true;
      continue;
    }
    let raw = inline;
    if (raw === undefined) {
      const next = argv[i + 1];
      if (next === undefined) usage(`--${flag.name} needs a value`, [`usage: ${usageLine(bin, spec)}`]);
      raw = next;
      i++;
    }
    if (flag.type === "repeat") {
      flags[flag.name] = [...((flags[flag.name] as string[] | undefined) ?? []), raw];
    } else if (flag.type === "list") {
      const prev = (flags[flag.name] as string[] | undefined) ?? [];
      const items = raw
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean);
      const known = flag;
      flags[flag.name] = [...prev, ...items.map((item) => String(coerce(bin, spec, known, item)))];
    } else {
      flags[flag.name] = coerce(bin, spec, flag, raw);
    }
  }

  for (const f of all) {
    if (flags[f.name] === undefined && f.default !== undefined) flags[f.name] = f.default;
  }

  const absent = (spec.flags ?? []).filter((f) => f.required && flags[f.name] === undefined);
  const specs = spec.positionals ?? [];
  const required = specs.filter((p) => p.required).length;
  const variadic = specs.some((p) => p.variadic);
  if (positionals.length < required) {
    const missing = specs[positionals.length];
    usage(`missing <${missing?.name ?? "argument"}> for \`${spec.path}\``, [`usage: ${usageLine(bin, spec)}`]);
  }
  if (!variadic && positionals.length > specs.length) {
    usage(`\`${spec.path}\` takes ${specs.length === 0 ? "no arguments" : `at most ${specs.length} argument${specs.length === 1 ? "" : "s"}`}, got ${positionals.length}`, [
      `usage: ${usageLine(bin, spec)}`,
    ]);
  }
  if (absent.length) usage(`\`${spec.path}\` needs ${absent.map(flagUse).join(" and ")}`, [`usage: ${usageLine(bin, spec)}`, `Run \`${bin} ${spec.path} --help\``]);
  return { flags, positionals, json: flags.json === true };
}

export function flagString(parsed: Parsed, name: string): string | undefined {
  const v = parsed.flags[name];
  return typeof v === "string" ? v : undefined;
}

export function flagInt(parsed: Parsed, name: string): number | undefined {
  const v = parsed.flags[name];
  return typeof v === "number" ? v : undefined;
}

export function flagBool(parsed: Parsed, name: string): boolean {
  return parsed.flags[name] === true;
}

export function flagList(parsed: Parsed, name: string): string[] {
  const v = parsed.flags[name];
  return Array.isArray(v) ? v : [];
}

/** `--limit` and `--offset`, declared the same way in every list command. */
export function pagingFlags(defaultLimit: number): FlagSpec[] {
  return [
    { name: "limit", type: "int", desc: "How many rows to show", default: defaultLimit },
    { name: "offset", type: "int", desc: "How many rows to skip from the top", default: 0 },
  ];
}

/**
 * `--limit` and `--after`, for a list the site pages by a cursor (a token that means "the rows
 * below this one") instead of by a position. `cursorView()` prints the cursor of the next rows.
 */
export function cursorFlags(defaultLimit: number): FlagSpec[] {
  return [
    { name: "limit", type: "int", desc: "How many rows to show", default: defaultLimit },
    { name: "after", type: "string", value: "<cursor>", desc: "Show the rows below an earlier run's: the cursor its `help` gave" },
  ];
}

/** Read `--limit` / `--after`, refusing values that cannot be meant. */
export function cursorPaging(parsed: Parsed, max = 1000): { limit: number; after: string | undefined } {
  const limit = flagInt(parsed, "limit") ?? 0;
  if (limit < 1 || limit > max) usage(`--limit must be between 1 and ${max}`);
  const after = flagString(parsed, "after");
  if (after !== undefined && after.trim() === "") usage("--after needs the cursor an earlier run printed");
  return { limit, after };
}

/** Read `--limit` / `--offset`, refusing values that cannot be meant. */
export function paging(parsed: Parsed, max = 1000): { limit: number; offset: number } {
  const limit = flagInt(parsed, "limit") ?? 0;
  const offset = flagInt(parsed, "offset") ?? 0;
  if (limit < 1 || limit > max) usage(`--limit must be between 1 and ${max}`);
  if (offset < 0) usage("--offset cannot be negative");
  return { limit, offset };
}
