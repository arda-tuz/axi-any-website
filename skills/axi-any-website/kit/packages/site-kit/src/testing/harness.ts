import { spawn } from "node:child_process";
import { appendFileSync, existsSync, mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, relative, resolve, sep } from "node:path";
import { pathToFileURL } from "node:url";
import { FEATURES, groupDir, groupNames, receivedDir } from "../layout.ts";
import { startFake, type Fake } from "./fake.ts";

export interface Result {
  stdout: string;
  stderr: string;
  code: number;
  /** stdout parsed as JSON (run the command with --json). */
  json: () => Record<string, any>;
}

export interface RunOptions {
  stdin?: string;
  env?: Record<string, string>;
  cwd?: string;
}

/** Run a command the way an agent does: as a child process, reading stdout and the exit code. */
export function exec(command: string, args: string[], options: RunOptions = {}): Promise<Result> {
  return new Promise((resolve, reject) => {
    const env: NodeJS.ProcessEnv = { ...process.env, ...options.env };
    // Set by `node --test` for its own children; a test runner started by the command under test must not inherit it.
    delete env.NODE_TEST_CONTEXT;
    const child = spawn(command, args, { cwd: options.cwd, env, stdio: ["pipe", "pipe", "pipe"] });
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (chunk) => (stdout += chunk));
    child.stderr.on("data", (chunk) => (stderr += chunk));
    child.on("error", reject);
    child.on("close", (code) => resolve({ stdout, stderr, code: code ?? -1, json: () => JSON.parse(stdout) }));
    child.stdin.on("error", () => undefined);
    child.stdin.end(options.stdin ?? "");
  });
}

/**
 * The feature group this test process belongs to, when it was started by `npm run test:group --
 * <group>` (`site-kit group`): then the fake is made of the site's fixtures and that group's
 * alone, the CLI runs from source with only that group, and the received-request log is the
 * group's own. Two groups can so be tested at the same time in one checkout.
 */
export const runGroup = (): string | undefined => process.env.SITE_KIT_GROUP || undefined;

/**
 * The feature group the running test file belongs to: `src/features/<group>/<name>.test.ts`, in the
 * group's own run and in the run of the whole project (`node --test` starts one process per file, with
 * the file as its script). Undefined for a test of the site as a whole (`test/e2e/`).
 */
export function testGroup(root: string): string | undefined {
  const only = runGroup();
  if (only) return only;
  const [group, ...rest] = relative(join(root, FEATURES), resolve(process.argv[1] ?? "")).split(sep);
  return group && rest.length && groupNames(root).includes(group) ? group : undefined;
}

/** Where this test process writes what its fake received; `site-kit verify-params` reads the folder. */
export const receivedLogPath = (root: string): string => join(receivedDir(root, runGroup()), `${process.pid}.jsonl`);

export interface WorldOptions {
  /** The project root (the folder with package.json). */
  root: string;
  /** The command name; the built CLI is `<root>/dist/bin/<bin>.js` (in a group's own run: the source, `<root>/bin/<bin>.ts`). */
  bin: string;
  fake: Fake;
  /** Real origin of the site, and of each host alias it declares: `{ main: "https://...", files: "https://..." }`. */
  origins: Record<string, string>;
  /** Where every run of the CLI is written down with its output: the input of `verify-nav`. */
  screensFile?: string;
}

export interface World {
  fake: Fake;
  /** State folder of the CLI under test (session, settings, caches, drift reports). */
  state: string;
  /** A HOME that belongs to this test alone, so that nothing reaches the real one. */
  home: string;
  /** Scratch folder for downloads. */
  work: string;
  /** Path of the built CLI. */
  cli: string;
  env: Record<string, string>;
  run: (args: string[], options?: RunOptions) => Promise<Result>;
  close: () => Promise<void>;
}

/**
 * One isolated world per test file: a fake site, a temp state folder, a temp HOME, and `run`,
 * which starts the BUILT CLI as a subprocess against the fake. Temp folders honour TMPDIR.
 */
export function createWorld(options: WorldOptions): World {
  const prefix = options.bin.toUpperCase().replace(/[^A-Z0-9]+/g, "_");
  const base = mkdtempSync(join(tmpdir(), `${options.bin}-e2e-`));
  const state = join(base, "state");
  const home = join(base, "home");
  const work = join(base, "work");
  mkdirSync(home);
  mkdirSync(work);
  const group = runGroup();
  const cli = group ? join(options.root, "bin", `${options.bin}.ts`) : join(options.root, "dist", "bin", `${options.bin}.js`);
  const env: Record<string, string> = {
    ...(group ? { [`${prefix}_FEATURES`]: group } : {}),
    [`${prefix}_HOME`]: state,
    [`${prefix}_TIMEOUT_MS`]: "8000",
    HOME: home,
    XDG_CONFIG_HOME: join(home, ".config"),
    XDG_CACHE_HOME: join(home, ".cache"),
    XDG_DATA_HOME: join(home, ".local", "share"),
    XDG_STATE_HOME: join(home, ".local", "state"),
    NO_COLOR: "1",
    TZ: "UTC",
  };
  for (const [alias, origin] of Object.entries(options.origins)) {
    const url = options.fake.urls[new URL(origin).origin];
    if (!url) throw new Error(`createWorld: the fake serves no origin ${origin}`);
    env[alias === "main" ? `${prefix}_BASE_URL` : `${prefix}_BASE_URL_${alias.toUpperCase().replace(/[^A-Z0-9]+/g, "_")}`] = url;
  }
  return {
    fake: options.fake,
    state,
    home,
    work,
    cli,
    env,
    run: async (args, run = {}) => {
      const plans = options.screensFile ? { [`${prefix}_PLAN_LOG`]: options.screensFile.replace(/\.screens$/, ".plans") } : {};
      const result = await exec(process.execPath, [cli, ...args], { cwd: run.cwd ?? work, ...(run.stdin !== undefined ? { stdin: run.stdin } : {}), env: { ...env, ...plans, ...run.env } });
      if (options.screensFile) appendFileSync(options.screensFile, `${JSON.stringify({ args, code: result.code, stdout: result.stdout })}\n`);
      return result;
    },
    close: async () => {
      await options.fake.close();
      rmSync(base, { recursive: true, force: true });
    },
  };
}

