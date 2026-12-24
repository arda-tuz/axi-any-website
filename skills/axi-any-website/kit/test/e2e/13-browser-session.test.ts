import assert from "node:assert/strict";
import { createCipheriv, createHash, pbkdf2Sync } from "node:crypto";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { after, before, beforeEach, test } from "node:test";
import { openWorld, sessionOf, type TestWorld } from "./support.ts";

/**
 * `auth import --browser`: the session is read from a browser's own profile, so nobody exports a
 * file or types a password. The profiles here are fabricated: cookie databases written by this
 * file in the form each browser uses (the encryption included, done independently of the kit's
 * code), under a HOME of their own, with the keyring's tools replaced by scripts that hand out
 * the test keys. No real browser, keyring or profile is touched.
 */
let world: TestWorld;
let session: { sid: string; csrf: string };
let base: string;
let stubs: string;
let noTools: string;
let homes = 0;
const HOST = "bookshop.example";
const STALE = "stale-session-0000";
const OTHER = "another-sites-cookie-5555";
const KEYS = { chrome: "keyring-key-of-chrome-1a2b", Claude: "keyring-key-of-the-app-3c4d", Brave: "wallet-key-of-brave-5e6f" };
const SECRETS = (): string[] => [session.sid, session.csrf, STALE, OTHER, ...Object.values(KEYS)];

const newHome = (): string => {
  const home = join(base, `home-${++homes}`);
  mkdirSync(join(home, ".config"), { recursive: true });
  return home;
};
/** Run the CLI as a user whose HOME is `home`, with the keyring tools of `tools` (the stubs, or none at all). */
const runAs = (home: string, args: string[], tools: string = stubs) =>
  world.run(args, { env: { HOME: home, XDG_CONFIG_HOME: join(home, ".config"), PATH: tools, STUB_LOG: join(base, "tools.log") } });
const stored = (): { cookies: Record<string, string>; source?: string } | undefined => (existsSync(join(world.state, "session.json")) ? JSON.parse(readFileSync(join(world.state, "session.json"), "utf8")) : undefined);
const asked = (): string[] => (existsSync(join(base, "tools.log")) ? readFileSync(join(base, "tools.log"), "utf8").split("\n").filter(Boolean) : []);
const sha = (file: string): string => createHash("sha256").update(readFileSync(file)).digest("hex");
const silent = (result: { stdout: string; stderr: string }): void => {
  for (const secret of SECRETS()) assert.ok(!(result.stdout + result.stderr).includes(secret), "the output holds a cookie value or a key");
};

interface Row {
  host: string;
  name: string;
  value: string;
  /** How the browser stored it: with the keyring's key, with the fixed key, in plain text, or in a form newer than this tool. */
  as?: "v11" | "v10" | "plain" | "unknown";
  expires?: "later" | "past" | "session";
  /** The site inside whose page the cookie lives (a partitioned cookie). */
  partition?: string;
  /** Firefox: the container. */
  container?: number;
}

/** Microseconds since 1601-01-01, as Chromium writes times. */
const chromiumTime = (ms: number): bigint => (BigInt(Math.round(ms)) + 11_644_473_600_000n) * 1000n;
const when = (row: Row): number => (row.expires === "session" ? 0 : Date.now() + (row.expires === "past" ? -86_400_000 : 30 * 86_400_000));

