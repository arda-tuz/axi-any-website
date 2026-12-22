import { execFile } from "node:child_process";
import { chmodSync, existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join, relative, resolve } from "node:path";
import { encode } from "@toon-format/toon";

/**
 * create-site-axi: copy the template, fill in the site, vendor the axi-site-kit package the
 * project is built with, install, and generate what is generated (both skills, the contracts).
 * The result builds and passes `npm run check` before a single line of it is edited.
 */
const KIT = resolve(import.meta.dirname, "..");
const TEMPLATE = join(KIT, "template");
const PACKAGE = join(KIT, "packages", "site-kit");

const FLAGS = ["--url", "--out", "--name", "--no-install", "--help"];
const USAGE = "create-site-axi <site-name> --url <origin> --out <dir> [--name <display name>] [--no-install]";

class UsageError extends Error {
  readonly help: string[];
  constructor(message: string, help: string[] = []) {
    super(message);
    this.help = help;
  }
}

class StepError extends Error {
  readonly help: string[];
  constructor(message: string, help: string[] = []) {
    super(message);
    this.help = help;
  }
}

interface Options {
  site: string;
  bin: string;
  name: string;
  /** Where the display name came from: `--name`, the site's address, or (an address without a name) the command name. */
  nameFrom: "flag" | "address" | "command";
  origin: string;
  out: string;
  install: boolean;
}

const words = (text: string): string => text.split("-").filter(Boolean).map((word) => word.charAt(0).toUpperCase() + word.slice(1)).join(" ");

/**
 * The site's name as its address spells it: the label people know it by (`bookshop.example` gives
 * "Bookshop", `app.blue-sky.co.uk` gives "Blue Sky"). The command name is often an abbreviation
 * (`bs`), so it is only the last resort. Undefined for an address without such a label (an IP, `localhost`).
 */
function nameFromAddress(origin: string): string | undefined {
  const host = new URL(origin).hostname;
  if (/^[\d.]+$/.test(host) || host.includes(":") || !host.includes(".")) return undefined;
  const labels = host.split(".");
  labels.pop();
  if (labels.length > 1 && ["co", "com", "org", "net", "ac", "gov", "edu"].includes(labels.at(-1) as string)) labels.pop();
  const label = labels.at(-1);
  return label && /^[a-z0-9-]+$/.test(label) && !/^\d+$/.test(label) ? words(label) : undefined;
}

function parse(argv: string[]): Options | "help" {
  const positionals: string[] = [];
  const values: Record<string, string> = {};
  let install = true;
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i] as string;
    if (arg === "--help") return "help";
    if (arg === "--no-install") install = false;
    else if (arg === "--url" || arg === "--out" || arg === "--name") {
      const value = argv[++i];
      if (value === undefined || value.startsWith("--")) throw new UsageError(`${arg} needs a value`, [`usage: ${USAGE}`]);
      values[arg] = value;
    } else if (arg.startsWith("-")) throw new UsageError(`unknown flag ${arg.split("=")[0]}`, [`valid flags: ${FLAGS.join(", ")}`, `usage: ${USAGE}`]);
    else positionals.push(arg);
  }
  const site = positionals[0];
  if (!site || positionals.length > 1) throw new UsageError("give exactly one site name", [`usage: ${USAGE}`]);
  if (!/^[a-z][a-z0-9]*(-[a-z0-9]+)*$/.test(site)) throw new UsageError("the site name must be lower-case letters, digits and single dashes, starting with a letter", ["example: create-site-axi bookshop --url https://bookshop.example --out ./bookshop-axi"]);
  if (!values["--url"]) throw new UsageError("--url <origin> is required", [`usage: ${USAGE}`]);
  if (!values["--out"]) throw new UsageError("--out <dir> is required", [`usage: ${USAGE}`]);
  let origin: string;
  try {
    const url = new URL(values["--url"]);
    if (url.protocol !== "https:" && url.protocol !== "http:") throw new Error("scheme");
    origin = url.origin;
  } catch {
    throw new UsageError("--url must be the site's origin, like https://bookshop.example");
  }
  const base = site.replace(/-axi$/, "");
  const fromAddress = nameFromAddress(origin);
  const name = values["--name"] ?? fromAddress ?? words(base);
  if (/[`"\\\n]/.test(name)) throw new UsageError("--name may not contain quotes, backticks, backslashes or line breaks");
  return { site: base, bin: `${base}-axi`, name, nameFrom: values["--name"] !== undefined ? "flag" : fromAddress ? "address" : "command", origin, out: resolve(values["--out"]), install };
}

function run(command: string, args: string[], cwd: string): Promise<{ code: number; output: string }> {
  return new Promise((done) => {
    execFile(command, args, { cwd, maxBuffer: 32 * 1024 * 1024 }, (error, stdout, stderr) => {
      const code = error ? (typeof error.code === "number" ? error.code : 1) : 0;
      done({ code, output: `${stdout}${stderr}` });
    });
  });
}

async function step(what: string, command: string, args: string[], cwd: string, help: string[] = []): Promise<string> {
  const result = await run(command, args, cwd);
  if (result.code !== 0) {
    process.stderr.write(result.output);
    throw new StepError(`${what} failed (the output of \`${command} ${args.join(" ")}\` is on stderr)`, help);
  }
  return result.output;
}