export interface ProjectWorldOptions {
  /** The project root (the folder with package.json). */
  root: string;
  bin: string;
  /** Real origin of the site, and of each host alias it declares: `{ main: "https://...", files: "https://..." }`. */
  origins: Record<string, string>;
  /** Write what the fake receives to the run's log (the input of `verify-params`). Default: true. */
  log?: boolean;
  /** What the fake needs for the site as a whole: the rule that says who is signed in, the handlers of the site's own fixtures. */
  setup?: (fake: Fake) => void | Promise<void>;
  /** The cookies of the test account, by name; `signIn` imports them the way a user does. */
  session: () => Record<string, string>;
}

export interface ProjectWorld extends World {
  /** What a feature group's `fake.ts` returned: its state, to arrange a situation and to look at what a write did. */
  stateOf: <T>(group: string) => T;
  /**
   * Store the test account's session with `auth import`, read from stdin. When that fails the
   * world is closed and the error says why (the command's output, what the fake could not
   * match, what its handlers got wrong), so a `before()` hook fails at once instead of hanging.
   */
  signIn: () => Promise<void>;
}

/**
 * The world of a site CLI project: a fake made of the site's fixtures and every feature group's
 * (in a group's own run: that group's alone), with each group's `fake.ts` installed. A group's
 * `fake.ts` default-exports `(fake) => state`: it gives its fixtures the behaviour a fixture
 * cannot hold and returns the state its tests want to look at.
 *
 * In the run of the whole project every group is there, and a group's test file still gets the
 * answers of its own run: where groups have a fixture of the same request, the running file's
 * group (then the site) answers, and on the site's shared fixtures the behaviour is that of the
 * harness and of that group, not of the neighbours. A test of the site as a whole gets every
 * group's behaviour, each for the ids it knows.
 */
export async function openProjectWorld(options: ProjectWorldOptions): Promise<ProjectWorld> {
  const only = runGroup();
  const groups = only ? [only] : groupNames(options.root);
  const own = testGroup(options.root);
  const fake = await startFake({
    fixturesDir: [join(options.root, "fixtures"), ...groups.map((group) => join(groupDir(options.root, group), "fixtures"))],
    ...(own ? { ownFixturesDir: join(groupDir(options.root, own), "fixtures") } : {}),
    origins: Object.values(options.origins),
    ...(options.log === false ? {} : { logFile: receivedLogPath(options.root) }),
  });
  const states = new Map<string, unknown>();
  try {
    await options.setup?.(fake);
    const shared = new Set(fake.fixtures.filter((fixture) => fixture.dir === join(options.root, "fixtures")).map((fixture) => fixture.id));
    const beside: Fake = {
      ...fake,
      handle: (ids, handler) => fake.handle((Array.isArray(ids) ? ids : [ids]).filter((id) => !shared.has(id)), handler),
    };
    // The running file's group comes last, so that its handlers are asked first.
    for (const group of [...groups.filter((name) => name !== own), ...(own ? [own] : [])]) {
      const file = join(groupDir(options.root, group), "fake.ts");
      if (!existsSync(file)) continue;
      const module = (await import(pathToFileURL(file).href)) as { default?: (fake: Fake) => unknown };
      if (typeof module.default !== "function") throw new Error(`${file} must \`export default\` a function (fake) => state`);
      states.set(group, await module.default(own && group !== own ? beside : fake));
    }
  } catch (error) {
    await fake.close();
    throw error;
  }
  const world = createWorld({ root: options.root, bin: options.bin, fake, origins: options.origins, ...(options.log === false ? {} : { screensFile: receivedLogPath(options.root).replace(/\.jsonl$/, ".screens") }) });
  return {
    ...world,
    stateOf: <T>(group: string): T => {
      if (!states.has(group)) throw new Error(`no state of the feature group "${group}": its fake.ts does not exist, or the group is not part of this run`);
      return states.get(group) as T;
    },
    signIn: async () => {
      const header = Object.entries(options.session()).map(([name, value]) => `${name}=${value}`).join("; ");
      const result = await world.run(["auth", "import", "--format", "header"], { stdin: header });
      if (result.code === 0) return;
      const unmatched = fake.unmatched.map((request) => `${request.method} ${request.path}`);
      const problems = [...fake.problems];
      await world.close();
      throw new Error(
        [
          `the test account could not be signed in (\`${options.bin} auth import\` ended with exit code ${result.code}).`,
          result.stdout.trim(),
          result.stderr.trim(),
          unmatched.length ? `requests no fixture matched: ${unmatched.join(", ")}` : "",
          problems.length ? `problems of the fake:\n- ${problems.join("\n- ")}` : "",
          "The world was closed. The test session is the `session` option of openProjectWorld: it must hold what `session` in src/site.ts requires, and the fake's session rule must accept it.",
        ]
          .filter(Boolean)
          .join("\n"),
      );
    },
  };
}