/** A Chromium cookie database of the given schema version; from 24 on the plain text starts with the hash of the host. */
function chromiumStore(file: string, version: number, password: string, rows: Row[]): void {
  mkdirSync(dirname(file), { recursive: true });
  const db = new DatabaseSync(file);
  db.exec("CREATE TABLE meta(key LONGVARCHAR NOT NULL UNIQUE PRIMARY KEY, value LONGVARCHAR)");
  db.prepare("INSERT INTO meta VALUES ('version', ?), ('last_compatible_version', ?)").run(String(version), String(version));
  const partitioned = version >= 19;
  db.exec(`CREATE TABLE cookies(creation_utc INTEGER NOT NULL, host_key TEXT NOT NULL, ${partitioned ? "top_frame_site_key TEXT NOT NULL, " : ""}name TEXT NOT NULL, value TEXT NOT NULL, encrypted_value BLOB NOT NULL, path TEXT NOT NULL, expires_utc INTEGER NOT NULL, is_secure INTEGER NOT NULL, is_httponly INTEGER NOT NULL, has_expires INTEGER NOT NULL)`);
  const insert = db.prepare(`INSERT INTO cookies VALUES (?, ?, ${partitioned ? "?, " : ""}?, ?, ?, '/', ?, 1, 1, ?)`);
  for (const row of rows) {
    const as = row.as ?? "v11";
    let encrypted = Buffer.alloc(0);
    if (as === "unknown") encrypted = Buffer.concat([Buffer.from("v20"), Buffer.from("0123456789abcdef0123456789abcdef")]);
    else if (as !== "plain") {
      const key = pbkdf2Sync(as === "v10" ? "peanuts" : password, "saltysalt", 1, 16, "sha1");
      const cipher = createCipheriv("aes-128-cbc", key, Buffer.alloc(16, 0x20));
      const plain = Buffer.concat([version >= 24 ? createHash("sha256").update(row.host).digest() : Buffer.alloc(0), Buffer.from(row.value, "utf8")]);
      encrypted = Buffer.concat([Buffer.from(as), cipher.update(plain), cipher.final()]);
    }
    const expires = when(row);
    const values = [chromiumTime(Date.now()), row.host, ...(partitioned ? [row.partition ?? ""] : []), row.name, as === "plain" ? row.value : "", encrypted, expires ? chromiumTime(expires) : 0n, expires ? 1 : 0];
    insert.run(...values);
  }
  db.close();
}

/** A Firefox cookie database; `schema` 16 and later keep the expiry in milliseconds, earlier ones in seconds. */
function firefoxStore(file: string, schema: number, rows: Row[]): void {
  mkdirSync(dirname(file), { recursive: true });
  const db = new DatabaseSync(file);
  db.exec("CREATE TABLE moz_cookies(id INTEGER PRIMARY KEY, originAttributes TEXT NOT NULL DEFAULT '', name TEXT, value TEXT, host TEXT, path TEXT, expiry INTEGER, isSecure INTEGER, isHttpOnly INTEGER)");
  db.exec(`PRAGMA user_version = ${schema}`);
  const insert = db.prepare("INSERT INTO moz_cookies(originAttributes, name, value, host, path, expiry, isSecure, isHttpOnly) VALUES (?, ?, ?, ?, '/', ?, 1, 1)");
  for (const row of rows) {
    const attributes = [row.container ? `userContextId=${row.container}` : "", row.partition ? `partitionKey=%28https%2C${row.partition}%29` : ""].filter(Boolean).join("&");
    insert.run(attributes ? `^${attributes}` : "", row.name, row.value, row.host, Math.round(when(row) / (schema >= 16 ? 1 : 1000)));
  }
  db.close();
}

const good = (as: Row["as"] = "v11"): Row[] => [
  { host: `.${HOST}`, name: "sid", value: session.sid, as },
  { host: HOST, name: "csrf", value: session.csrf, as },
];
const age = (file: string, minutes: number): void => utimesSync(file, new Date(Date.now() - minutes * 60_000), new Date(Date.now() - minutes * 60_000));

