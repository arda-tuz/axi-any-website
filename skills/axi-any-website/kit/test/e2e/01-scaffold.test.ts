import assert from "node:assert/strict";
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { exec } from "axi-site-kit/testing";
import { forgetProject, isolatedEnv, KIT, KIT_VERSION, newProjectFolder, rememberProject, runIn, SITE } from "./support.ts";

const CREATE = join(KIT, "bin", "create-site-axi");
const project = newProjectFolder();
const env = isolatedEnv(project.home);

test("create-site-axi refuses bad input with exit 2 and says what is valid", async () => {
  const unknown = await exec(CREATE, ["bookshop", "--url", SITE.origin, "--out", project.root, "--force"], { env });
  assert.equal(unknown.code, 2);
  assert.match(unknown.stdout, /error: unknown flag --force/);
  assert.match(unknown.stdout, /valid flags: --url, --out, --name, --no-install, --help/);

  const noUrl = await exec(CREATE, ["bookshop", "--out", project.root], { env });
  assert.equal(noUrl.code, 2);
  assert.match(noUrl.stdout, /--url <origin> is required/);

  const badName = await exec(CREATE, ["Book Shop", "--url", SITE.origin, "--out", project.root], { env });
  assert.equal(badName.code, 2);

  const taken = join(project.home, "taken");
  mkdirSync(taken);
  writeFileSync(join(taken, "notes.txt"), "mine");
  const nonEmpty = await exec(CREATE, ["bookshop", "--url", SITE.origin, "--out", taken], { env });
  assert.equal(nonEmpty.code, 2);
  assert.match(nonEmpty.stdout, /exists and is not empty/);
  assert.deepEqual(readdirSync(taken), ["notes.txt"]);
  assert.equal(existsSync(project.root), false);

  const help = await exec(CREATE, ["--help"], { env });
  assert.equal(help.code, 0);
  assert.match(help.stdout, /usage: "?create-site-axi <site-name> --url <origin> --out <dir>/);
});

test("create-site-axi refuses a command name that is already in use on the machine, and says where", async () => {
  const other = newProjectFolder();
  const otherEnv = isolatedEnv(other.home);
  const attempt = () => exec(CREATE, ["shop", "--url", "https://shop.example", "--out", other.root, "--no-install"], { env: otherEnv });

  // 1. A state folder of that name: the new tool would start with that tool's session and saved settings.
  const state = join(other.home, ".config", "shop-axi");
  mkdirSync(state, { recursive: true });
  writeFileSync(join(state, "settings.json"), JSON.stringify({ concurrency: 2 }));
  const first = await attempt();
  assert.equal(first.code, 2, first.stdout);
  assert.match(first.stdout, /the command name shop-axi is already in use on this machine: state folder .*\.config\/shop-axi/);
  assert.match(first.stdout, /code: VALIDATION_ERROR/);
  assert.match(first.stdout, /Choose another site name/);
  // The way to a second checkout of the same tool is named: its own state folder, through the environment.
  assert.match(first.stdout, /set SHOP_AXI_HOME=<another folder>/);
  assert.equal(existsSync(other.root), false, "the refusal still wrote a project");
  const second_home = join(other.home, "second-state");
  const withOwnState = await exec(CREATE, ["shop", "--url", "https://shop.example", "--out", other.root, "--no-install"], { env: { ...otherEnv, SHOP_AXI_HOME: second_home } });
  assert.equal(withOwnState.code, 0, withOwnState.stdout);
  rmSync(other.root, { recursive: true });
  rmSync(state, { recursive: true });

  // 2. An installed command (a link whose target is gone counts) and a skill folder.
  mkdirSync(join(other.home, ".local", "bin"), { recursive: true });
  symlinkSync(join(other.home, "gone", "shop-axi.js"), join(other.home, ".local", "bin", "shop-axi"));
  mkdirSync(join(other.home, ".claude", "skills", "shop-axi-maintain"), { recursive: true });
  const second = await attempt();
  assert.equal(second.code, 2);
  assert.match(second.stdout, /installed command .*\.local\/bin\/shop-axi/);
  assert.match(second.stdout, /skill folder .*\.claude\/skills\/shop-axi-maintain/);
  assert.equal(existsSync(other.root), false);

  // 3. A command of that name anywhere on PATH.
  rmSync(join(other.home, ".local"), { recursive: true });
  rmSync(join(other.home, ".claude"), { recursive: true });
  const elsewhere = join(other.home, "tools");
  mkdirSync(elsewhere);
  writeFileSync(join(elsewhere, "shop-axi"), "#!/bin/sh\n");
  const third = await exec(CREATE, ["shop", "--url", "https://shop.example", "--out", other.root, "--no-install"], { env: { ...otherEnv, PATH: `${elsewhere}:${process.env.PATH ?? ""}` } });
  assert.equal(third.code, 2);
  assert.match(third.stdout, /installed command .*tools\/shop-axi/);
  rmSync(join(other.root, ".."), { recursive: true, force: true });
});

test("--no-install writes the files and the vendored kit, and says what is left to run", async () => {
  const bare = join(project.home, "bare");
  const created = await exec(CREATE, ["river-maps", "--url", "http://localhost:8080", "--out", bare, "--name", "River Maps", "--no-install"], { env });
  assert.equal(created.code, 0, created.stdout + created.stderr);
  assert.match(created.stdout, /command: river-maps-axi/);
  assert.match(created.stdout, /next\[3\]: npm install,/);
  assert.ok(existsSync(join(bare, "bin", "river-maps-axi.ts")));
  assert.ok(existsSync(join(bare, "vendor", `axi-site-kit-${KIT_VERSION}.tgz`)));
  assert.equal(existsSync(join(bare, "node_modules")), false);
  const site = readFileSync(join(bare, "src", "site.ts"), "utf8");
  assert.match(site, /id: "river-maps",\n  name: "River Maps",\n  bin: "river-maps-axi",/);
  assert.match(site, /origin: "http:\/\/localhost:8080",/);
});

test("a project for another site name and origin is green too, by the steps the scaffolder printed", { timeout: 300_000 }, async () => {
  const bare = { root: join(project.home, "bare"), home: project.home };
  assert.equal((await runIn(bare, "npm", ["install"])).code, 0);
  assert.equal((await runIn(bare, "npm", ["run", "build:skills"])).code, 0);
  assert.equal((await runIn(bare, "npm", ["run", "baseline"])).code, 0);
  const check = await runIn(bare, "npm", ["run", "check"]);
  assert.equal(check.code, 0, check.stdout.slice(-4000) + check.stderr.slice(-2000));
  assert.match(check.stdout, /check: verify-params\nresult: ok/);
  const version = await runIn(bare, process.execPath, [join(bare.root, "dist", "bin", "river-maps-axi.js"), "--help"]);
  assert.match(version.stdout, /Agent-facing CLI for River Maps/);
});

test("create-site-axi writes a complete project", async () => {
  forgetProject();
  const created = await exec(CREATE, [SITE.name, "--url", `${SITE.origin}/some/page?x=1`, "--out", project.root], { env });
  assert.equal(created.code, 0, created.stdout + created.stderr);
  assert.match(created.stdout, /command: bookshop-axi/);
  assert.match(created.stdout, /origin: "https:\/\/bookshop\.example"/);
  for (const path of [
    "bin/bookshop-axi.ts",
    "src/site.ts",
    "src/api.ts",
    "src/cli.ts",
    "src/skill.ts",
    "src/version.ts",
    "src/features/books/api.ts",
    "src/features/books/commands.ts",
    "src/features/books/fake.ts",
    "src/features/books/books.test.ts",
    "src/features/books/parity.md",
    "src/features/books/needs-browser.md",
    "src/features/books/fixtures/books-list.json",
    "fixtures/me.json",
    "contract/baseline.json",
    "contract/params-allowlist.json",
    "docs/web-parity.md",
    "docs/needs-browser.md",
    "docs/api-notes.md",
    "skills/bookshop-axi/SKILL.md",
    "skills/bookshop-axi/needs-browser.md",
    "skills/bookshop-axi/coverage.json",
    "skills/bookshop-axi-maintain/SKILL.md",
    "test/e2e/harness.ts",
    "test/e2e/site.test.ts",
    `vendor/axi-site-kit-${KIT_VERSION}.tgz`,
    "package.json",
    "README.md",
    "PROGRESS.md",
    ".gitignore",
    "node_modules/axi-site-kit/docs/fixture-format.md",
  ]) {
    assert.ok(existsSync(join(project.root, path)), `${path} is missing`);
  }
  rememberProject(project);
});

test("the project ignores captures and session files, and carries the phase ledger, the scope and the gates templates", () => {
  const read = (...parts: string[]): string => readFileSync(join(project.root, ...parts), "utf8");
  const ignored = read(".gitignore").split("\n");
  for (const line of [".recon/", "*.har", "/session*.json", "/settings.json", "cookies.txt", "/storage-state*.json", ".env", ".site-kit/"]) assert.ok(ignored.includes(line), `.gitignore lacks ${line}`);
  // Nothing the project needs is caught by those patterns.
  for (const dir of [join(project.root, "fixtures"), join(project.root, "src", "features", "books", "fixtures")]) for (const name of readdirSync(dir)) assert.doesNotMatch(name, /^(session|cookies|settings|storage-state)/);

  const phases = [...read("PROGRESS.md").matchAll(/^\| (\d) \| ([^|]+) \|/gm)].map((m) => `${m[1]} ${(m[2] as string).trim()}`);
  assert.deepEqual(phases, ["0 Scope and scaffold", "1 Foundation and session", "2 Inventory", "3 Build the groups", "4 Remove the example", "5 Stop rule and honesty gates", "6 Drift kit", "7 Install and hand over"]);
  for (const name of ["npm run check:final", "npm run test:group -- <group>", "bookshop-axi auth import --browser any", "bookshop-axi discover --write", "bookshop-axi setup install", "bookshop-axi coverage", "npx site-kit live-check <row id> -- bookshop-axi <command...>"]) assert.ok(read("PROGRESS.md").includes(name), `PROGRESS.md does not name \`${name}\``);
  for (const heading of ["## Purpose", "## Terms", "## Test area"]) assert.ok(read("docs", "scope.md").includes(heading), `docs/scope.md lacks ${heading}`);
  // The whole inventory is the scope: nothing marks a feature as more wanted than another.
  for (const file of [read("docs", "scope.md"), read("docs", "web-parity.md"), read("PROGRESS.md"), read("README.md")]) assert.doesNotMatch(file, /must[-_ ]have|out of scope|\bpartial\b/i);
  assert.match(read("docs", "gates.md"), /\| Gate \| Date \| Who ran it \| Tasks or scope \| Result \| What was fixed \|/);
  for (const gate of ["Self trial", "Fresh-agent trial", "Adversarial review", "Planted shape change"]) assert.match(read("docs", "gates.md"), new RegExp(`\\| ${gate}[^|]*\\| not run \\|`));
  assert.equal(JSON.parse(read("package.json")).scripts["check:final"], "npm run check && site-kit verify-parity --final");
});

test("no placeholder of the template is left in the project", () => {
  const left: string[] = [];
  const walk = (dir: string): void => {
    for (const name of readdirSync(dir)) {
      if (name === "node_modules" || name === "vendor" || name === "dist") continue;
      const path = join(dir, name);
      if (statSync(path).isDirectory()) walk(path);
      else if (/__[A-Z][A-Z_]*__/.test(readFileSync(path, "utf8")) || /__[A-Z][A-Z_]*__/.test(name)) left.push(path);
    }
  };
  walk(project.root);
  assert.deepEqual(left, []);
});

test("the generated project passes its own `npm run check`", { timeout: 300_000 }, async () => {
  const check = await runIn(project, "npm", ["run", "check"]);
  assert.equal(check.code, 0, check.stdout.slice(-4000) + check.stderr.slice(-2000));
  for (const name of ["skill freshness", "baseline freshness", "verify-skill", "verify-parity", "verify-params"]) {
    assert.match(check.stdout, new RegExp(`check: ${name}\\nresult: ok`), `${name} did not report ok`);
  }
  assert.match(check.stdout, /ℹ fail 0/);
  assert.ok(existsSync(join(project.root, "dist", "bin", "bookshop-axi.js")));
});

test("both generated skills open with frontmatter any YAML reader accepts", () => {
  for (const name of ["bookshop-axi", "bookshop-axi-maintain"]) {
    const text = readFileSync(join(project.root, "skills", name, "SKILL.md"), "utf8");
    const frontmatter = /^---\n([\s\S]*?)\n---\n/.exec(text)?.[1] ?? "";
    const lines = frontmatter.split("\n");
    assert.equal(lines[0], `name: ${name}`);
    // The description holds colons and backticks: it must be a quoted scalar, which a JSON string is.
    const description = /^description: (".*")$/.exec(lines[1] ?? "")?.[1];
    assert.ok(description, `the description of ${name} is not a quoted string`);
    assert.ok((JSON.parse(description) as string).length > 80);
    assert.deepEqual(lines.slice(2), ["metadata:", '  version: "0.1.0"']);
  }
});

test("the stop rule of the build fails on a fresh scaffold: the example is still there", async () => {
  const final = await runIn(project, process.execPath, [join(project.root, "node_modules", "axi-site-kit", "dist", "bin", "site-kit.js"), "verify-parity", "--final"]);
  assert.equal(final.code, 1);
  assert.match(final.stdout, /a row of the scaffold's example remains: delete the example group/);
  assert.match(final.stdout, /`bookshop-axi books rename` is one of the scaffold's example commands and is still there/);
  // And a row that is still open stops it too.
  assert.match(final.stdout, /Put a book on the wish list.{1,3}: the row is still `open`/);
});
