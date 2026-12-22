import { usage } from "./errors.ts";
import { BIN } from "./version.ts";

export type FlagType = "boolean" | "string" | "int" | "list";

export interface FlagSpec {
  /** Long name without the leading dashes. */
  name: string;
  short?: string;
  type: FlagType;
  desc: string;
  /** Placeholder shown in help, e.g. "<ref>". */
  value?: string;
  choices?: readonly string[];
  /** Values that are accepted and dropped: the columns a list always shows, so naming them is not an error. */
  always?: readonly string[];
  default?: string | number | boolean;
}

export interface PositionalSpec {
  name: string;
  desc: string;
  required?: boolean;
  variadic?: boolean;
}

export interface CommandSpec {
  /** Command path after the binary name, e.g. "resources download". */
  path: string;
  summary: string;
  positionals?: PositionalSpec[];
  flags?: FlagSpec[];
  examples: string[];
  notes?: string[];
  /** Old flag name (with dashes) -> hint pointing at its replacement. */
  renamed?: Record<string, string>;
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
  { name: "dir", type: "string", value: "<path>", desc: "Ledger root (default: $RECON_DIR, or ./.recon in the current directory)" },
];

function flagLabel(flag: FlagSpec): string {
  const names = flag.short ? `--${flag.name}, -${flag.short}` : `--${flag.name}`;
  if (flag.type === "boolean") return names;
  return `${names} ${flag.value ?? (flag.type === "int" ? "<n>" : "<value>")}`;
}

function usageLine(spec: CommandSpec): string {
  const parts = [BIN, spec.path];
  for (const p of spec.positionals ?? []) {
    const name = p.variadic ? `<${p.name}>...` : `<${p.name}>`;
    parts.push(p.required ? name : `[${name}]`);
  }
  if ((spec.flags ?? []).length > 0) parts.push("[flags]");
  return parts.filter(Boolean).join(" ");
}

/** Structured help for one command; rendered as TOON (or JSON) by the caller. */
export function helpFor(spec: CommandSpec): Record<string, unknown> {
  const out: Record<string, unknown> = {
    command: `${BIN} ${spec.path}`.trim(),
    summary: spec.summary,
    usage: usageLine(spec),
  };
  if (spec.positionals?.length) {
    out.arguments = Object.fromEntries(
      spec.positionals.map((p) => [p.name, `${p.desc}${p.required ? " (required)" : ""}`]),
    );
  }
  const flags = [...(spec.flags ?? []), ...GLOBAL_FLAGS];
  out.flags = Object.fromEntries(
    flags.map((f) => {
      const extras: string[] = [];
      if (f.choices) extras.push(`one of: ${f.choices.join(", ")}`);
      if (f.default !== undefined) extras.push(`default: ${String(f.default)}`);
      return [flagLabel(f), extras.length ? `${f.desc} (${extras.join("; ")})` : f.desc];
    }),
  );
  if (spec.notes?.length) out.notes = spec.notes;
  out.examples = spec.examples;
  return out;
}

function unknownFlag(spec: CommandSpec, token: string): never {
  const renamed = spec.renamed?.[token];
  if (renamed) usage(`flag ${token} is not valid for \`${spec.path}\``, [renamed]);
  const valid = [...(spec.flags ?? []), ...GLOBAL_FLAGS].map((f) => `--${f.name}`);
  usage(`unknown flag ${token} for \`${spec.path}\``, [
    `valid flags for \`${spec.path}\`: ${valid.join(", ")} (--help always allowed)`,
    `usage: ${usageLine(spec)}`,
  ]);
}

function coerce(spec: CommandSpec, flag: FlagSpec, raw: string): string | number {
  if (flag.type === "int") {
    if (!/^-?\d+$/.test(raw)) usage(`--${flag.name} expects a whole number, got "${raw}"`, [`usage: ${usageLine(spec)}`]);
    return Number(raw);
  }
  if (flag.choices && !flag.choices.includes(raw) && !flag.always?.includes(raw)) {
    usage(`--${flag.name} must be one of: ${flag.choices.join(", ")} (got "${raw}")`, [
      ...(flag.always ? [`always shown: ${flag.always.join(", ")}`] : []),
      `usage: ${usageLine(spec)}`,
    ]);
  }
  return raw;
}

/**
 * Strict parser: an unknown flag, a missing value, a bad number or an extra
 * positional is a usage error (exit 2) reported before any network call.
 */
export function parseArgs(spec: CommandSpec, argv: string[]): Parsed {
  const all = [...(spec.flags ?? []), ...GLOBAL_FLAGS];
  const byLong = new Map(all.map((f) => [f.name, f]));
  const byShort = new Map(all.filter((f) => f.short).map((f) => [f.short as string, f]));
  const flags: Record<string, FlagValue> = {};
  const positionals: string[] = [];
  let onlyPositionals = false;

  for (let i = 0; i < argv.length; i++) {
    const token = argv[i] as string;
    if (onlyPositionals || token === "-" || !token.startsWith("-")) {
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
      if (!flag) unknownFlag(spec, eq === -1 ? token : token.slice(0, eq));
    } else {
      flag = byShort.get(token.slice(1));
      if (!flag) unknownFlag(spec, token);
    }
    if (flag.type === "boolean") {
      if (inline !== undefined) usage(`--${flag.name} takes no value`, [`usage: ${usageLine(spec)}`]);
      flags[flag.name] = true;
      continue;
    }
    let raw = inline;
    if (raw === undefined) {
      const next = argv[i + 1];
      if (next === undefined) usage(`--${flag.name} needs a value`, [`usage: ${usageLine(spec)}`]);
      raw = next;
      i++;
    }
    if (flag.type === "list") {
      const prev = (flags[flag.name] as string[] | undefined) ?? [];
      const items = raw
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean);
      flags[flag.name] = [...prev, ...items.map((item) => String(coerce(spec, flag, item)))];
    } else {
      flags[flag.name] = coerce(spec, flag, raw);
    }
  }

  for (const f of all) {
    if (flags[f.name] === undefined && f.default !== undefined) flags[f.name] = f.default;
  }

  const specs = spec.positionals ?? [];
  const required = specs.filter((p) => p.required).length;
  const variadic = specs.some((p) => p.variadic);
  if (positionals.length < required) {
    const missing = specs[positionals.length];
    usage(`missing <${missing?.name ?? "argument"}> for \`${spec.path}\``, [`usage: ${usageLine(spec)}`]);
  }
  if (!variadic && positionals.length > specs.length) {
    usage(`unexpected argument "${positionals[specs.length]}" for \`${spec.path}\``, [`usage: ${usageLine(spec)}`]);
  }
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