before(async () => {
  world = await openWorld();
  session = (await sessionOf()) as { sid: string; csrf: string };
  base = mkdtempSync(join(tmpdir(), "site-kit-e2e-browsers-"));
  stubs = join(base, "tools");
  noTools = join(base, "no-tools");
  mkdirSync(stubs);
  mkdirSync(noTools);
  // The keyring's tools, as the kit calls them: libsecret's `secret-tool` and KDE's `kwallet-query`.
  writeFileSync(
    join(stubs, "secret-tool"),
    `#!/bin/sh\necho "secret-tool $*" >> "$STUB_LOG"\nif [ "$1" = lookup ] && [ "$2" = application ]; then\n  case "$3" in\n    chrome) printf '%s' '${KEYS.chrome}'; exit 0 ;;\n    Claude) printf '%s' '${KEYS.Claude}'; exit 0 ;;\n  esac\nfi\nexit 1\n`,
  );
  writeFileSync(
    join(stubs, "kwallet-query"),
    `#!/bin/sh\necho "kwallet-query $*" >> "$STUB_LOG"\nif [ "$1" = --read-password ] && [ "$2" = "Brave Safe Storage" ] && [ "$3" = --folder ] && [ "$4" = "Brave Keys" ] && [ "$5" = kdewallet ]; then\n  echo '${KEYS.Brave}'\n  exit 0\nfi\necho "Failed to read entry $2 value from the $5 wallet."\nexit 1\n`,
  );
  chmodSync(join(stubs, "secret-tool"), 0o755);
  chmodSync(join(stubs, "kwallet-query"), 0o755);
});

beforeEach(async () => {
  await world.run(["auth", "logout"]);
  rmSync(join(base, "tools.log"), { force: true });
  world.fake.clear();
});

after(async () => {
  assert.deepEqual(world.fake.unmatched.map((r) => `${r.method} ${r.path}`), []);
  assert.deepEqual(world.fake.problems, []);
  await world.close();
  rmSync(base, { recursive: true, force: true });
});

test("chrome: the site's cookies are decrypted with the key from the keyring; the profile whose session the site accepts is stored, and nothing else is read, written or printed", async () => {
  const home = newHome();
  const chrome = join(home, ".config", "google-chrome");
  // The profile used last holds a session the site no longer accepts; an older profile holds the live one.
  chromiumStore(join(chrome, "Default", "Cookies"), 24, KEYS.chrome, [
    { host: `.${HOST}`, name: "sid", value: STALE },
    { host: HOST, name: "csrf", value: session.csrf },
  ]);
  chromiumStore(join(chrome, "Profile 1", "Cookies"), 24, KEYS.chrome, [
    ...good(),
    // What must stay where it is: another site's cookie of the same name, an expired cookie, a cookie that only lives
    // inside another site's page, and one stored in a form this tool cannot open.
    { host: ".other.example", name: "sid", value: OTHER },
    { host: `shop.${HOST}`, name: "sub", value: OTHER },
    { host: HOST, name: "old", value: OTHER, expires: "past" },
    { host: HOST, name: "embedded", value: OTHER, partition: "https://other.example" },
    { host: HOST, name: "bound", value: OTHER, as: "unknown" },
    { host: HOST, name: "tab", value: "only-this-browser-session", expires: "session" },
  ]);
  age(join(chrome, "Profile 1", "Cookies"), 90);
  const files = [join(chrome, "Default", "Cookies"), join(chrome, "Profile 1", "Cookies")];
  const before = files.map((file) => [sha(file), statSync(file).mtimeMs, readdirSync(dirname(file)).join(",")]);

  const result = await runAs(home, ["auth", "import", "--browser", "chrome", "--json"]);
  assert.equal(result.code, 0, result.stdout);
  const out = result.json();
  assert.equal(out.session, "signed in");
  assert.equal(out.user, "Sample Reader");
  assert.equal(out.imported, "3 cookies of bookshop.example from chrome, profile Profile 1");
  assert.deepEqual(out.passed_over, ["chrome, profile Default: Bookshop did not accept its session"]);
  silent(result);

  // The stored session: the live cookies of this site, and where they came from.
  assert.deepEqual(stored()?.cookies, { sid: session.sid, csrf: session.csrf, tab: "only-this-browser-session" });
  assert.equal(stored()?.source, "chrome, profile Profile 1");
  assert.equal(statSync(join(world.state, "session.json")).mode & 0o077, 0);
  const status = await world.run(["auth", "status"]);
  assert.match(status.stdout, /session: valid/);
  assert.match(status.stdout, /from: "chrome, profile Profile 1"/);

  // The profile folders are as they were: same bytes, same times, no file beside them.
  assert.deepEqual(files.map((file) => [sha(file), statSync(file).mtimeMs, readdirSync(dirname(file)).join(",")]), before);
  // The keyring was asked for this browser's key and for nothing else.
  assert.deepEqual([...new Set(asked())], ["secret-tool lookup application chrome"]);

  // One profile, by its folder name or by its path.
  const one = await runAs(home, ["auth", "import", "--browser", "chrome", "--profile", "Default"]);
  assert.equal(one.code, 1);
  assert.match(one.stdout, /code: AUTH_REQUIRED/);
  assert.match(one.stdout, /Bookshop did not accept the session of chrome, profile Default: it has expired there too/);
  assert.match(one.stdout, /Sign in to Bookshop in chrome, then run this again/);
  assert.equal(stored()?.source, "chrome, profile Profile 1", "a refused import replaced the stored session");
  const byPath = await runAs(home, ["auth", "import", "--browser", "chrome", "--profile", join(chrome, "Profile 1"), "--json"]);
  assert.equal(byPath.code, 0, byPath.stdout);
  assert.equal(byPath.json().passed_over, undefined);
  const missing = await runAs(home, ["auth", "import", "--browser", "chrome", "--profile", "Profile 9"]);
  assert.match(missing.stdout, /code: NOT_FOUND/);
  assert.match(missing.stdout, /chrome has no profile named Profile 9 with a cookie store on this machine/);
  assert.match(missing.stdout, /Profiles of chrome with a cookie store: Default, Profile 1/);
});

