import { encode } from "@toon-format/toon";
import { runAxiCli } from "axi-sdk-js";
import { isGroup, runCommand, runGroup, type Command, type Group, type Output, type Registry } from "./command.ts";
import { exitCodeFor, isAxiError, KitError, retryHint, ImpossibleOutput } from "./errors.ts";
import { commandGroups, commandMap, featureHomes, featureRegistry, findFeatures, loadAllApis, loadCommands } from "./features.ts";
import { isAuthRequired, isSessionLost, type Api } from "./http.ts";
import { askFresh, getInvocation, setSite } from "./invocation.ts";
import { loginHelp } from "./site.ts";
import { restamp } from "./snapshot.ts";
import { readSession, tilde } from "./state.ts";
import { saveTrail } from "./trail.ts";
import { readsLine } from "./write.ts";

export interface CliOptions<Id extends string = string> {
  api: Api<Id>;
  /**
   * The folder of the feature groups, next to the module that calls `runCli`:
   * `new URL("./features/", import.meta.url)`. Each subfolder is one top-level command, found by
   * scanning the folder; nothing lists them by hand. See features.ts.
   */
  features?: string | URL;
  /** Commands registered by hand, besides the feature groups. The kit adds `auth`, `config`, `api`, `coverage`, `doctor`, `discover`, `setup` and `update`. */
  registry?: Registry;
  /**
   * The site's part of the no-argument view for a signed-in user: live content first (what is
   * new, what is there), then `help` with next steps. Each feature group may add its part with a
   * `home` module; all parts are fetched in parallel and merged in this order: the site's, then
   * the groups' by name (`help` lists are joined, the groups' lines first). It is only called when
   * a session is stored; a session the site no longer accepts is reported as expired instead of failing.
   */
  home: () => Promise<Output>;
}

/** The kit's own commands, each loaded only when it runs. A site may replace one by registering the same name. */
export function builtins<Id extends string>(api: Api<Id>): Registry {
  const bin = api.site.bin;
  const all: Registry = {
    auth: {
      kind: "setup",
      summary: ["Check the session, take it from a browser, import it from a file", ...(api.site.without?.includes("auth login") ? [] : ["sign in"]), ...(api.site.without?.includes("auth logout") ? [] : ["sign out"])].join(", "),
      load: async () => (await import("./commands/auth.ts")).authGroup(api),
    },
    config: { kind: "setup", summary: "Show and save settings (default targets, concurrency) and where the files are", load: async () => (await import("./commands/config.ts")).configGroup(api) },
    api: { kind: "write", summary: `Call any declared operation of ${api.site.name} directly; \`${bin} api --list\` shows them`, load: async () => (await import("./commands/api.ts")).apiCommand(api) },
    coverage: { kind: "read", summary: `What of ${api.site.name} this tool covers, what needs a browser and what needs another role (no request is sent)`, load: async () => (await import("./commands/coverage.ts")).coverageCommand(api) },
    doctor: { kind: "setup", summary: `On-demand check that ${api.site.name} still matches this tool; never runs by itself`, load: async () => (await import("./commands/doctor.ts")).doctorCommand(api) },
    discover: { kind: "setup", summary: `Compare the site's live API surface with the recorded baseline; for the maintain flow`, load: async () => (await import("./commands/discover.ts")).discoverCommand(api) },
    setup: { kind: "setup", summary: "Install the command and its two agent skills", load: async () => (await import("./commands/setup.ts")).setupGroup(api) },
    update: { kind: "setup", summary: "How to update this locally built tool", load: async () => (await import("./commands/setup.ts")).updateCommand(api) },
  };
  if (api.site.sessionless) delete all.auth;
  return all;
}

/** The site's commands first, then the kit's; a site command of the same name wins. */
export function fullRegistry<Id extends string>(api: Api<Id>, registry: Registry): Registry {
  const all: Registry = { ...registry };
  for (const [name, entry] of Object.entries(builtins(api))) if (!(name in all)) all[name] = entry;
  return all;
}

export function topLevelHelp<Id extends string>(api: Api<Id>, registry: Registry): Output {
  const bin = api.site.bin;
  const section = (kind: string): Record<string, string> =>
    Object.fromEntries(
      Object.entries(registry)
        .filter(([, e]) => e.kind === kind)
        .map(([name, e]) => [name, e.summary]),
    );
  const out: Output = { usage: `${bin} <command> [args] [flags]`, description: api.site.description };
  for (const kind of ["read", "write", "setup"]) {
    const commands = section(kind);
    if (Object.keys(commands).length) out[kind] = commands;
  }
  out.global_flags = { "--json": "JSON instead of TOON", "--fresh": "Ask the site again instead of using an answer this tool kept from a moment ago", "--help": "Help for the command", "--version, -v": "Print the version" };
  out.help = [`Run \`${bin}\` with no arguments for the live home view`, `Run \`${bin} <command> --help\` for flags and examples`];
  return out;
}

