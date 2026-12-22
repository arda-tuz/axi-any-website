import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { decode } from "@toon-format/toon";
import { exec, type Result } from "axi-site-kit/testing";

/**
 * The kit's end-to-end suite works on ONE real product of the kit: a project that
 * `create-site-axi` wrote into a temp folder (01-scaffold.test.ts), installed and checked. Every
 * later test file drives that project's built CLI as a subprocess against its fake site, or runs
 * the checks on a copy of it with a defect planted.
 *
 * Nothing touches the real HOME: every subprocess gets a HOME and XDG folders of its own.
 */
export const KIT = resolve(import.meta.dirname, "..", "..");
/** The kit's version: the name of the tarball a scaffolded project vendors. */
export const KIT_VERSION = (JSON.parse(readFileSync(join(KIT, "packages", "site-kit", "package.json"), "utf8")) as { version: string }).version;
const CACHE = join(KIT, ".cache");
const POINTER = join(CACHE, "e2e-project.json");

export const SITE = { name: "bookshop", bin: "bookshop-axi", origin: "https://bookshop.example", files: "https://static.bookshop.example", errorCode: "BOOKSHOP_ERROR", changedCode: "BOOKSHOP_CHANGED" };

export interface Project {
  root: string;
  /** The HOME every tool run of this suite gets. */
  home: string;
}

/** The environment of every subprocess of the suite: an isolated HOME, and an npm cache that survives between runs. */
export function isolatedEnv(home: string): Record<string, string> {
  return {
    HOME: home,
    XDG_CONFIG_HOME: join(home, ".config"),
    XDG_CACHE_HOME: join(home, ".cache"),
    XDG_DATA_HOME: join(home, ".local", "share"),
    XDG_STATE_HOME: join(home, ".local", "state"),
    npm_config_cache: process.env.npm_config_cache ?? join(CACHE, "npm"),
    npm_config_update_notifier: "false",
    npm_config_fund: "false",
    npm_config_audit: "false",
    npm_config_prefer_offline: "true",
    NO_COLOR: "1",
  };
}

export function newProjectFolder(): Project {
  const base = mkdtempSync(join(tmpdir(), "site-kit-e2e-"));
  const home = join(base, "home");
  mkdirSync(home);
  return { root: join(base, "project"), home };
}

export function rememberProject(project: Project): void {
  mkdirSync(CACHE, { recursive: true });
  writeFileSync(POINTER, JSON.stringify(project));
}

export function theProject(): Project {
  if (!existsSync(POINTER)) throw new Error("no scaffolded project: run the whole suite with `npm test` (01-scaffold.test.ts creates it)");
  const project = JSON.parse(readFileSync(POINTER, "utf8")) as Project;
  if (!existsSync(join(project.root, "dist"))) throw new Error(`the scaffolded project at ${project.root} is not built: run the whole suite with \`npm test\``);
  return project;
}

export function forgetProject(): void {
  if (!existsSync(POINTER)) return;
  const project = JSON.parse(readFileSync(POINTER, "utf8")) as Project;
  rmSync(resolve(project.root, ".."), { recursive: true, force: true });
  rmSync(POINTER, { force: true });
}

type Harness = typeof import("../../template/test/e2e/harness.ts");
type BooksState = import("../../template/src/features/books/fake.ts").BooksState;
/** The project's world, with the example group's state at hand as `site` (what the fake bookshop holds). */
export type TestWorld = Awaited<ReturnType<Harness["openWorld"]>> & { site: BooksState };

/** The example feature group of the scaffolded project: its folder, relative to the project root. */
export const BOOKS = join("src", "features", "books");

/** A world of the project in `root`: its fake site and its built CLI. It writes the project's received-request log only when asked to. */
export async function openWorld(root: string = theProject().root, options: { log?: boolean } = {}): Promise<TestWorld> {
  const harness = (await import(pathToFileURL(join(root, "test", "e2e", "harness.ts")).href)) as Harness;
  const world = await harness.openWorld({ log: options.log ?? false });
  return { ...world, site: world.stateOf<BooksState>("books") };
}

export async function sessionOf(root: string = theProject().root): Promise<Harness["SESSION"]> {
  return ((await import(pathToFileURL(join(root, "test", "e2e", "harness.ts")).href)) as Harness).SESSION;
}

/** Run a tool in a project folder with the suite's isolated environment. */
export function runIn(project: Project, command: string, args: string[], env: Record<string, string> = {}): Promise<Result> {
  return exec(command, args, { cwd: project.root, env: { ...isolatedEnv(project.home), ...env } });
}

export const siteKit = (project: Project, args: string[]): Promise<Result> => runIn(project, process.execPath, [join(project.root, "node_modules", "axi-site-kit", "dist", "bin", "site-kit.js"), ...args]);

/**
 * A copy of the scaffolded project to plant a defect in. node_modules is shared through a link
 * (nothing in it is changed); everything else is copied, so the original stays as it was checked.
 */
export function copyOf(project: Project): Project {
  const base = mkdtempSync(join(tmpdir(), "site-kit-e2e-copy-"));
  const root = join(base, "project");
  cpSync(project.root, root, { recursive: true, filter: (source) => source !== join(project.root, "node_modules") });
  symlinkSync(join(project.root, "node_modules"), join(root, "node_modules"), "dir");
  return { root, home: project.home };
}

export const dropCopy = (copy: Project): void => rmSync(resolve(copy.root, ".."), { recursive: true, force: true });

export function edit(file: string, change: (text: string) => string): void {
  const before = readFileSync(file, "utf8");
  const after = change(before);
  if (after === before) throw new Error(`edit of ${file} changed nothing: the text it looks for is gone`);
  writeFileSync(file, after);
}

/** The problems a `site-kit` check printed, one per line, as plain text. */
export function problemsOf(result: Result): string {
  const out = decode(result.stdout) as { problems?: string[]; error?: string };
  return [...(out.problems ?? []), ...(out.error ? [out.error] : [])].join("\n");
}