test("an older Chromium database (no host hash, the fixed key, the database under Network/) is read without any keyring", async () => {
  const home = newHome();
  chromiumStore(join(home, ".config", "chromium", "Default", "Network", "Cookies"), 18, "unused", good("v10"));
  const result = await runAs(home, ["auth", "import", "--browser", "chromium", "--json"], noTools);
  assert.equal(result.code, 0, result.stdout);
  assert.equal(result.json().imported, "2 cookies of bookshop.example from chromium, profile Default");
  assert.deepEqual(stored()?.cookies, { sid: session.sid, csrf: session.csrf });
  // Plain values, as very old profiles hold them.
  const plain = newHome();
  chromiumStore(join(plain, ".config", "opera", "Cookies"), 12, "unused", good("plain"));
  const opera = await runAs(plain, ["auth", "import", "--browser", "opera", "--json"], noTools);
  assert.equal(opera.code, 0, opera.stdout);
  assert.equal(opera.json().imported, "2 cookies of bookshop.example from opera, profile default");
});

test("firefox: plain values, the expiry in either unit, and a container is a session of its own", async () => {
  const home = newHome();
  // The default context is signed out (its session cookie has expired); the session lives in a container.
  firefoxStore(join(home, ".mozilla", "firefox", "abcd1234.default-release", "cookies.sqlite"), 16, [
    { host: `.${HOST}`, name: "sid", value: STALE, expires: "past" },
    { host: HOST, name: "csrf", value: session.csrf },
    { host: `.${HOST}`, name: "sid", value: session.sid, container: 3 },
    { host: HOST, name: "csrf", value: session.csrf, container: 3 },
    { host: HOST, name: "embedded", value: OTHER, partition: "other.example" },
    { host: ".other.example", name: "sid", value: OTHER },
  ]);
  const result = await runAs(home, ["auth", "import", "--browser", "firefox", "--json"], noTools);
  assert.equal(result.code, 0, result.stdout);
  assert.equal(result.json().imported, "2 cookies of bookshop.example from firefox, profile abcd1234.default-release, container 3");
  assert.deepEqual(stored()?.cookies, { sid: session.sid, csrf: session.csrf });
  silent(result);
  assert.deepEqual(asked(), [], "a keyring tool was asked for a browser that keeps plain values");

  // The snap package's folder, and the older schema that counts seconds.
  const snap = newHome();
  firefoxStore(join(snap, "snap", "firefox", "common", ".mozilla", "firefox", "efgh5678.default", "cookies.sqlite"), 15, [...good(), { host: HOST, name: "old", value: OTHER, expires: "past" }]);
  const older = await runAs(snap, ["auth", "import", "--browser", "firefox", "--json"], noTools);
  assert.equal(older.code, 0, older.stdout);
  assert.equal(older.json().imported, "2 cookies of bookshop.example from firefox, profile efgh5678.default");
});

