import { execFileSync } from "node:child_process";
import { createDecipheriv, createHash, pbkdf2Sync } from "node:crypto";
import { existsSync, readdirSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { basename, dirname, isAbsolute, join, resolve } from "node:path";
import { pathToFileURL } from "node:url";

/**
 * A site's cookies, read from the profile of a browser the user is signed in with, so that
 * nobody has to export anything or type a password (what `yt-dlp --cookies-from-browser` does).
 *
 * What is read: the rows of the cookie database whose host is one of the site's own hosts, and
 * nothing else; the query names those hosts, so no other site's cookie leaves the file. The
 * database is opened read-only where it lies, never copied and never written. Values are
 * returned to the caller and appear in no message of this file.
 *
 * Linux is implemented: the Chromium family (cookie values encrypted with a key kept in the
 * desktop keyring), Firefox (plain values), and the browser pane of the Claude desktop app (an
 * Electron app: the Chromium form, in the app's own folder). Another platform adds an entry to
 * `PLATFORMS` with its folders and its way to the key; the readers stay as they are.
 */
export const BROWSER_NAMES = ["chrome", "chromium", "brave", "edge", "vivaldi", "opera", "firefox", "claude"] as const;
export type BrowserName = (typeof BROWSER_NAMES)[number];

/** One place a browser keeps cookies: a profile's database. */
export interface CookieStore {
  browser: BrowserName;
  /** The profile's folder name (`Default`, `Profile 2`, `abcd.default-release`), or the partition of the Claude pane. */
  profile: string;
  file: string;
  kind: "chromium" | "firefox";
  /** Last change of the database: the store used most recently is tried first. */
  changed: number;
}

/** The site's cookies found in one store. */
export interface FoundCookies {
  store: CookieStore;
  cookies: Record<string, string>;
  /** Cookies of the site that could not be decrypted (a count, not names). */
  undecrypted: number;
}

interface ChromiumSpec {
  kind: "chromium";
  /** User-data folders, each holding profile folders (or, for a browser without profiles, the database itself). */
  roots: string[];
  /** Where the databases are under a root: profile folders one level down (default), or under `Partitions/`. */
  under?: string;
  /** The `application` attribute of the key in the Secret Service, most likely first. */
  applications: string[];
  /** The name in "<Name> Safe Storage" (KWallet entry, keyring label). */
  keyringName: string;
}

interface FirefoxSpec {
  kind: "firefox";
  roots: string[];
}

type BrowserSpec = ChromiumSpec | FirefoxSpec;

function linux(): Record<BrowserName, BrowserSpec> {
  const home = homedir();
  const config = process.env.XDG_CONFIG_HOME || join(home, ".config");
  const flatpak = (app: string, ...rest: string[]): string => join(home, ".var", "app", app, "config", ...rest);
  return {
    chrome: { kind: "chromium", roots: [join(config, "google-chrome"), flatpak("com.google.Chrome", "google-chrome")], applications: ["chrome"], keyringName: "Chrome" },
    chromium: { kind: "chromium", roots: [join(config, "chromium"), join(home, "snap", "chromium", "common", "chromium"), flatpak("org.chromium.Chromium", "chromium")], applications: ["chromium"], keyringName: "Chromium" },
    brave: { kind: "chromium", roots: [join(config, "BraveSoftware", "Brave-Browser"), flatpak("com.brave.Browser", "BraveSoftware", "Brave-Browser")], applications: ["brave", "chromium"], keyringName: "Brave" },
    edge: { kind: "chromium", roots: [join(config, "microsoft-edge"), flatpak("com.microsoft.Edge", "microsoft-edge")], applications: ["microsoft-edge", "chromium"], keyringName: "Chromium" },
    vivaldi: { kind: "chromium", roots: [join(config, "vivaldi")], applications: ["vivaldi", "chrome", "chromium"], keyringName: "Chrome" },
    opera: { kind: "chromium", roots: [join(config, "opera")], applications: ["opera", "chromium"], keyringName: "Chromium" },
    firefox: {
      kind: "firefox",
      roots: [join(config, "mozilla", "firefox"), join(home, ".mozilla", "firefox"), join(home, "snap", "firefox", "common", ".mozilla", "firefox"), join(home, ".var", "app", "org.mozilla.firefox", ".mozilla", "firefox"), flatpak("org.mozilla.firefox", "mozilla", "firefox")],
    },
    // The browser pane of the Claude desktop app keeps its sign-ins in partitions of the app's own folder.
    claude: { kind: "chromium", roots: [join(config, "Claude")], under: "Partitions", applications: ["Claude"], keyringName: "Claude" },
  };
}

const PLATFORMS: Partial<Record<NodeJS.Platform, () => Record<BrowserName, BrowserSpec>>> = { linux };

export class BrowserCookieError extends Error {}

function specs(): Record<BrowserName, BrowserSpec> {
  const table = PLATFORMS[process.platform];
  if (!table) throw new BrowserCookieError(`reading a browser's cookies is implemented for Linux, not for ${process.platform}`);
  return table();
}

const folders = (dir: string): string[] => {
  try {
    return readdirSync(dir, { withFileTypes: true })
      .filter((entry) => entry.isDirectory())
      .map((entry) => join(dir, entry.name));
  } catch {
    return [];
  }
};

const changedAt = (file: string): number => {
  try {
    return statSync(file).mtimeMs;
  } catch {
    return 0;
  }
};

/** The cookie databases of one browser on this machine, the most recently used first. */
export function storesOf(browser: BrowserName): CookieStore[] {
  const spec = specs()[browser];
  const found: CookieStore[] = [];
  const add = (profile: string, file: string): void => {
    if (existsSync(file) && !found.some((store) => store.file === file)) found.push({ browser, profile, file, kind: spec.kind, changed: changedAt(file) });
  };
  for (const root of spec.roots) {
    if (spec.kind === "firefox") {
      for (const dir of [...folders(root), ...folders(join(root, "Profiles"))]) add(basename(dir), join(dir, "cookies.sqlite"));
      continue;
    }
    // A profile keeps its database in its folder, newer ones under Network/; a browser without profiles keeps it in the root itself.
    const profiles = folders(spec.under ? join(root, spec.under) : root).map((dir) => [basename(dir), dir] as const);
    for (const [profile, dir] of [...(spec.under ? [] : [["default", root] as const]), ...profiles]) {
      add(profile, join(dir, "Network", "Cookies"));
      add(profile, join(dir, "Cookies"));
    }
  }
  return found.sort((a, b) => b.changed - a.changed);
}

/** The stores a `--profile` names: a profile folder's name, or the path of a profile folder or of a cookie database. */
export function pickProfile(stores: CookieStore[], browser: BrowserName, profile: string): CookieStore[] {
  const named = stores.filter((store) => store.profile === profile);
  if (named.length || !(isAbsolute(profile) || profile.startsWith(".") || profile.includes("/"))) return named;
  const path = resolve(profile);
  const kind = specs()[browser].kind;
  const files = kind === "firefox" ? [join(path, "cookies.sqlite")] : [join(path, "Network", "Cookies"), join(path, "Cookies")];
  for (const file of [path, ...files]) {
    try {
      if (statSync(file).isFile()) return [{ browser, profile: basename(file === path ? dirname(file) : path), file, kind, changed: changedAt(file) }];
    } catch {
      // Not there: the next form.
    }
  }
  return [];
}

/**
 * The `host` values under which a cookie that reaches one of the site's hosts is stored: the
 * host itself, and each parent domain with a leading dot (a browser stores a domain cookie so).
 * The public suffix alone is left out.
 */
export function hostKeys(hosts: string[]): string[] {
  const keys = new Set<string>();
  for (const host of hosts.map((h) => h.toLowerCase())) {
    keys.add(host);
    keys.add(`.${host}`);
    const labels = host.split(".");
    for (let i = 1; i < labels.length - 1; i++) {
      const parent = labels.slice(i).join(".");
      keys.add(`.${parent}`);
      keys.add(parent);
    }
  }
  return [...keys];
}

interface Statement {
  all: (...values: unknown[]) => Array<Record<string, unknown>>;
  get: (...values: unknown[]) => Record<string, unknown> | undefined;
}
interface Database {
  prepare: (sql: string) => Statement;
  close: () => void;
}

/** `node:sqlite` is built in from Node 22.13; older lines of 22 announce it as experimental on every load, which is not this tool's news. */
async function sqlite(): Promise<{ DatabaseSync: new (location: string, options: { readOnly: boolean }) => Database }> {
  const emit = process.emitWarning;
  process.emitWarning = ((warning: string | Error, ...rest: unknown[]) => {
    if (String(typeof warning === "string" ? warning : warning.message).includes("SQLite")) return;
    (emit as (...args: unknown[]) => void).call(process, warning, ...rest);
  }) as typeof process.emitWarning;
  try {
    return (await import("node:sqlite")) as never;
  } finally {
    process.emitWarning = emit;
  }
}

/**
 * Run `read` on the database, opened read-only. A browser that is running may hold a lock: the
 * second attempt reads the file as it is, without locks (`immutable`), which never blocks and
 * never writes; what it reads is checked by the caller (a cookie that does not decrypt is not used).
 */
async function withDatabase<T>(file: string, read: (db: Database) => T): Promise<T> {
  const { DatabaseSync } = await sqlite();
  let last: unknown;
  for (const mode of ["?mode=ro", "?mode=ro&immutable=1"]) {
    let db: Database | undefined;
    try {
      db = new DatabaseSync(`${pathToFileURL(file).href}${mode}`, { readOnly: true });
      return read(db);
    } catch (error) {
      last = error;
    } finally {
      try {
        db?.close();
      } catch {
        // Already closed, or never opened.
      }
    }
  }
  throw new BrowserCookieError(`the cookie database could not be read (${(last as { code?: string }).code ?? "open failed"})`);
}

const placeholders = (n: number): string => Array.from({ length: n }, () => "?").join(", ");
const bytes = (value: unknown): Buffer => (value instanceof Uint8Array ? Buffer.from(value) : Buffer.alloc(0));
const text = (value: unknown): string => (typeof value === "string" ? value : value instanceof Uint8Array ? Buffer.from(value).toString("utf8") : "");

/** Of two cookies with one name, a browser sends the one whose host is closer to the site first: the host itself before a parent domain. */
function keep(into: Map<string, { value: string; rank: number }>, name: string, value: string, host: string): void {
  const rank = host.replace(/^\./, "").length * 2 + (host.startsWith(".") ? 0 : 1);
  const have = into.get(name);
  if (!have || rank > have.rank) into.set(name, { value, rank });
}

// ---------------------------------------------------------------------------------------------
// Chromium family
// ---------------------------------------------------------------------------------------------

/** Chromium on Linux: AES-128-CBC, the key is PBKDF2-SHA1 of a password with one iteration, the IV sixteen spaces. */
const deriveKey = (password: string | Buffer): Buffer => pbkdf2Sync(password, "saltysalt", 1, 16, "sha1");
const IV = Buffer.alloc(16, " ");
/** The fixed password of `v10` values (no keyring was available when the cookie was written). */
const V10_PASSWORD = "peanuts";

function helper(command: string, args: string[]): string | undefined {
  try {
    // A keyring that wants to ask the user must not hang the command: a few seconds, then no key from here.
    const out = execFileSync(command, args, { encoding: "utf8", timeout: 8000, stdio: ["ignore", "pipe", "ignore"] });
    return out.replace(/\r?\n$/, "") || undefined;
  } catch {
    return undefined;
  }
}

/**
 * The places the desktop keyring may hold this browser's cookie key, each asked only when the
 * ones before it gave no key that works. The answers stay in memory.
 */
function keyringSources(spec: ChromiumSpec): Array<() => string | undefined> {
  return [
    // The Secret Service (GNOME Keyring and compatible), through libsecret's own tool; the item is found by its `application` attribute.
    ...spec.applications.map((application) => () => helper("secret-tool", ["lookup", "application", application])),
    // KWallet, as Chromium uses it on a KDE desktop.
    () => {
      const wallet = helper("kwallet-query", ["--read-password", `${spec.keyringName} Safe Storage`, "--folder", `${spec.keyringName} Keys`, "kdewallet"]);
      return wallet && !/^failed to read/i.test(wallet) ? wallet : undefined;
    },
  ];
}

/**
 * Decrypt one value with one key. Undefined when the key is not the one: the padding is wrong,
 * or the plain text does not start with the hash of the cookie's host (databases of version 24
 * and later prefix it, which makes the check exact), or it is not text.
 */
function decrypt(encrypted: Buffer, key: Buffer, hostKey: string, hashed: boolean): string | undefined {
  try {
    const decipher = createDecipheriv("aes-128-cbc", key, IV);
    let plain = Buffer.concat([decipher.update(encrypted.subarray(3)), decipher.final()]);
    if (hashed) {
      if (plain.length < 32 || !plain.subarray(0, 32).equals(createHash("sha256").update(hostKey).digest())) return undefined;
      plain = plain.subarray(32);
    }
    return new TextDecoder("utf-8", { fatal: true }).decode(plain);
  } catch {
    return undefined;
  }
}

async function readChromium(store: CookieStore, spec: ChromiumSpec, hosts: string[]): Promise<FoundCookies> {
  const keys = hostKeys(hosts);
  const { rows, version } = await withDatabase(store.file, (db) => {
    const columns = db.prepare("PRAGMA table_info(cookies)").all().map((column) => String(column.name));
    if (!columns.includes("host_key")) throw new BrowserCookieError("the cookie database has no table this tool knows");
    // A partitioned cookie belongs to the site only inside another site's page: not a session of its own.
    const whole = columns.includes("top_frame_site_key") ? " AND top_frame_site_key = ''" : "";
    const rows = db.prepare(`SELECT host_key, name, value, encrypted_value, expires_utc / 1000000 AS expires FROM cookies WHERE host_key IN (${placeholders(keys.length)})${whole}`).all(...keys);
    const meta = db.prepare("SELECT value FROM meta WHERE key = 'version'").get();
    return { rows, version: Number(meta?.value ?? 0) };
  });
  // `expires_utc` is microseconds since 1601-01-01, more than a JavaScript number holds exactly: the query returns seconds. 0 is a cookie of the browser session.
  const now = Date.now() / 1000 + 11_644_473_600;
  const live = rows.filter((row) => !Number(row.expires) || Number(row.expires) > now);
  // `v10`: the fixed key. `v11`: the keyring's key, asked for place by place and only until one works.
  const fixed = [deriveKey(V10_PASSWORD), deriveKey("")];
  const sources = keyringSources(spec);
  const keyring: Buffer[] = [];
  function* candidates(prefix: string): Generator<Buffer> {
    if (prefix === "v11") {
      yield* keyring;
      while (sources.length) {
        const password = (sources.shift() as () => string | undefined)();
        if (!password) continue;
        const key = deriveKey(password);
        keyring.push(key);
        yield key;
      }
    }
    yield* fixed;
  }
  const found = new Map<string, { value: string; rank: number }>();
  let undecrypted = 0;
  let working: Buffer | undefined;
  for (const row of live) {
    const host = text(row.host_key);
    const plain = text(row.value);
    if (plain) {
      keep(found, text(row.name), plain, host);
      continue;
    }
    const encrypted = bytes(row.encrypted_value);
    if (encrypted.length === 0) continue;
    const prefix = encrypted.subarray(0, 3).toString("latin1");
    if (prefix !== "v10" && prefix !== "v11") {
      undecrypted++;
      continue;
    }
    let value: string | undefined;
    // The key that opened the last value first; the generator is not run further than needed.
    value = working ? decrypt(encrypted, working, host, version >= 24) : undefined;
    if (value === undefined) {
      for (const key of candidates(prefix)) {
        value = decrypt(encrypted, key, host, version >= 24);
        if (value === undefined) continue;
        working = key;
        break;
      }
    }
    if (value === undefined) undecrypted++;
    else if (value) keep(found, text(row.name), value, host);
  }
  return { store, cookies: Object.fromEntries([...found].map(([name, entry]) => [name, entry.value])), undecrypted };
}

// ---------------------------------------------------------------------------------------------
// Firefox
// ---------------------------------------------------------------------------------------------

/** Firefox keeps values in plain text. A container is a session of its own: each is returned as one find, the default context first. */
async function readFirefox(store: CookieStore, hosts: string[]): Promise<FoundCookies[]> {
  const keys = hostKeys(hosts);
  const { rows, schema } = await withDatabase(store.file, (db) => {
    const columns = db.prepare("PRAGMA table_info(moz_cookies)").all().map((column) => String(column.name));
    if (!columns.includes("host")) throw new BrowserCookieError("the cookie database has no table this tool knows");
    const context = columns.includes("originAttributes") ? "originAttributes" : "'' AS originAttributes";
    const rows = db.prepare(`SELECT host, name, value, expiry, ${context} FROM moz_cookies WHERE host IN (${placeholders(keys.length)})`).all(...keys);
    return { rows, schema: Number(db.prepare("PRAGMA user_version").get()?.user_version ?? 0) };
  });
  const contexts = new Map<string, Map<string, { value: string; rank: number }>>();
  for (const row of rows) {
    const attributes = text(row.originAttributes);
    // A partitioned cookie belongs to the site only inside another site's page.
    if (attributes.includes("partitionKey=")) continue;
    // Seconds; milliseconds from schema 16 on (Firefox 142).
    const expiry = Number(row.expiry) * (schema >= 16 ? 1 : 1000);
    if (expiry && expiry < Date.now()) continue;
    const value = text(row.value);
    if (!value) continue;
    const context = /userContextId=\d+/.exec(attributes)?.[0] ?? "";
    let jar = contexts.get(context);
    if (!jar) contexts.set(context, (jar = new Map()));
    keep(jar, text(row.name), value, text(row.host));
  }
  return [...contexts]
    .sort(([a], [b]) => (a === "" ? -1 : b === "" ? 1 : a.localeCompare(b)))
    .map(([context, jar]) => ({
      store: context ? { ...store, profile: `${store.profile}, container ${context.replace("userContextId=", "")}` } : store,
      cookies: Object.fromEntries([...jar].map(([name, entry]) => [name, entry.value])),
      undecrypted: 0,
    }));
}

/** The site's cookies in one store: one find for a Chromium profile, one per container for Firefox. Finds without a cookie are left out. */
export async function readStore(store: CookieStore, hosts: string[]): Promise<FoundCookies[]> {
  const spec = specs()[store.browser];
  const found = spec.kind === "firefox" ? await readFirefox(store, hosts) : [await readChromium(store, spec, hosts)];
  return found.filter((find) => Object.keys(find.cookies).length > 0 || find.undecrypted > 0);
}

/** The site's cookies as one named profile holds them now; nothing when the browser, the profile or its key is not there. */
export async function readProfile(browser: string, profile: string, hosts: string[]): Promise<Array<Record<string, string>>> {
  const name = BROWSER_NAMES.find((one) => one === browser);
  if (!name) return [];
  const found: Array<Record<string, string>> = [];
  for (const store of storesOf(name).filter((one) => one.profile === profile)) {
    try {
      for (const find of await readStore(store, [...new Set(hosts)])) if (Object.keys(find.cookies).length) found.push(find.cookies);
    } catch (error) {
      if (!(error instanceof BrowserCookieError)) throw error;
    }
  }
  return found;
}
