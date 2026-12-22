import { homedir } from "node:os";
import { encode } from "@toon-format/toon";
import { runAxiCli } from "axi-sdk-js";
import { isGroup, runCommand, runGroup, type Output } from "./command.ts";
import { isAxiError } from "./errors.ts";
import { REGISTRY } from "./registry.ts";
import { BIN, VERSION } from "./version.ts";

export const DESCRIPTION = "Capture a web page's own API calls with an in-page shim, keep them raw in a local per-site ledger, and analyse endpoints, parameters, auth and noise";

export function topLevelHelp(): Output {
  const section = (kind: string): Record<string, string> =>
    Object.fromEntries(
      Object.entries(REGISTRY)
        .filter(([, e]) => e.kind === kind)
        .map(([name, e]) => [name, e.summary]),
    );
  return {
    usage: `${BIN} <command> [args] [flags]`,
    description: DESCRIPTION,
    capture: section("capture"),
    read: section("read"),
    analyse: section("analyse"),
    export: section("export"),
    global_flags: {
      "--dir <path>": "Ledger root (default: ./.recon, or $RECON_DIR)",
      "--json": "JSON instead of TOON",
      "--help": "Help for the command",
      "--version, -v": "Print the version",
    },
    help: [`Run \`${BIN}\` with no arguments for the sites in the ledger`, `Run \`${BIN} <command> --help\` for flags and examples`],
  };
}

/** The value of `--dir` in an argument list, for the home view, which has no command spec to parse it. */
function dirOf(argv: string[]): string | undefined {
  const i = argv.indexOf("--dir");
  if (i >= 0) return argv[i + 1];
  const inline = argv.find((a) => a.startsWith("--dir="));
  return inline?.slice("--dir=".length);
}

export async function main(argv: string[] = process.argv.slice(2)): Promise<void> {
  const json = argv.includes("--json");
  const render = (out: Output | string): Output | string => (json && typeof out !== "string" ? JSON.stringify(out, null, 2) : out);

  const commands = Object.fromEntries(
    Object.entries(REGISTRY).map(([name, entry]) => [
      name,
      async (args: string[]): Promise<Output | string> => {
        const target = await entry.load();
        return render(isGroup(target) ? await runGroup(target, args) : await runCommand(target, args));
      },
    ]),
  );

  const errorOutput = (message: string, code: string, help: string[]): string => {
    const body: Output = { error: message, code, ...(help.length ? { help } : {}) };
    return `${json ? JSON.stringify(body, null, 2) : encode(body)}\n`;
  };

  const formatError = (error: unknown): { output: string; exitCode: number } => {
    if (isAxiError(error)) {
      return { output: errorOutput(error.message, error.code, error.suggestions), exitCode: error.code === "VALIDATION_ERROR" ? 2 : 1 };
    }
    const message = error instanceof Error ? error.message : String(error);
    return { output: errorOutput(`internal error: ${message}`, "INTERNAL_ERROR", [`This is a bug in ${BIN}, not a problem with the capture`]), exitCode: 1 };
  };

  // The home view takes only global flags. The SDK treats a leading flag as an unknown command, and it
  // writes its `bin` / `description` header in TOON above a home view, which no JSON reader accepts,
  // so a flags-only invocation is answered here, with the same two fields in either format.
  const flagsOnly = argv.length > 0 && argv.every((a, i) => a === "--json" || a === "--dir" || a.startsWith("--dir=") || argv[i - 1] === "--dir");
  if (flagsOnly) {
    try {
      const { home } = await import("./commands/home.ts");
      const path = process.argv[1] ?? "";
      const bin = path === homedir() || path.startsWith(`${homedir()}/`) ? `~${path.slice(homedir().length)}` : path;
      const body = { bin, description: DESCRIPTION, ...home(dirOf(argv)) };
      process.stdout.write(`${json ? JSON.stringify(body, null, 2) : encode(body)}\n`);
    } catch (error) {
      const failed = formatError(error);
      process.stdout.write(failed.output);
      process.exitCode = failed.exitCode;
    }
    return;
  }

  await runAxiCli({
    description: DESCRIPTION,
    version: VERSION,
    argv,
    topLevelHelp: `${encode(topLevelHelp())}\n`,
    commands,
    home: async () => render((await import("./commands/home.ts")).home(undefined)),
    renderUnknownCommand: (command) => errorOutput(`unknown command "${command}"`, "VALIDATION_ERROR", [`commands: ${Object.keys(REGISTRY).join(", ")}`, `Run \`${BIN} --help\``]),
    formatError,
  });
}
