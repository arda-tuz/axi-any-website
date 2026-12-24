import { chmodSync, closeSync, existsSync, mkdirSync, openSync, readdirSync, readFileSync, realpathSync, renameSync, rmSync, statSync, writeFileSync, writeSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { fail } from "./errors.ts";
import { resolveOrigin } from "./http.ts";
import type { Site } from "./site.ts";

/**
 * All state of one site CLI lives under one folder (0700):
 *   session.json   the cookie jar and the named tokens of the signed-in session (0600); never a password
 *   settings.json  what the user saved: default targets (a default space, a default shop) and the kit's own settings
 *   cache/         whatever the site's commands cache
 *   drift/         contract-drift reports, read by the maintain skill
 * `<PREFIX>_HOME` moves it (the tests use a temp folder).
 */
export function stateDir(site: Site): string {
  const override = process.env[`${site.envPrefix}_HOME`];
  if (override) return override;
  const base = process.env.XDG_CONFIG_HOME || join(homedir(), ".config");
  return join(base, site.bin);
}

export interface StoredToken {
  value: string;
  obtainedAt: string;
}

export interface Session {
  /** The origin this session belongs to; a session is never sent anywhere else. */
  origin: string;
  /** How it got here: read from a browser export, or made by the user's terminal sign-in. */
  via: "import" | "login";
  /** Where it was taken from, in words: `chrome, profile Default`, `the file cookies.txt`, `stdin`, `the sign-in form`. Never a value. */
  source?: string;
  cookies: Record<string, string>;
  tokens: Record<string, StoredToken>;
  user?: { name: string; id?: string };
  savedAt: string;
}

/** A default target the user saved: the value commands send, and the words output names it with. */
export interface SavedDefault {
  value: string;
  label?: string;
}

export interface Settings {
  /** Default targets by key (`config set <key> <value>`, or a site command that saves one). */
  defaults?: Record<string, SavedDefault>;
  /** How many requests a bulk helper keeps in flight at once (`config set concurrency <n>`). */
  concurrency?: number;
  [key: string]: unknown;
}

function ensureDir(dir: string): void {
  if (!existsSync(dir)) mkdirSync(dir, { recursive: true, mode: 0o700 });
}

export function readJson<T>(path: string): T | undefined {
  try {
    return JSON.parse(readFileSync(path, "utf8")) as T;
  } catch {
    return undefined;
  }
}

/** Write through a temp file and a rename, so a reader never sees half a file. */
export function writeJsonAtomic(path: string, data: unknown, mode = 0o600): void {
  const tmp = `${path}.${process.pid}.${Date.now().toString(36)}.tmp`;
  try {
    ensureDir(dirname(path));
    const fd = openSync(tmp, "wx", mode);
    try {
      writeSync(fd, `${JSON.stringify(data, null, 2)}\n`);
    } finally {
      closeSync(fd);
    }
    renameSync(tmp, path);
  } catch (error) {
    rmSync(tmp, { force: true });
    fail("IO_ERROR", `could not write ${path} (${(error as NodeJS.ErrnoException).code ?? "write failed"})`);
  }
}

export const sessionPath = (site: Site): string => join(stateDir(site), "session.json");
const settingsPath = (site: Site): string => join(stateDir(site), "settings.json");

/** The stored session, or undefined when there is none or it lacks what the site declares as required. */
export function readSession(site: Site): Session | undefined {
  if (site.sessionless) return { origin: resolveOrigin(site), via: "import", cookies: {}, tokens: {}, savedAt: "" };
  const s = readJson<Session>(sessionPath(site));
  if (!s || typeof s !== "object" || typeof s.origin !== "string") return undefined;
  if (typeof s.cookies !== "object" || s.cookies === null) return undefined;
  if (typeof s.tokens !== "object" || s.tokens === null) s.tokens = {};
  return missingFromSession(site, s).length === 0 ? s : undefined;
}

/** Names of the required cookies and import-only tokens a session lacks. Names only, never values. */
export function missingFromSession(site: Site, session: Pick<Session, "cookies" | "tokens">): string[] {
  const missing: string[] = [];
  for (const name of site.session.requiredCookies) if (!session.cookies[name]) missing.push(`cookie ${name}`);
  for (const [name, spec] of Object.entries(site.session.tokens ?? {})) {
    if (spec.refresh.from === "import" && !session.tokens[name]?.value) missing.push(`token ${name}`);
  }
  return missing;
}

export function writeSession(site: Site, session: Session): void {
  const dir = stateDir(site);
  ensureDir(dir);
  try {
    chmodSync(dir, 0o700);
  } catch {
    // A filesystem that cannot chmod still gets the 0600 file below.
  }
  writeJsonAtomic(sessionPath(site), session, 0o600);
}

export function deleteSession(site: Site): boolean {
  const path = sessionPath(site);
  if (!existsSync(path)) return false;
  rmSync(path, { force: true });
  rmSync(join(stateDir(site), "cache"), { recursive: true, force: true });
  return true;
}

export function readSettings(site: Site): Settings {
  const s = readJson<Settings>(settingsPath(site));
  return s && typeof s === "object" ? s : {};
}

export function writeSettings(site: Site, settings: Settings): void {
  writeJsonAtomic(settingsPath(site), settings, 0o600);
}

/** The default target saved under `key`, or undefined. */
export function savedDefault(site: Site, key: string): SavedDefault | undefined {
  const saved = readSettings(site).defaults?.[key];
  return saved && typeof saved.value === "string" && saved.value !== "" ? saved : undefined;
}

/** Save (or with `value` undefined, forget) the default target of `key`. `label` is how output names it. */
export function saveDefault(site: Site, key: string, value: string | undefined, label?: string): void {
  const settings = readSettings(site);
  const defaults = { ...settings.defaults };
  if (value === undefined) delete defaults[key];
  else defaults[key] = label ? { value, label } : { value };
  writeSettings(site, { ...settings, defaults });
}

/** Requests a bulk helper keeps in flight: the user's setting, else the site's, else 6. */
export function concurrency(site: Site): number {
  const fromEnv = Number(process.env[`${site.envPrefix}_CONCURRENCY`]);
  const saved = readSettings(site).concurrency;
  const value = Number.isInteger(fromEnv) && fromEnv > 0 ? fromEnv : typeof saved === "number" ? saved : (site.http?.concurrency ?? 6);
  return Math.max(1, Math.min(64, Math.floor(value)));
}

export function cachePath(site: Site, name: string): string {
  return join(stateDir(site), "cache", name);
}

export function driftDir(site: Site): string {
  return join(stateDir(site), "drift");
}

/** Newest first. */
export function listDriftReports(site: Site): string[] {
  const dir = driftDir(site);
  if (!existsSync(dir)) return [];
  return readdirSync(dir)
    .filter((f) => f.endsWith(".json"))
    .sort()
    .reverse()
    .map((f) => join(dir, f));
}

/** `~/x` for a path under the user's home folder. */
export function tilde(path: string): string {
  const home = homedir();
  return path === home || path.startsWith(`${home}/`) ? `~${path.slice(home.length)}` : path;
}

/**
 * The checkout a running CLI belongs to: the nearest folder above the entry script that holds a
 * `package.json` and a `skills` folder. `setup`, `doctor` and `discover` read files from it.
 */
export function projectRoot(site: Site): string {
  let dir: string;
  try {
    dir = dirname(realpathSync(process.argv[1] ?? ""));
  } catch {
    dir = process.cwd();
  }
  for (let i = 0; i < 8; i++) {
    if (existsSync(join(dir, "package.json")) && existsSync(join(dir, "skills"))) return dir;
    const parent = dirname(dir);
    if (parent === dir) break;
    dir = parent;
  }
  fail("IO_ERROR", `cannot find the ${site.bin} checkout this build belongs to`);
}

/**
 * Run `work` while no other run of this tool runs under the same name: for what two commands at the same time would spoil, such as a
 * grant that changes with each use. A lock whose holder is gone, or that is older than a minute, is taken over.
 */
export async function withLock<T>(site: Site, name: string, work: () => Promise<T>): Promise<T> {
  const dir = stateDir(site);
  ensureDir(dir);
  const path = join(dir, `${name}.lock`);
  for (const end = Date.now() + 60_000; ; ) {
    try {
      writeFileSync(path, String(process.pid), { flag: "wx", mode: 0o600 });
      break;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "EEXIST") fail("IO_ERROR", `could not write ${path}`);
      if (abandoned(path)) rmSync(path, { force: true });
      else if (Date.now() > end) fail("IO_ERROR", `another run of this tool has held ${tilde(path)} for a minute`, ["Run the command again"]);
      else await new Promise((resolve) => setTimeout(resolve, 40));
    }
  }
  try {
    return await work();
  } finally {
    rmSync(path, { force: true });
  }
}

function abandoned(path: string): boolean {
  try {
    if (Date.now() - statSync(path).mtimeMs > 60_000) return true;
    const holder = Number(readFileSync(path, "utf8"));
    if (!holder) return false;
    process.kill(holder, 0);
    return false;
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === "ESRCH";
  }
}