/** Builtins that work on every operation of the site: all groups' `api` modules are loaded before they run. */
const WHOLE_API = ["api", "doctor", "discover"];
/** Builtins whose whole point is what the site says now: they never answer from the tool's own cache. */
const ALWAYS_FRESH = ["auth", "api", "doctor", "discover"];

/**
 * A view built from an answer the tool had kept says so, also when it shows no `as_of` of its own.
 * A command stamps its view when it builds it, which may be before every answer is in, so the stamp
 * is made again here.
 */
function withAge(out: Output): Output {
  const stamp = restamp(out.as_of);
  return stamp === undefined || stamp === out.as_of ? out : { ...out, as_of: stamp };
}

/**
 * The target of a write in the words of the site's hook (`describeTarget`): a course number next to
 * a class id, a title next to a post number. Naming never fails a command, and the reads it takes in
 * a dry run are counted like the plan's own.
 */
async function withTarget<Id extends string>(api: Api<Id>, out: Output): Promise<Output> {
  const describe = api.site.hooks.describeTarget;
  if (!describe || typeof out.target !== "string") return out;
  const dryRun = out.dry_run !== undefined;
  let target: string;
  try {
    target = await describe(out.target, { dryRun });
  } catch {
    return out;
  }
  const named: Output = { ...out, target };
  if (!dryRun) return named;
  const reads = api.client().sent.reads;
  if (!reads) return named;
  const { dry_run, read_first, ...rest } = named;
  void read_first;
  return { dry_run, read_first: readsLine(reads), ...rest };
}

/** The command of this run as it can be typed again; `--json` and `--fresh` say nothing about which list it was. */
const commandLine = (bin: string, { command, argv }: { command: string; argv: string[] }): string =>
  [bin, command, ...argv.filter((word) => word !== "--json" && word !== "--fresh").map((word) => (/^[\w.:=+/@%,-]+$/.test(word) ? word : `'${word.replace(/'/g, "'\\''")}'`))].join(" ");