test("a session that the browser has renewed by itself is taken from the same profile again, for the same person only, and the request goes out once more", async () => {
  const home = newHome();
  const cookies = join(home, ".config", "google-chrome", "Default", "Cookies");
  const ended = (): void => {
    // As it is after the browser got new cookies: the tool's copy is refused, the profile holds the live session.
    const file = join(world.state, "session.json");
    const session = JSON.parse(readFileSync(file, "utf8")) as { cookies: Record<string, string> };
    writeFileSync(file, JSON.stringify({ ...session, cookies: { ...session.cookies, sid: STALE } }));
    world.fake.clear();
  };
  chromiumStore(cookies, 24, KEYS.chrome, good());
  assert.equal((await runAs(home, ["auth", "import", "--browser", "chrome"])).code, 0);

  ended();
  const read = await runAs(home, ["books", "--json"]);
  assert.equal(read.code, 0, read.stdout);
  silent(read);
  assert.equal(world.fake.sent("books-list").length, 2, "one refused request and one with the new cookies");
  assert.equal(stored()?.cookies.sid, session.sid, "the new cookies are not kept");
  assert.equal(stored()?.source, "chrome, profile Default");

  // A change is refused before anything happens for somebody who is not signed in: it arrives once, not twice.
  ended();
  const write = await runAs(home, ["books", "rename", "b-102", "--title", "Renewed", "--json"]);
  assert.equal(write.code, 0, write.stdout);
  assert.equal(world.fake.sent("book-rename").filter((request) => request.headers.cookie?.includes(session.sid)).length, 1);

  // Another person is signed in to that profile by now: nothing goes out in that name.
  ended();
  world.fake.override("me", { body: { name: "Somebody Else", id: "u-2" } });
  const other = await runAs(home, ["books"]);
  assert.equal(other.code, 1);
  assert.match(other.stdout, /code: AUTH_REQUIRED/);
  assert.equal(stored()?.cookies.sid, STALE);
  assert.equal(world.fake.sent("books-list").length, 1);
  world.fake.clear();

  // The browser is signed out too: the error is the usual one.
  rmSync(cookies);
  chromiumStore(cookies, 24, KEYS.chrome, [{ host: HOST, name: "csrf", value: session.csrf }]);
  const out = await runAs(home, ["books"]);
  assert.match(out.stdout, /code: AUTH_REQUIRED/);
  assert.match(out.stdout, /auth import --browser any/);
});

test("claude: the browser pane of the Claude desktop app keeps its sign-ins in partitions of the app's folder, and only those are read", async () => {
  const home = newHome();
  const app = join(home, ".config", "Claude");
  // The app's own cookie store is not the pane's: it is never opened.
  chromiumStore(join(app, "Cookies"), 24, KEYS.Claude, [{ host: `.${HOST}`, name: "sid", value: STALE }]);
  chromiumStore(join(app, "Partitions", "launch-preview-shared", "Cookies"), 24, KEYS.Claude, good());
  chromiumStore(join(app, "Partitions", "launch-preview-static", "Cookies"), 24, KEYS.Claude, []);
  const result = await runAs(home, ["auth", "import", "--browser", "claude", "--json"]);
  assert.equal(result.code, 0, result.stdout);
  assert.equal(result.json().imported, "2 cookies of bookshop.example from claude, profile launch-preview-shared");
  assert.equal(result.json().passed_over, undefined);
  assert.ok(asked().includes("secret-tool lookup application Claude"));
  silent(result);
});