function walk(dir: string, into: string[] = []): string[] {
  for (const name of readdirSync(dir).sort()) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) walk(path, into);
    else into.push(path);
  }
  return into;
}

/** `lstat`, so a link whose target is gone still counts as "something is there". */
function present(path: string): boolean {
  try {
    lstatSync(path);
    return true;
  } catch {
    return false;
  }
}

/**
 * Everything on this machine that a tool named `bin` would share with a tool that already has
 * that name: its state folder (session, saved settings), its command, its skill folders.
 */
export function nameInUse(bin: string): string[] {
  const home = homedir();
  const found: string[] = [];
  // A second checkout of one tool is possible on purpose: with <PREFIX>_HOME set, it has its own state folder.
  const own = process.env[homeVariable(bin)];
  const state = own || join(process.env.XDG_CONFIG_HOME || join(home, ".config"), bin);
  if (present(state)) found.push(`state folder ${state}`);
  if (own) return found;
  const dirs = [join(home, ".local", "bin"), ...(process.env.PATH ?? "").split(":").filter(Boolean)];
  for (const dir of [...new Set(dirs)]) if (present(join(dir, bin))) found.push(`installed command ${join(dir, bin)}`);
  for (const store of [join(home, ".agents", "skills"), join(home, ".claude", "skills")]) {
    for (const name of [bin, `${bin}-maintain`]) if (present(join(store, name))) found.push(`skill folder ${join(store, name)}`);
  }
  return found;
}

/** The environment variable that moves a tool's state folder: `<PREFIX>_HOME`. */
export const homeVariable = (bin: string): string => `${bin.toUpperCase().replace(/[^A-Z0-9]+/g, "_")}_HOME`;

