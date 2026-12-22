import assert from "node:assert/strict";
import { existsSync, lstatSync, mkdirSync, readFileSync, readlinkSync, realpathSync, rmSync, statSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { after, before, beforeEach, test } from "node:test";
import { exec } from "axi-site-kit/testing";
import { openWorld, sessionOf, theProject, type TestWorld } from "./support.ts";

let world: TestWorld;
let session: { sid: string; csrf: string };
const run = (...args: string[]) => world.run(args);
const sessionFile = (): string => join(world.state, "session.json");

/** Nothing a command prints may contain a session value. */
function assertNothingEchoed(result: { stdout: string; stderr: string }): void {
  for (const value of Object.values(session)) {
    assert.ok(!result.stdout.includes(value), "stdout shows a session value");
    assert.ok(!result.stderr.includes(value), "stderr shows a session value");
  }
}

before(async () => {
  world = await openWorld();
  session = await sessionOf();
});

beforeEach(async () => {
  await run("auth", "logout");
});

after(async () => {
  assert.deepEqual(world.fake.unmatched.map((r) => `${r.method} ${r.path}`), []);
  assert.deepEqual(world.fake.problems, []);
  await world.close();
});

test("auth import reads a Cookie header from stdin, checks it with the site, stores it 0600, echoes nothing", async () => {
  const result = await world.run(["auth", "import"], { stdin: `Cookie: sid=${session.sid}; csrf=${session.csrf}; theme=dark\n` });
  assert.equal(result.code, 0, result.stdout);
  assert.match(result.stdout, /session: signed in/);
  assert.match(result.stdout, /user: Sample Reader/);
  assert.match(result.stdout, /imported: 3 cookies \(read as header\)/);
  assertNothingEchoed(result);
  assert.equal(statSync(sessionFile()).mode & 0o777, 0o600);
  assert.equal(statSync(world.state).mode & 0o777, 0o700);
  const stored = JSON.parse(readFileSync(sessionFile(), "utf8"));
  assert.equal(stored.cookies.sid, session.sid);
  assert.equal(stored.via, "import");
  const status = await run("auth", "status");
  assert.match(status.stdout, /session: valid/);
  assertNothingEchoed(status);
});

test("auth import reads a Netscape cookie file and takes this site's cookies only", async () => {
  const file = join(world.work, "cookies.txt");
  const year2100 = 4102444800;
  writeFileSync(
    file,
    [
      "# Netscape HTTP Cookie File",
      `#HttpOnly_bookshop.example\tFALSE\t/\tTRUE\t${year2100}\tsid\t${session.sid}`,
      `.bookshop.example\tTRUE\t/\tTRUE\t${year2100}\tcsrf\t${session.csrf}`,
      `.bookshop.example\tTRUE\t/\tTRUE\t1000000000\told\texpired-long-ago`,
      `.other-site.example\tTRUE\t/\tTRUE\t${year2100}\ttracker\tnot-ours`,
      "",
    ].join("\n"),
  );
  const result = await run("auth", "import", "--file", file);
  assert.equal(result.code, 0, result.stdout);
  assert.match(result.stdout, /imported: 2 cookies \(read as netscape\)/);
  assert.match(result.stdout, /skipped: 2 cookies of other sites or past their expiry/);
  assertNothingEchoed(result);
  const stored = JSON.parse(readFileSync(sessionFile(), "utf8"));
  assert.deepEqual(Object.keys(stored.cookies).sort(), ["csrf", "sid"]);
});

test("auth import reads a JSON cookie map, and the list a browser add-on exports", async () => {
  const map = join(world.work, "session.json");
  writeFileSync(map, JSON.stringify({ sid: session.sid, csrf: session.csrf }));
  const first = await run("auth", "import", "--file", map, "--format", "json");
  assert.equal(first.code, 0, first.stdout);
  assert.match(first.stdout, /imported: 2 cookies \(read as json/);
  assertNothingEchoed(first);

  await run("auth", "logout");
  const list = join(world.work, "export.json");
  writeFileSync(list, JSON.stringify([{ name: "sid", value: session.sid, domain: ".bookshop.example" }, { name: "csrf", value: session.csrf, domain: "bookshop.example" }, { name: "x", value: "y", domain: "elsewhere.example" }]));
  const second = await run("auth", "import", "--file", list);
  assert.equal(second.code, 0, second.stdout);
  assert.match(second.stdout, /imported: 2 cookies/);
  assert.match((await run("books", "--limit", "1")).stdout, /count: 1 of 45 books/);
});

test("a session the site refuses is not stored", async () => {
  const result = await world.run(["auth", "import", "--format", "header"], { stdin: `sid=not-the-right-one; csrf=${session.csrf}` });
  assert.equal(result.code, 1);
  assert.match(result.stdout, /code: AUTH_REQUIRED/);
  assert.ok(!result.stdout.includes("not-the-right-one"));
  assert.equal(existsSync(sessionFile()), false);
});

test("an export without the cookie that makes a session is refused by name, never by value", async () => {
  const result = await world.run(["auth", "import", "--format", "header"], { stdin: `csrf=${session.csrf}; theme=dark` });
  assert.notEqual(result.code, 0);
  assert.match(result.stdout, /\bsid\b/);
  assertNothingEchoed(result);
  assert.equal(existsSync(sessionFile()), false);

  const garbage = await world.run(["auth", "import", "--format", "netscape"], { stdin: "this is not a cookie file s3cret-text" });
  assert.equal(garbage.code, 2);
  assert.ok(!garbage.stdout.includes("s3cret-text"));
  const empty = await world.run(["auth", "import"], { stdin: "" });
  assert.equal(empty.code, 2);
  const unknown = await world.run(["auth", "import", "--format", "yaml"], { stdin: "a=b" });
  assert.equal(unknown.code, 2);
  assert.match(unknown.stdout, /header|netscape|json/);
});

test("an export file that cannot be read is IO_ERROR, exit 1", async () => {
  const result = await run("auth", "import", "--file", join(world.work, "no-such-file.txt"));
  assert.equal(result.code, 1);
  assert.match(result.stdout, /code: IO_ERROR/);
  assert.match(result.stdout, /could not read the export file \(ENOENT\)/);
  assert.match(result.stdout, /^retry: after the path is fixed$/m);
});

test("auth login on a site without a sign-in form in the tool names the other way in", async () => {
  const result = await run("auth", "login");
  assert.equal(result.code, 1);
  assert.match(result.stdout, /code: AUTH_REQUIRED/);
  assert.match(result.stdout, /has no sign-in form for Bookshop/);
  assert.match(result.stdout, /auth import/);
  const help = await run("auth", "login", "--help");
  assert.match(help.stdout, /without one it reads the answers from stdin, one line per prompt/);
});

test("auth logout deletes the session and is a no-op the second time", async () => {
  await world.signIn();
  assert.ok(existsSync(sessionFile()));
  const first = await run("auth", "logout");
  assert.equal(first.code, 0);
  assert.equal(existsSync(sessionFile()), false);
  const second = await run("auth", "logout");
  assert.equal(second.code, 0);
  assert.match(second.stdout, /no-op/);
  assert.match((await run("auth", "status")).stdout, /session: not signed in/);
});

test("setup install links the command and both skills into a HOME, is idempotent, and repairs a wrong link", async () => {
  const { root } = theProject();
  const home = world.home;
  const bin = join(home, ".local", "bin", "bookshop-axi");
  const skills = [".agents/skills/bookshop-axi", ".claude/skills/bookshop-axi", ".agents/skills/bookshop-axi-maintain", ".claude/skills/bookshop-axi-maintain"].map((path) => join(home, path));

  const before = (await run("setup", "--json")).json();
  assert.equal(before.installed.length, 5);
  assert.ok(before.installed.every((row: { state: string }) => row.state === "missing"));

  const first = await run("setup", "install", "--json");
  assert.equal(first.code, 0, first.stdout);
  assert.deepEqual(first.json().installed.map((row: { result: string }) => row.result), ["linked", "linked", "linked", "linked", "linked"]);
  assert.equal(realpathSync(bin), join(realpathSync(root), "dist", "bin", "bookshop-axi.js"));
  for (const skill of skills) {
    assert.ok(lstatSync(skill).isSymbolicLink());
    assert.ok(existsSync(join(skill, "SKILL.md")));
  }
  assert.equal(realpathSync(skills[0] as string), join(realpathSync(root), "skills", "bookshop-axi"));

  // The linked command is the tool.
  const version = await exec(bin, ["--version"], { env: world.env });
  assert.equal(version.code, 0);
  assert.equal(version.stdout, "0.1.0\n");

  const second = await run("setup", "install", "--json");
  assert.equal(second.code, 0);
  assert.ok(second.json().installed.every((row: { result: string }) => row.result === "already linked (no-op)"), second.stdout);
  assert.ok((await run("setup", "--json")).json().installed.every((row: { state: string }) => row.state === "linked"));

  // A link that points somewhere else (a moved checkout) is repaired; a real folder in the way is not destroyed.
  rmSync(skills[1] as string);
  symlinkSync(join(home, "nowhere"), skills[1] as string);
  rmSync(bin);
  const third = (await run("setup", "install", "--json")).json();
  assert.equal(realpathSync(skills[1] as string), join(realpathSync(root), "skills", "bookshop-axi"));
  assert.ok(existsSync(bin));
  assert.deepEqual(third.installed.map((row: { result: string }) => row.result).filter((result: string) => !result.startsWith("already")), ["linked", "repaired (was ~/nowhere)"]);

  rmSync(skills[3] as string);
  mkdirSync(skills[3] as string);
  writeFileSync(join(skills[3] as string, "notes.md"), "the user's own folder");
  const blocked = await run("setup", "install");
  assert.equal(blocked.code, 1);
  assert.match(blocked.stdout, /SKIPPED: something that is not a link already exists here/);
  assert.match(blocked.stdout, /a file or folder: move it aside first/);
  assert.equal(readFileSync(join(skills[3] as string, "notes.md"), "utf8"), "the user's own folder");
  assert.equal(readlinkSync(skills[0] as string), join(realpathSync(root), "skills", "bookshop-axi"));
});

test("setup install does not take over a link that belongs to another project, unless --force says so", async () => {
  const { root } = theProject();
  const home = world.home;
  const bin = join(home, ".local", "bin", "bookshop-axi");
  const skill = join(home, ".agents", "skills", "bookshop-axi");
  // Another tool with the same command name is installed: its command and its skill are links into its own checkout.
  const other = join(home, "other-tool");
  mkdirSync(join(other, "skills", "bookshop-axi"), { recursive: true });
  writeFileSync(join(other, "tool.js"), "// the other tool");
  writeFileSync(join(other, "skills", "bookshop-axi", "SKILL.md"), "the other tool's skill");
  for (const [link, target] of [[bin, join(other, "tool.js")], [skill, join(other, "skills", "bookshop-axi")]] as const) {
    rmSync(link, { recursive: true, force: true });
    mkdirSync(join(link, ".."), { recursive: true });
    symlinkSync(target, link);
  }

  const refused = await run("setup", "install");
  assert.equal(refused.code, 1, refused.stdout);
  assert.match(refused.stdout, /bookshop-axi command,~\/\.local\/bin\/bookshop-axi,"SKIPPED: this link belongs to another project \(~\/other-tool\/tool\.js\); --force replaces it"/);
  assert.match(refused.stdout, /SKIPPED: this link belongs to another project \(~\/other-tool\/skills\/bookshop-axi\)/);
  assert.match(refused.stdout, /decide with the user which tool keeps the name/);
  assert.equal(readlinkSync(bin), join(other, "tool.js"), "the other tool's command link was changed");
  assert.equal(readlinkSync(skill), join(other, "skills", "bookshop-axi"), "the other tool's skill link was changed");

  const forced = await run("setup", "install", "--force", "--json");
  assert.equal(realpathSync(bin), join(realpathSync(root), "dist", "bin", "bookshop-axi.js"));
  assert.equal(realpathSync(skill), join(realpathSync(root), "skills", "bookshop-axi"));
  assert.ok(forced.json().installed.some((row: { result: string }) => row.result === "repaired (was ~/other-tool/tool.js)"), forced.stdout);
  // What the other tool owns is still there: only the links moved.
  assert.equal(readFileSync(join(other, "skills", "bookshop-axi", "SKILL.md"), "utf8"), "the other tool's skill");
});

test("a session is bound to nothing but its site: one stored by another checkout of the tool is used as it is", async () => {
  const settings = join(world.state, "settings.json");
  mkdirSync(world.state, { recursive: true });
  const keptSession = existsSync(sessionFile()) ? readFileSync(sessionFile(), "utf8") : undefined;
  try {
    // What a 0.1 checkout left behind: a session marked with that checkout, and its switch. Neither means anything now.
    writeFileSync(settings, JSON.stringify({ writes: true, writes_checkout: "/somewhere/else/bookshop-axi" }));
    writeFileSync(sessionFile(), JSON.stringify({ origin: world.env.BOOKSHOP_AXI_BASE_URL, via: "import", cookies: { sid: session.sid, csrf: session.csrf }, tokens: {}, savedAt: new Date().toISOString(), checkout: "/somewhere/else/bookshop-axi" }));
    world.fake.clear();
    const books = await run("books");
    assert.equal(books.code, 0, books.stdout);
    const config = await run("config");
    assert.match(config.stdout, /session: stored for unknown \(import\)/);
    assert.doesNotMatch(config.stdout, /writes|checkout/);
    const write = await run("books", "rename", "b-111", "--title", "Other Checkout", "--json");
    assert.equal(write.json().outcome, "applied", write.stdout);
    assert.equal(world.fake.sent("book-rename").length, 1);
  } finally {
    rmSync(settings, { force: true });
    if (keptSession === undefined) rmSync(sessionFile(), { force: true });
    else writeFileSync(sessionFile(), keptSession);
  }
});

test("update says how a locally built tool is updated", async () => {
  const result = await run("update");
  assert.equal(result.code, 0);
  assert.match(result.stdout, /nothing is downloaded from a package registry/);
  assert.match(result.stdout, /run build/);
});