test("--browser any looks in every browser, the store used last first; on a KDE desktop the key comes from the wallet", async () => {
  const home = newHome();
  chromiumStore(join(home, ".config", "google-chrome", "Default", "Cookies"), 24, KEYS.chrome, [{ host: ".other.example", name: "sid", value: OTHER }]);
  chromiumStore(join(home, ".config", "BraveSoftware", "Brave-Browser", "Default", "Cookies"), 24, KEYS.Brave, good());
  firefoxStore(join(home, ".mozilla", "firefox", "abcd1234.default-release", "cookies.sqlite"), 16, [{ host: `.${HOST}`, name: "sid", value: STALE }, { host: HOST, name: "csrf", value: session.csrf }]);
  age(join(home, ".config", "BraveSoftware", "Brave-Browser", "Default", "Cookies"), 30);
  const result = await runAs(home, ["auth", "import", "--browser", "any", "--json"]);
  assert.equal(result.code, 0, result.stdout);
  assert.equal(result.json().imported, "2 cookies of bookshop.example from brave, profile Default");
  assert.deepEqual(result.json().passed_over, ["firefox, profile abcd1234.default-release: Bookshop did not accept its session"]);
  assert.ok(asked().includes("kwallet-query --read-password Brave Safe Storage --folder Brave Keys kdewallet"));
  silent(result);
  assert.equal((await world.run(["auth", "status", "--json"])).json().from, "brave, profile Default");
});