export async function create(options: Options): Promise<Record<string, unknown>> {
  const { out } = options;
  const taken = nameInUse(options.bin);
  if (taken.length) {
    throw new UsageError(`the command name ${options.bin} is already in use on this machine: ${taken.join("; ")}`, [
      "A project with this name would share that tool's session and saved settings, and its install would take over that tool's links",
      `Choose another site name (for example \`${options.site}-web\`, which gives the command ${options.site}-web-axi); nothing was written`,
      `For a second checkout of the same tool, set ${homeVariable(options.bin)}=<another folder> when you scaffold and when you run it: that checkout then keeps its own session and settings there`,
    ]);
  }
  if (existsSync(out) && readdirSync(out).length > 0) throw new UsageError("the --out folder exists and is not empty", ["Give a folder that does not exist yet; nothing is ever overwritten"]);
  if (!existsSync(join(KIT, "node_modules", "typescript"))) throw new StepError("the kit's own dependencies are not installed", [`Run \`npm install\` in ${KIT}`]);

  const kitVersion = (JSON.parse(readFileSync(join(PACKAGE, "package.json"), "utf8")) as { version: string }).version;
  const fill: Record<string, string> = {
    __BIN__: options.bin,
    __SITE__: options.site,
    __SITE_NAME__: options.name,
    __ORIGIN__: options.origin,
    __KIT_VERSION__: kitVersion,
    __ENV__: options.bin.toUpperCase().replace(/[^A-Z0-9]+/g, "_"),
    __TODAY__: new Date().toISOString().slice(0, 10),
  };
  const apply = (text: string): string => text.replace(/__(?:BIN|SITE|SITE_NAME|ORIGIN|KIT_VERSION|ENV|TODAY)__/g, (token) => fill[token] as string);

  // 1. The template, with the site filled in.
  mkdirSync(out, { recursive: true });
  const written: string[] = [];
  for (const source of walk(TEMPLATE)) {
    const target = join(out, apply(relative(TEMPLATE, source)).replace(/(^|\/)_gitignore$/, "$1.gitignore"));
    mkdirSync(dirname(target), { recursive: true });
    writeFileSync(target, apply(readFileSync(source, "utf8")));
    written.push(relative(out, target));
  }
  chmodSync(join(out, "bin", `${options.bin}.ts`), 0o755);

  // 2. The kit package this project is built with, as a file in the project: a fix in the kit
  //    reaches the project by replacing this file with a newer one and bumping the dependency.
  await step("building axi-site-kit", "npm", ["run", "build", "-w", "axi-site-kit"], KIT);
  const vendor = join(out, "vendor");
  mkdirSync(vendor);
  await step("packing axi-site-kit", "npm", ["pack", "--pack-destination", vendor], PACKAGE);
  const tarball = `axi-site-kit-${kitVersion}.tgz`;
  if (!existsSync(join(vendor, tarball))) throw new StepError(`npm pack did not write vendor/${tarball}`);

  const done: Record<string, unknown> = {
    created: out,
    site: options.nameFrom === "flag" ? options.name : `${options.name} (read from the ${options.nameFrom === "address" ? "address" : "command name"}; scaffold again with --name "<Site name>" if people write it differently)`,
    origin: options.origin,
    command: options.bin,
    kit: `axi-site-kit ${kitVersion} (vendor/${tarball})`,
    files: written.length + 1,
  };
  if (!options.install) {
    done.next = ["npm install", "npm run build:skills && npm run baseline", "npm run check"];
    done.help = [`Run the steps of \`next\` in ${out}; --no-install skipped them`];
    return done;
  }

  // 3. Install, then generate what is generated.
  await step("npm install", "npm", ["install", "--no-audit", "--no-fund"], out, ["Check the network, then run `npm install` in the new folder"]);
  const siteKit = join(out, "node_modules", "axi-site-kit", "dist", "bin", "site-kit.js");
  await step("generating the skills", process.execPath, [siteKit, "skill"], out);
  await step("building the response contracts", process.execPath, [siteKit, "baseline"], out);
  done.generated = [`skills/${options.bin}/SKILL.md`, `skills/${options.bin}-maintain/SKILL.md`, "contract/baseline.json (operation contracts)"];
  done.help = [`Run \`npm run check\` in ${out}: it is green on the example`, "Read PROGRESS.md there: it lists the phases from this example to the real tool"];
  return done;
}

export async function main(argv: string[] = process.argv.slice(2)): Promise<void> {
  const print = (body: Record<string, unknown>): void => void process.stdout.write(`${encode(body)}\n`);
  let partial: string | undefined;
  try {
    const options = parse(argv);
    if (options === "help") {
      print({
        usage: USAGE,
        description: "Write a complete, building, passing site CLI project from the kit's template",
        flags: {
          "--url <origin>": "The site's origin, like https://bookshop.example (required)",
          "--out <dir>": "Folder to create; it must not exist or must be empty (required)",
          "--name <display name>": "The site's name as people write it, for every text of the project (default: read from the address, bookshop.example gives Bookshop)",
          "--no-install": "Write the files and the vendored kit only; skip npm install and the generated files",
        },
        examples: ["create-site-axi bookshop --url https://bookshop.example --out ./bookshop-axi", 'create-site-axi bb --url https://blue-books.example --name "Blue Books" --out ./bb-axi'],
      });
      return;
    }
    partial = existsSync(options.out) ? undefined : options.out;
    print(await create(options));
  } catch (error) {
    if (error instanceof UsageError) {
      print({ error: error.message, code: "VALIDATION_ERROR", ...(error.help.length ? { help: error.help } : {}) });
      process.exitCode = 2;
    } else if (error instanceof StepError) {
      // A project that was only half made is worse than none: remove what this run created.
      if (partial) rmSync(partial, { recursive: true, force: true });
      print({ error: error.message, code: "IO_ERROR", ...(partial ? { removed: partial } : {}), ...(error.help.length ? { help: error.help } : {}) });
      process.exitCode = 1;
    } else throw error;
  }
}