export async function runCli<Id extends string>(options: CliOptions<Id>, argv: string[] = process.argv.slice(2)): Promise<void> {
  const { api } = options;
  // `<PREFIX>_FRESH=1` is `--fresh` for a caller that cannot change the arguments (a live check must reach the site).
  if (argv.includes("--fresh") || process.env[`${api.site.envPrefix}_FRESH`] === "1") askFresh();
  // The home view takes the two global flags and nothing else: `<bin> --fresh`, `<bin> --json`, or both.
  const homeFlags = argv.length > 0 && argv.every((arg) => arg === "--json" || arg === "--fresh");
  if (homeFlags && !argv.includes("--json")) argv = [];
  const site = api.site;
  setSite(site);
  const features = findFeatures(site, options.features);
  const groups = commandGroups(features);
  // Name -> loader. A hand-registered command wins over a group, a group or a registered command over a builtin.
  const loaders = new Map<string, () => Promise<Command | Group>>();
  for (const [name, entry] of Object.entries(builtins(api))) {
    loaders.set(name, async () => {
      if (ALWAYS_FRESH.includes(name)) askFresh();
      if (WHOLE_API.includes(name)) await loadAllApis(features);
      return entry.load();
    });
  }
  for (const group of groups) loaders.set(group, () => loadCommands(features, group));
  for (const [name, entry] of Object.entries(options.registry ?? {})) loaders.set(name, entry.load);
  const json = argv.includes("--json");
  const render = (out: Output): Output | string => (json ? JSON.stringify(out, null, 2) : out);

  const home = async (): Promise<Output> => {
    const session = readSession(site);
    if (!session) return { session: "not signed in", help: loginHelp(site) };
    try {
      // The requests first: the map is made while they are under way.
      // A group whose own connection is gone says so in its place; the rest of the view stands.
      const cut = (error: unknown): Output => {
        if (!isAxiError(error) || !isAuthRequired(error) || isSessionLost(site, error)) throw error;
        return { not_shown: error.message, help: error.suggestions };
      };
      const asked = Promise.all([options.home(), ...featureHomes(features).map((part) => part().catch(cut))]);
      asked.catch(() => undefined);
      const map = await commandMap(features);
      const [own, ...parts] = await asked;
      const out: Output = { ...own };
      const help: unknown[] = [];
      for (const part of parts) {
        const { help: lines, not_shown: gone, ...rest } = part;
        Object.assign(out, rest);
        if (gone !== undefined && !String(out.not_shown ?? "").includes(String(gone))) out.not_shown = [out.not_shown, gone].filter(Boolean).join("; ");
        if (Array.isArray(lines)) help.push(...lines);
      }
      const ownHelp = Array.isArray(out.help) ? (out.help as unknown[]) : [];
      delete out.help;
      if (Object.keys(map).length) out.commands = map;
      if (help.length || ownHelp.length) out.help = [...new Set([...help, ...ownHelp])];
      return withAge(out);
    } catch (error) {
      if (isAuthRequired(error)) return { session: "expired", user: session.user?.name ?? "unknown", help: loginHelp(site) };
      throw error;
    }
  };

  const commands = Object.fromEntries(
    [...loaders].map(([name, load]) => [
      name,
      async (args: string[]): Promise<Output | string> => {
        const target = await load();
        try {
          const out = withAge(await withTarget(api, isGroup(target) ? await runGroup(site.bin, target, args) : await runCommand(site.bin, target, args)));
          const ran = getInvocation();
          if (ran) saveTrail(site, commandLine(site.bin, ran), out);
          return render(out);
        } catch (error) {
          if (error instanceof KitError && error.fields?.target !== undefined) error.fields = await withTarget(api, error.fields);
          throw error;
        }
      },
    ]),
  );

  const errorOutput = (body: Output): string => `${json ? JSON.stringify(body, null, 2) : encode(body)}\n`;

  const formatError = (error: unknown): { output: string; exitCode: number } => {
    if (isAxiError(error)) {
      const extra = error instanceof KitError ? error : undefined;
      const body: Output = { error: error.message, code: error.code, retry: extra?.retry ?? retryHint(error.code), ...extra?.fields };
      if (error.suggestions.length) body.help = error.suggestions;
      return { output: errorOutput(body), exitCode: exitCodeFor(error.code) };
    }
    if (error instanceof ImpossibleOutput) {
      // Nothing is printed rather than something that cannot be true.
      return {
        output: errorOutput({
          error: `${site.name} answered something this command cannot show truthfully: ${error.message}`,
          code: site.changedCode,
          retry: retryHint(site.changedCode),
          help: ["Nothing was printed, because the numbers do not add up: a field of the answer was probably renamed or removed", `Load the \`${site.maintainSkill}\` skill to repair the tool`],
        }),
        exitCode: 1,
      };
    }
    // Whatever a dependency or a bug threw goes to stderr for a person; stdout gets a fixed sentence.
    process.stderr.write(`${error instanceof Error ? (error.stack ?? error.message) : String(error)}\n`);
    return {
      output: errorOutput({
        error: `internal error: a bug in ${site.bin}, not a problem of ${site.name}`,
        code: "INTERNAL_ERROR",
        retry: retryHint("INTERNAL_ERROR"),
        help: [`The details are on stderr`, `Load the \`${site.maintainSkill}\` skill to repair the tool`],
      }),
      exitCode: 1,
    };
  };

  // `<bin> --json` (the home view as JSON) is the one flag-first form accepted. The SDK writes its
  // `bin` / `description` header as TOON above a home view it gets as text, which no JSON reader
  // accepts, so this one view is written here, with the same two members inside the JSON document.
  if (homeFlags && json) {
    try {
      const out = { bin: tilde(process.argv[1] ?? site.bin), description: site.description, ...(await home()) };
      process.stdout.write(`${JSON.stringify(out, null, 2)}\n`);
    } catch (error) {
      const failed = formatError(error);
      process.stdout.write(failed.output);
      process.exitCode = failed.exitCode;
    }
    return;
  }

  // The top-level help needs every command's summary, so it is the one view that loads every group.
  let help = "";
  if (argv.length === 1 && argv[0] === "--help") {
    try {
      help = `${encode(topLevelHelp(api, fullRegistry(api, { ...(await featureRegistry(features)), ...options.registry })))}\n`;
    } catch (error) {
      const failed = formatError(error);
      process.stdout.write(failed.output);
      process.exitCode = failed.exitCode;
      return;
    }
  }

  // The way to the right command goes into the answer to a wrong one.
  const word = argv[0];
  const map = word !== undefined && !word.startsWith("-") && !loaders.has(word) ? await commandMap(features) : {};

  await runAxiCli({
    description: site.description,
    version: site.version,
    argv,
    topLevelHelp: help,
    commands,
    home,
    renderUnknownCommand: (word) =>
      errorOutput({ error: `unknown command: ${word}`, code: "VALIDATION_ERROR", retry: retryHint("VALIDATION_ERROR"), ...(Object.keys(map).length ? { commands: map } : {}), help: [`commands: ${[...new Set([...Object.keys(options.registry ?? {}), ...groups, ...loaders.keys()])].join(", ")}`, `Run \`${site.bin} --help\``] }),
    formatError,
  });
}