test("when no browser can give a session the error says how far it got, by name, and nothing is stored", async () => {
  const none = newHome();
  const absent = await runAs(none, ["auth", "import", "--browser", "vivaldi"]);
  assert.equal(absent.code, 1);
  assert.match(absent.stdout, /code: NOT_FOUND/);
  assert.match(absent.stdout, /no cookie store of vivaldi was found on this machine/);
  assert.match(absent.stdout, /auth import --browser any/);
  assert.match(absent.stdout, /auth import --file <file>/);
  assert.match((await runAs(none, ["auth", "import", "--browser", "any"])).stdout, /no cookie store of a browser this tool knows was found on this machine/);

  // The values are encrypted with the keyring's key, and there is no keyring to ask (no desktop session).
  const locked = newHome();
  chromiumStore(join(locked, ".config", "google-chrome", "Default", "Cookies"), 24, KEYS.chrome, good());
  const noKey = await runAs(locked, ["auth", "import", "--browser", "chrome"], noTools);
  assert.equal(noKey.code, 1);
  assert.match(noKey.stdout, /code: AUTH_REQUIRED/);
  assert.match(noKey.stdout, /the cookies of Bookshop in chrome, profile Default are encrypted, and the desktop keyring gave no key that opens them/);
  assert.match(noKey.stdout, /secret-tool/);
  // A keyring that answers with another application's key opens nothing either: the host hash tells.
  const wrongKey = newHome();
  chromiumStore(join(wrongKey, ".config", "google-chrome", "Default", "Cookies"), 24, "some-other-key", good());
  assert.match((await runAs(wrongKey, ["auth", "import", "--browser", "chrome"])).stdout, /are encrypted, and the desktop keyring gave no key that opens them/);

  // Cookies of the site, but not the one that makes a session.
  const partial = newHome();
  firefoxStore(join(partial, ".mozilla", "firefox", "abcd1234.default-release", "cookies.sqlite"), 16, [{ host: HOST, name: "csrf", value: session.csrf }]);
  const incomplete = await runAs(partial, ["auth", "import", "--browser", "firefox"], noTools);
  assert.match(incomplete.stdout, /1 cookie store read; firefox, profile abcd1234\.default-release holds cookies of Bookshop, but no session: cookie sid is missing/);

  // No cookie of the site at all.
  const elsewhere = newHome();
  firefoxStore(join(elsewhere, ".mozilla", "firefox", "abcd1234.default-release", "cookies.sqlite"), 16, [{ host: ".other.example", name: "sid", value: OTHER }]);
  const nothing = await runAs(elsewhere, ["auth", "import", "--browser", "any"], noTools);
  assert.match(nothing.stdout, /1 cookie store read \(firefox\): none holds a cookie of bookshop\.example/);
  assert.match(nothing.stdout, /Sign in to Bookshop in a browser on this machine, then run this again/);

  // A file that is no cookie database.
  const broken = newHome();
  mkdirSync(join(broken, ".config", "google-chrome", "Default"), { recursive: true });
  writeFileSync(join(broken, ".config", "google-chrome", "Default", "Cookies"), "not a database");
  assert.match((await runAs(broken, ["auth", "import", "--browser", "chrome"])).stdout, /Not readable: chrome, profile Default: the cookie database could not be read/);

  for (const result of [absent, noKey, incomplete, nothing]) silent(result);
  assert.equal(stored(), undefined);
  assert.match((await world.run(["auth", "status"])).stdout, /session: not signed in/);

  // What cannot be meant.
  for (const [args, said] of [
    [["--browser", "chrome", "--file", "cookies.txt"], /give --browser or --file, not both/],
    [["--profile", "Default"], /--profile belongs to --browser <name>/],
    [["--browser", "any", "--profile", "Default"], /--profile names a profile of one browser/],
    [["--browser", "netscape"], /--browser must be one of: any, chrome, chromium, brave, edge, vivaldi, opera, firefox, claude/],
  ] as const) {
    const refused = await runAs(none, ["auth", "import", ...args]);
    assert.equal(refused.code, 2, refused.stdout);
    assert.match(refused.stdout, said);
  }
});

test("a database the running browser holds locked is still read, without waiting and without a copy", async () => {
  const home = newHome();
  const file = join(home, ".config", "google-chrome", "Default", "Cookies");
  chromiumStore(file, 24, KEYS.chrome, good());
  const browser = new DatabaseSync(file);
  browser.exec("BEGIN EXCLUSIVE");
  try {
    const started = Date.now();
    const result = await runAs(home, ["auth", "import", "--browser", "chrome", "--json"]);
    assert.equal(result.code, 0, result.stdout);
    assert.equal(result.json().imported, "2 cookies of bookshop.example from chrome, profile Default");
    assert.ok(Date.now() - started < 10_000);
  } finally {
    browser.exec("ROLLBACK");
    browser.close();
  }
  assert.deepEqual(readdirSync(dirname(file)), ["Cookies"]);
});

test("the ways to sign in name the browser first; an import from a file or stdin says where the session came from", async () => {
  const home = await world.run([]);
  assert.match(home.stdout, /Take the session from a browser on this machine that is signed in to Bookshop: `bookshop-axi auth import --browser any`/);
  const help = await world.run(["auth", "import", "--help"]);
  assert.match(help.stdout, /--browser <name>/);
  assert.match(help.stdout, /--browser reads only the cookies of bookshop\.example, read-only/);
  await world.signIn();
  assert.equal((await world.run(["auth", "status", "--json"])).json().from, "stdin");
  const file = join(world.work, "cookie-header.txt");
  writeFileSync(file, `sid=${session.sid}; csrf=${session.csrf}`);
  assert.equal((await world.run(["auth", "import", "--file", file])).code, 0);
  assert.equal((await world.run(["auth", "status", "--json"])).json().from, "the file cookie-header.txt");
});
