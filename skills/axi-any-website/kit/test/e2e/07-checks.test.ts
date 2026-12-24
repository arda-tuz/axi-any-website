import assert from "node:assert/strict";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { after, afterEach, before, test } from "node:test";
import { BOOKS, copyOf, dropCopy, edit, openWorld, problemsOf, runIn, siteKit, theProject, type Project } from "./support.ts";

/**
 * Each check of a generated project must FAIL when the thing it guards is broken. Every test
 * here plants one defect in a copy of the scaffolded project (which is green) and expects the
 * check to name it. A copy is restored to its green state before the next defect goes in.
 */
let copy: Project;
const file = (...parts: string[]): string => join(copy.root, ...parts);
const snapshot = new Map<string, string>();
const remember = (path: string): void => void (snapshot.has(path) || snapshot.set(path, readFileSync(path, "utf8")));
const plant = (path: string, change: (text: string) => string): void => {
  remember(path);
  edit(path, change);
};
const restore = (): void => {
  for (const [path, text] of snapshot) writeFileSync(path, text);
  snapshot.clear();
};
const PARITY = (): string => file(BOOKS, "parity.md");
const RENAME_ROW = /^\| book-rename \| Rename a book \|.*$/m;
const row = (status: string, evidence: string): string => `| book-rename | Rename a book | Book page, the pencil next to the title | \`bookshop-axi books rename <id> --title <text>\` | ${status} | ${evidence} |`;
const TODAY = new Date().toISOString().slice(0, 10);
const daysAgo = (days: number): string => new Date(Date.now() - days * 86_400_000).toISOString().slice(0, 10);
const RECORD = (): string => file("docs", "live-checks", "book-rename.json");
/** A live-check record as `site-kit live-check` writes it, for the rename row. */
const record = (change: Record<string, unknown> = {}): void => {
  mkdirSync(file("docs", "live-checks"), { recursive: true });
  writeFileSync(RECORD(), JSON.stringify({ live_check_version: 1, row: "book-rename", command: ["bookshop-axi", "books", "rename", "b-104", "--title", "x", "--dry-run"], date: TODAY, origin: "https://bookshop.example", exit_code: 0, requests: 2, writes: 1, output: { bytes: 10, lines: 1, sha256: "0".repeat(64), shape: {} }, ...change }));
};
const TEST = 'test: "books rename previews, applies with one request, and shows before and after with --diff"';

before(() => {
  copy = copyOf(theProject());
});

// A failed assertion must not leave its defect behind for the next test.
afterEach(() => {
  restore();
  rmSync(file("docs", "live-checks"), { recursive: true, force: true });
});

after(() => {
  dropCopy(copy);
});

test("the copy starts green: every check passes on it", async () => {
  for (const args of [["skill", "--check"], ["baseline", "--check"], ["verify-skill"], ["verify-parity"], ["verify-params"]]) {
    const result = await siteKit(copy, args);
    assert.equal(result.code, 0, `${args.join(" ")}: ${result.stdout}`);
    assert.match(result.stdout, /result: ok/);
  }
});

test("skill --check fails when a command changed and the skill was not regenerated", async () => {
  plant(file(BOOKS, "commands.ts"), (text) => text.replace('summary: "Change the title of a book"', 'summary: "Give a book another title"'));
  const stale = await siteKit(copy, ["skill", "--check"]);
  assert.equal(stale.code, 1);
  assert.match(problemsOf(stale), /skills\/bookshop-axi\/SKILL\.md is stale/);
  assert.match(stale.stdout, /npm run build:skills/);

  remember(file("skills", "bookshop-axi", "SKILL.md"));
  assert.equal((await siteKit(copy, ["skill"])).code, 0);
  assert.match(readFileSync(file("skills", "bookshop-axi", "SKILL.md"), "utf8"), /Give a book another title/);
  assert.equal((await siteKit(copy, ["skill", "--check"])).code, 0);
  restore();
});

test("skill --check fails when a skill was edited by hand, the maintain skill included", async () => {
  plant(file("skills", "bookshop-axi-maintain", "SKILL.md"), (text) => text.replace("## 4. Verify", "## 4. Verify (optional)"));
  const stale = await siteKit(copy, ["skill", "--check"]);
  assert.equal(stale.code, 1);
  assert.match(problemsOf(stale), /skills\/bookshop-axi-maintain\/SKILL\.md is stale/);
  restore();
});

test("verify-skill fails when a skill names a command or a flag that does not exist", async () => {
  plant(file("skills", "bookshop-axi", "SKILL.md"), (text) => `${text}\nTo remove a book run \`bookshop-axi books burn b-101\`, and sort with \`bookshop-axi books list --sort title\`.\n\n\`\`\`sh\nbookshop-axi wishlist\nbookshop-axi auth import --password hunter2\n\`\`\`\n`);
  const result = await siteKit(copy, ["verify-skill"]);
  assert.equal(result.code, 1);
  assert.match(result.stdout, /FAIL: 4 problems/);
  assert.match(problemsOf(result), /names a subcommand that does not exist: `books burn`/);
  assert.match(problemsOf(result), /shows `books list` with a flag it does not have: --sort/);
  assert.match(problemsOf(result), /names a command that does not exist: `wishlist`/);
  assert.match(problemsOf(result), /shows `auth import` with a flag it does not have: --password/);
  restore();
});

test("verify-skill fails when --version and package.json name two versions", async () => {
  const file = join(copy.root, "package.json");
  const good = readFileSync(file, "utf8");
  writeFileSync(file, good.replace(/"version": "[^"]+"/, '"version": "9.9.9"'));
  try {
    const result = await siteKit(copy, ["verify-skill"]);
    assert.equal(result.code, 1);
    assert.match(result.stdout, /src\/version\.ts says 0\.1\.0, package\.json 9\.9\.9/);
  } finally {
    writeFileSync(file, good);
  }
});

test("verify-skill fails when a command is missing from the usage skill", async () => {
  plant(file("skills", "bookshop-axi", "SKILL.md"), (text) => text.split("\n").filter((line) => !line.includes("books sample")).join("\n"));
  const result = await siteKit(copy, ["verify-skill"]);
  assert.equal(result.code, 1);
  assert.match(problemsOf(result), /the usage skill never shows `bookshop-axi books sample`/);
  restore();
});

test("verify-parity accepts a covered row only with a command, fixtures, a test and a live-check record of that date", async () => {
  const check = async (status: string, evidence: string, args: string[] = ["verify-parity"]) => {
    plant(PARITY(), (text) => text.replace(RENAME_ROW, row(status, evidence)));
    const result = await siteKit(copy, args);
    restore();
    return result;
  };
  record();
  const good = await check("covered", `fixtures: book-rename, book-get; ${TEST}; live: ${TODAY}`);
  assert.equal(good.code, 0, good.stdout);
  assert.match(good.stdout, /8 feature rows hold \(1 covered, 4 built, 1 needs-role, 1 needs-browser, 1 open\)/);

  const cases: Array<[status: string, evidence: string, problem: RegExp]> = [
    ["done", `fixtures: book-rename; ${TEST}; live: ${TODAY}`, /status "done" is not one of: covered \| built \| needs-role \| needs-browser \| open/],
    // The statuses of the old model are gone: a feature is done in one of four ways, or it is open.
    ["partial: the title only", `fixtures: book-rename; ${TEST}`, /status "partial: the title only" is not one of/],
    ["out of scope: the user said so", "", /status "out of scope: the user said so" is not one of/],
    ["not possible over HTTP: the page signs each request", "", /is not one of/],
    ["covered", `fixtures: book-rename; live: ${TODAY}`, /no test in the evidence/],
    ["covered", `fixtures: book-rename; test: "a test nobody wrote"; live: ${TODAY}`, /names the test "a test nobody wrote", which is in no end-to-end test file/],
    ["covered", `${TEST}; live: ${TODAY}`, /no fixture ids in the evidence/],
    ["covered", `fixtures: book-rename, book-delete; ${TEST}; live: ${TODAY}`, /names fixture "book-delete", which is in no fixtures folder/],
    ["covered", `fixtures: book-rename; ${TEST}`, /no live comparison in the evidence \(`live: YYYY-MM-DD`\)/],
    ["covered", `fixtures: book-rename; ${TEST}; live: yesterday`, /"live: yesterday" is not a date \(YYYY-MM-DD\)/],
    ["covered", `fixtures: book-rename; ${TEST}; live: 2026-02-31`, /"live: 2026-02-31" is not a date/],
    ["covered", `fixtures: book-rename; ${TEST}; live: skipped (irreversible)`, /is not a date/],
    ["covered", `fixtures: book-rename; ${TEST}; live: 2999-01-01`, /dated in the future/],
    ["covered", `fixtures: book-rename; ${TEST}; live: 2019-01-01`, /the live comparison of 2019-01-01 is older than 90 days/],
    ["covered", `fixtures: book-rename; ${TEST}; live: ${daysAgo(3)}`, new RegExp(`the evidence says \`live: ${daysAgo(3)}\`, but docs/live-checks/book-rename\\.json was recorded on ${TODAY}`)],
    ["covered: mostly", `fixtures: book-rename; ${TEST}; live: ${TODAY}`, /`covered` takes no qualification/],
    // built: tested against the fake, and exactly one of three reasons why nothing can be compared live.
    ["built", `fixtures: book-rename; ${TEST}`, /`built` names why no live comparison is possible, one of: no-live-instance \| account-change \| reaches-people/],
    ["built: no time", `fixtures: book-rename; ${TEST}`, /`built` names why no live comparison is possible/],
    ["built: no-test-area", `fixtures: book-rename; ${TEST}`, /`built` names why no live comparison is possible/],
    ["built: account-change", `fixtures: book-rename`, /no test in the evidence/],
    ["built: reaches-people", TEST, /no fixture ids in the evidence/],
    ["needs-role", "", /`needs-role` needs its reason after a colon/],
    ["needs-browser: the page draws it on a canvas", "", /`needs-browser` takes nothing after it/],
    ["needs-browser", "", /no section `## book-rename: <feature>` in the needs-browser file/],
  ];
  for (const [status, evidence, problem] of cases) {
    const result = await check(status, evidence);
    assert.equal(result.code, 1, `${status} / ${evidence} passed`);
    assert.match(problemsOf(result), problem);
  }

  for (const reason of ["no-live-instance", "account-change: it renames the account's own shelf", "reaches-people"]) {
    const built = await check(`built: ${reason}`, `fixtures: book-rename; ${TEST}`);
    assert.equal(built.code, 0, built.stdout);
  }
  // A row that is not built names no command; and the command that exists then has no row of its own.
  const role = await check("needs-role: only the shop owner may rename; this account's book page shows no pencil", "");
  assert.equal(role.code, 1, "a command without a built row was accepted");
  assert.match(problemsOf(role), /"Rename a book": a `needs-role` row names no command \(the command cell stays empty\): a feature that has a command is `covered` or `built`/);
  assert.match(problemsOf(role), /`bookshop-axi books rename` is in no row of a parity document: it was never compared with the page/);

  // The date is only as good as its record: no record, a failed run, another row's command, a test address.
  const live = `fixtures: book-rename; ${TEST}; live: ${TODAY}`;
  rmSync(RECORD());
  assert.match(problemsOf(await check("covered", live)), /there is no live-check record docs\/live-checks\/book-rename\.json: run `npx site-kit live-check book-rename -- bookshop-axi <command\.\.\.>`/);
  record({ exit_code: 1 });
  assert.match(problemsOf(await check("covered", live)), /records a run that failed \(exit code 1\)/);
  record({ command: ["bookshop-axi", "books", "view", "b-104"] });
  assert.match(problemsOf(await check("covered", live)), /records `bookshop-axi books view \.\.\.`, which is not a command of this row/);
  record({ requests: 0, writes: 0 });
  assert.match(problemsOf(await check("covered", live)), /records a run that sent no request to the site \(a help page, a usage error\): it compared nothing/);
  // A dry run of a write command changed nothing: the write itself was never compared.
  record({ command: ["bookshop-axi", "books", "rename", "b-104", "--title", "x", "--dry-run"], requests: 1, writes: 0 });
  assert.match(problemsOf(await check("covered", live)), /records a run of a write command that changed nothing \(a dry run or a no-op\)/);
  record({ origin: "http://127.0.0.1:4000" });
  assert.match(problemsOf(await check("covered", live)), /records a run against http:\/\/127\.0\.0\.1:4000, not against https:\/\/bookshop\.example/);

  // A command that never sends a request can be covered, by a record that says so; such a record must not have sent one.
  record({ requests: 0, writes: 0, local: true });
  assert.equal((await check("covered", `fixtures: none; ${TEST}; live: ${TODAY}`)).code, 0);
  record({ requests: 2, writes: 0, local: true });
  assert.match(problemsOf(await check("covered", `fixtures: none; ${TEST}; live: ${TODAY}`)), /says the command is local, and that it sent 2 requests/);
  record();
  assert.match(problemsOf(await check("covered", `fixtures: none; ${TEST}; live: ${TODAY}`)), /`fixtures: none` is for a covered command that sends no request, recorded with `npx site-kit live-check book-rename --local -- bookshop-axi <command\.\.\.>`/);

  // Rows need their id; and the whole inventory is the scope, so no column marks a row as wanted more than another.
  plant(PARITY(), (text) => text.replace(RENAME_ROW, row("covered", live).replace("| book-rename |", "| Book Rename |")));
  const marks = await siteKit(copy, ["verify-parity"]);
  restore();
  assert.match(problemsOf(marks), /the id "Book Rename" must be a short name/);
  plant(PARITY(), (text) => text.replace("| ID | Feature | Where on the page | Command |", "| ID | Feature | Where on the page | must_have | Command |").replace(/^\| (book[a-z-]*) \| ([^|]+) \| ([^|]+) \|/gm, "| $1 | $2 | $3 | yes |"));
  const column = await siteKit(copy, ["verify-parity"]);
  restore();
  assert.match(problemsOf(column), /the column "must_have" is gone: the whole inventory is the scope/);
});

test("site-kit live-check runs the project's command, stores a record without the output, and only that record makes a live date count", async () => {
  const live = (): string => row("covered", `fixtures: book-rename; ${TEST}; live: ${TODAY}`);
  plant(PARITY(), (text) => text.replace(RENAME_ROW, live()));
  assert.equal((await siteKit(copy, ["verify-parity"])).code, 1, "a live date without a record was accepted");

  // Not the project's command, an unknown row, a command of another row: refused before anything runs.
  const foreign = await siteKit(copy, ["live-check", "book-rename", "--", "ls", "-la"]);
  assert.equal(foreign.code, 1);
  assert.match(foreign.stdout, /this runs the project's own command/);
  assert.match(problemsOf(await siteKit(copy, ["live-check", "no-such-row", "--", "bookshop-axi", "books"])), /no parity document has a feature row with the id "no-such-row"/);
  assert.match(problemsOf(await siteKit(copy, ["live-check", "book-rename", "--", "bookshop-axi", "books", "view", "b-104"])), /is not a command of row "book-rename"/);
  // A run against a test address is not a live check.
  const redirected = await runIn(copy, process.execPath, [join(copy.root, "node_modules", "axi-site-kit", "dist", "bin", "site-kit.js"), "live-check", "book-rename", "--", "bookshop-axi", "books", "rename", "--help"], { BOOKSHOP_AXI_BASE_URL: "http://127.0.0.1:1" });
  assert.equal(redirected.code, 1);
  assert.match(redirected.stdout, /BOOKSHOP_AXI_BASE_URL is set, so the command would not reach https:\/\/bookshop\.example/);
  assert.equal(existsSync(RECORD()), false);

  // A real run (the command's help needs no site, so it can run here): the output is shown, the record holds its shape and hash only.
  const ran = await siteKit(copy, ["live-check", "book-rename", "--", "bookshop-axi", "books", "rename", "--help"]);
  assert.equal(ran.code, 0, ran.stdout);
  assert.match(ran.stdout, /usage: "bookshop-axi books rename/);
  assert.match(ran.stdout, /record: docs\/live-checks\/book-rename\.json/);
  // A help page reaches no site: the record says so, and the parity check does not take it for a comparison.
  assert.match(ran.stdout, /The command sent no request to the site .*: this record is no evidence of a live comparison/);
  const stored = JSON.parse(readFileSync(RECORD(), "utf8"));
  assert.deepEqual(Object.keys(stored).sort(), ["command", "date", "downloads", "exit_code", "hosts", "live_check_version", "origin", "output", "requests", "row", "writes"]);
  assert.equal(stored.requests, 0);
  assert.deepEqual(stored.command, ["bookshop-axi", "books", "rename", "--help"]);
  assert.equal(stored.date, TODAY);
  assert.equal(stored.exit_code, 0);
  assert.match(stored.output.sha256, /^[a-f0-9]{64}$/);
  assert.equal(stored.output.shape.usage, "string");
  assert.ok(!JSON.stringify(stored).includes("Change the title of a book"), "the record holds text of the output");
  assert.match(problemsOf(await siteKit(copy, ["verify-parity"])), /records a run that sent no request to the site/);
  // The same record with what a real run against the site leaves behind is accepted.
  writeFileSync(RECORD(), JSON.stringify({ ...stored, requests: 3, writes: 1 }));
  assert.equal((await siteKit(copy, ["verify-parity"])).code, 0, "the row with its record was refused");

  // --local: the builder says the command sends nothing, the record carries that, and the row may then be covered without fixtures.
  const local = await siteKit(copy, ["live-check", "book-rename", "--local", "--", "bookshop-axi", "books", "rename", "--help"]);
  assert.equal(local.code, 0, local.stdout);
  assert.match(local.stdout, /cite the record in the row's evidence: fixtures: none; live: /);
  assert.equal(JSON.parse(readFileSync(RECORD(), "utf8")).local, true);
  writeFileSync(PARITY(), readFileSync(PARITY(), "utf8").replace("fixtures: book-rename;", "fixtures: none;"));
  assert.equal((await siteKit(copy, ["verify-parity"])).code, 0, "a local record was refused");

  // What the command was given stays out of the record: a value may be a name or a text somebody wrote.
  const given = await siteKit(copy, ["live-check", "book-rename", "--", "bookshop-axi", "books", "rename", "b-private", "--title=Ada's own title", "--dry-run", "--help"]);
  assert.equal(given.code, 0, given.stdout);
  const kept = readFileSync(RECORD(), "utf8");
  assert.deepEqual(JSON.parse(kept).command, ["bookshop-axi", "books", "rename", "<id>", "--title", "<text>", "--dry-run", "--help"]);
  assert.doesNotMatch(kept, /b-private|Ada/);

  // A failed run does not take the place of a record that worked.
  const beside = await siteKit(copy, ["live-check", "book-rename", "--", "bookshop-axi", "books", "rename"]);
  assert.equal(beside.code, 1);
  assert.match(beside.stdout, /nothing: the record of the run of \d{4}-\d{2}-\d{2}, which worked, stays/);
  assert.equal(readFileSync(RECORD(), "utf8"), kept);
  rmSync(RECORD());

  // Without one it is recorded as failed and is no evidence.
  const failed = await siteKit(copy, ["live-check", "book-rename", "--", "bookshop-axi", "books", "rename"]);
  assert.equal(failed.code, 1);
  assert.match(failed.stdout, /a failed run is no evidence/);
  assert.match(problemsOf(await siteKit(copy, ["verify-parity"])), /records a run that failed \(exit code 2\)/);
});

test("verify-parity fails for a row whose command does not exist and for a command that has no row", async () => {
  plant(PARITY(), (text) => text.replace(RENAME_ROW, row("built: no-live-instance", `fixtures: book-rename; ${TEST}`).replace("books rename <id> --title <text>", "books retitle <id> --name <text>")));
  const wrong = await siteKit(copy, ["verify-parity"]);
  assert.equal(wrong.code, 1);
  assert.match(problemsOf(wrong), /names a subcommand that does not exist: `books retitle`/);
  assert.match(problemsOf(wrong), /`bookshop-axi books rename` is in no row of a parity document: it was never compared with the page/);
  restore();

  plant(PARITY(), (text) => text.replace(RENAME_ROW, row("built: no-live-instance", `fixtures: book-rename; ${TEST}`).replace("--title <text>", "--name <text>")));
  const flag = await siteKit(copy, ["verify-parity"]);
  assert.equal(flag.code, 1);
  assert.match(problemsOf(flag), /shows `books rename` with a flag it does not have: --name/);
  restore();
});

test("a needs-browser row needs a complete section in the needs-browser file, and a section needs its row", async () => {
  const BROWSER = file(BOOKS, "needs-browser.md");
  // A field that is missing, a field that is empty, steps that are not numbered: each is named.
  plant(BROWSER, (text) => text.replace(/^verify: .*\n/m, "").replace(/^inputs: .*$/m, "inputs:").replace(/^(\d)\. /gm, "- "));
  const broken = problemsOf(await siteKit(copy, ["verify-parity"]));
  restore();
  assert.match(broken, /src\/features\/books\/needs-browser\.md:\d+ "book-read-online": `steps:` needs at least one numbered step/);
  assert.match(broken, /"book-read-online": the field `inputs:` is missing or empty/);
  assert.match(broken, /"book-read-online": the field `verify:` is missing or empty/);

  // The row without its section, and the section without its row.
  plant(BROWSER, (text) => text.replace("## book-read-online:", "## book-read-offline:"));
  const moved = problemsOf(await siteKit(copy, ["verify-parity"]));
  restore();
  assert.match(moved, /"Read the first chapter in the page's reader": no section `## book-read-online: <feature>` in the needs-browser file/);
  assert.match(moved, /src\/features\/books\/needs-browser\.md:\d+: the section "book-read-offline" has no row in a parity document/);

  // A section for a row that is not `needs-browser` contradicts the row.
  plant(BROWSER, (text) => text.replace("## book-read-online:", "## book-wishlist:"));
  const other = problemsOf(await siteKit(copy, ["verify-parity"]));
  restore();
  assert.match(other, /the needs-browser file has a section for this row \(src\/features\/books\/needs-browser\.md:\d+\), but its status is `open`/);

  // A row that belongs to no group has its row in docs/web-parity.md and its section in docs/needs-browser.md.
  plant(file("docs", "web-parity.md"), (text) => `${text}| site-chat | Talk to the shop in the chat window | Every page, the bubble in the corner | | needs-browser | |\n`);
  assert.match(problemsOf(await siteKit(copy, ["verify-parity"])), /"Talk to the shop in the chat window": no section `## site-chat: <feature>`/);
  plant(file("docs", "needs-browser.md"), (text) => `${text}\n## site-chat: Talk to the shop in the chat window\n\nwhere: Every page, the bubble in the corner\nwhy: The chat runs over a socket that the page's own script opens and signs.\nsteps:\n1. Open any page and click the bubble.\n2. Type the message and press Enter.\ninputs: The message.\nverify: The message appears in the chat window with a tick.\naxi_help: \`bookshop-axi books view <id>\` gives the book's id to quote.\n`);
  const whole = await siteKit(copy, ["verify-parity"]);
  assert.equal(whole.code, 0, whole.stdout);
  assert.match(whole.stdout, /9 feature rows hold \(5 built, 1 needs-role, 2 needs-browser, 1 open\)/);
  restore();
});

test("the stop rule fails while a row is open or the example remains, and an empty inventory is no pass", async () => {
  const final = problemsOf(await siteKit(copy, ["verify-parity", "--final"]));
  assert.match(final, /"Put a book on the wish list": the row is still `open`: build it, or close it as `needs-role: <why>` or `needs-browser`/);
  assert.match(final, /a row of the scaffold's example remains: delete the example group/);
  // The ordinary check lets an open row stand: it is the inventory.
  assert.equal((await siteKit(copy, ["verify-parity"])).code, 0);

  // A command cannot escape the stop rule by dropping its example mark: it then is an ordinary built row, and the open row still stops the build.
  plant(file(BOOKS, "commands.ts"), (text) => text.replaceAll("    example: true,\n", ""));
  const unmarked = problemsOf(await siteKit(copy, ["verify-parity", "--final"]));
  restore();
  assert.doesNotMatch(unmarked, /scaffold's example/);
  assert.match(unmarked, /the row is still `open`/);
});

test("the usage skill ships what needs a browser and the coverage, kept fresh with the skill; `coverage` reads it without the project's sources", async () => {
  const shipped = readFileSync(file("skills", "bookshop-axi", "needs-browser.md"), "utf8");
  assert.match(shipped, /^<!-- Generated by `site-kit skill`/);
  assert.match(shipped, /## book-read-online: Read the first chapter in the page's reader\n\nwhere: .+\nwhy: .+\nsteps:\n1\. .+\n2\. .+\n3\. .+\ninputs: .+\nverify: .+\naxi_help: .+\n/);
  const skill = readFileSync(file("skills", "bookshop-axi", "SKILL.md"), "utf8");
  assert.match(skill, /cannot do over plain HTTP is in `needs-browser\.md`, next to this file, with the browser steps for each feature; `bookshop-axi coverage --json` returns the same as data/);

  // A row that changes its status, or a section that changes, makes the shipped files stale: the skill check says which.
  plant(file(BOOKS, "parity.md"), (text) => text.replace("| | open | |", "| | needs-role: the heart is shown to members of the reading club only | |"));
  plant(file(BOOKS, "needs-browser.md"), (text) => text.replace("inputs: The book id.", "inputs: The book id, and a browser that is signed in."));
  const stale = await siteKit(copy, ["skill", "--check"]);
  assert.equal(stale.code, 1);
  assert.equal(problemsOf(stale), "skills/bookshop-axi/needs-browser.md is stale\nskills/bookshop-axi/coverage.json is stale");
  for (const name of ["needs-browser.md", "coverage.json"]) remember(file("skills", "bookshop-axi", name));
  assert.equal((await siteKit(copy, ["skill"])).code, 0);
  assert.equal((await siteKit(copy, ["skill", "--check"])).code, 0);

  // The installed tool answers from the shipped file alone: no request, no session, and the sources may be gone.
  const world = await openWorld(copy.root);
  try {
    rmSync(file("src"), { recursive: true });
    rmSync(file("docs"), { recursive: true });
    const text = await world.run(["coverage"]);
    assert.equal(text.code, 0, text.stdout);
    assert.match(text.stdout, /features: 8/);
    assert.match(text.stdout, /needs-role,2,this account lacks the permission/);
    assert.match(text.stdout, /book-wishlist,Put a book on the wish list,the heart is shown to members of the reading club only/);
    const data = (await world.run(["coverage", "--json"])).json();
    assert.deepEqual(data.counts.map((c: { status: string; rows: number }) => [c.status, c.rows]), [["covered", 0], ["built", 5], ["needs-role", 2], ["needs-browser", 1], ["open", 0]]);
    assert.deepEqual(Object.keys(data.needs_browser[0]), ["id", "feature", "where", "why", "steps", "inputs", "verify", "axi_help"]);
    assert.equal(data.needs_browser[0].id, "book-read-online");
    assert.equal(data.needs_browser[0].steps.length, 3);
    assert.equal(data.needs_browser[0].inputs, "The book id, and a browser that is signed in.");
    assert.deepEqual(Object.keys(data.needs_role[0]), ["id", "feature", "reason"]);
    const built = (await world.run(["coverage", "--status", "built", "--json"])).json();
    assert.equal(built.rows.length, 5);
    assert.equal(built.rows[0].reason, "no-live-instance: the scaffold's bookshop is invented");
    assert.equal((await world.run(["coverage", "--status", "partial"])).code, 2);
    assert.equal(world.fake.requests.length, 0, "coverage sent a request");
  } finally {
    await world.close();
    dropCopy(copy);
    copy = copyOf(theProject());
    snapshot.clear();
  }
});

test("baseline --check fails when a fixture's response shape changed and the contracts were not rebuilt", async () => {
  plant(file("fixtures", "me.json"), (text) => {
    const fixture = JSON.parse(text);
    fixture.response.body.email_verified = true;
    fixture.response.shape.email_verified = "boolean";
    return `${JSON.stringify(fixture, null, 2)}\n`;
  });
  const stale = await siteKit(copy, ["baseline", "--check"]);
  assert.equal(stale.code, 1);
  assert.match(problemsOf(stale), /contract\/baseline\.json does not follow the operations and fixtures/);
  // The log of the last end-to-end run is older than the fixtures now: verify-params refuses to judge from it.
  const params = await siteKit(copy, ["verify-params"]);
  assert.equal(params.code, 1);
  assert.match(problemsOf(params), /the recorded end-to-end run is older than the build or the fixtures/);
  restore();
});

test("a fixture that does not follow the format is refused with its file name", async () => {
  plant(file("fixtures", "me.json"), (text) => {
    const fixture = JSON.parse(text);
    delete fixture.response.body.name;
    return `${JSON.stringify(fixture, null, 2)}\n`;
  });
  const result = await siteKit(copy, ["baseline", "--check"]);
  assert.equal(result.code, 1);
  assert.match(problemsOf(result), /me\.json: response\.body does not conform to response\.shape/);
  restore();
});

test("verify-params fails without a recorded run, and for a fixture or an operation nothing backs", async () => {
  const log = file(".site-kit", "received", "all", "run.json");
  remember(log);
  rmSync(log);
  const missing = await siteKit(copy, ["verify-params"]);
  assert.equal(missing.code, 1);
  assert.match(problemsOf(missing), /no end-to-end run was recorded \(\.site-kit\/received\/all\/run\.json is missing\)/);
  restore();

  // An operation the page was never captured sending. (The project source is read directly; the build is unchanged.)
  plant(file("src", "api.ts"), (text) => text.replace('  "page-home":', '  "book-delete": rest("DELETE", "/api/books/{id}", { summary: "delete a book" }),\n  "page-home":'));
  const unbacked = await siteKit(copy, ["verify-params"]);
  assert.equal(unbacked.code, 1);
  assert.match(problemsOf(unbacked), /operation book-delete: no fixture backs it, so nothing shows the page sends this request/);
  plant(file("contract", "params-allowlist.json"), () => JSON.stringify({ unbacked: [{ operation: "book-delete", reason: "ok" }] }));
  const lazy = await siteKit(copy, ["verify-params"]);
  assert.equal(lazy.code, 1);
  assert.match(problemsOf(lazy), /every entry needs a reason that explains it/);
  writeFileSync(file("contract", "params-allowlist.json"), JSON.stringify({ unbacked: [{ operation: "book-delete", reason: "Seen in the page's code, could not be captured without deleting a real book" }] }));
  assert.equal((await siteKit(copy, ["verify-params"])).code, 0);
  restore();
});

test("verify-params catches a command that sends other keys than the page did", { timeout: 180_000 }, async () => {
  const books = file(BOOKS, "commands.ts");
  // Three defects of the kind that slip through review: a dropped query key, an invented one, a renamed body key.
  plant(books, (text) => text.replace("query: { limit, offset, q }", 'query: { limit, q, sort: "title" }').replace("input: { path: { id }, body: { title } },", "input: { path: { id }, body: { name: title } },"));
  // A fourth one: the page sets two headers of its own that are not named x-..., and the CLI sends neither.
  plant(file(BOOKS, "fixtures", "book-rename.json"), (text) => text.replace('"x-csrf-token"', '"x-csrf-token", "csrf-token", "client-version", "user-agent", "sec-fetch-mode"'));
  // The project's own tests notice some of this too; the point here is what the check says by itself.
  await runIn(copy, "npm", ["test"]);
  // The project's rename test stops at its dry-run assertion, so the write itself is sent here, into the same recorded run.
  const world = await openWorld(copy.root, { log: true });
  await world.signIn();
  await world.run(["books", "rename", "b-104", "--title", "Sent with the wrong key"]);
  await world.close();
  const result = await siteKit(copy, ["verify-params"]);
  assert.equal(result.code, 1);
  assert.match(problemsOf(result), /fixture books-list: query\.offset \(missing\) - the page sends it, the CLI does not/);
  assert.match(problemsOf(result), /fixture books-list: query\.sort \(extra\) - the CLI sends it, the page did not/);
  assert.match(problemsOf(result), /fixture book-rename: body\.title \(missing\) - the page sends it, the CLI does not/);
  assert.match(problemsOf(result), /fixture book-rename: body\.name \(extra\) - the CLI sends it, the page did not/);
  // Every header the page's own code set is compared, whatever its name; what the HTTP runtime sets is not.
  assert.match(problemsOf(result), /fixture book-rename: header\.csrf-token \(missing\) - the page sends this header, the CLI does not/);
  assert.match(problemsOf(result), /fixture book-rename: header\.client-version \(missing\)/);
  assert.doesNotMatch(problemsOf(result), /header\.(user-agent|sec-fetch-mode|accept|content-type|cookie)/);

  // A deliberate difference is allowed with its reason; everything else still fails.
  plant(file("contract", "params-allowlist.json"), () =>
    JSON.stringify({
      allow: [
        { fixture: "books-list", key: "query.sort", kind: "extra", reason: "The page sorts in the browser; the API accepts the key and it saves a second request" },
        { fixture: "books-search", key: "query.sort", kind: "extra", reason: "Same as books-list: sorting on the server saves a request" },
      ],
    }),
  );
  const allowed = await siteKit(copy, ["verify-params"]);
  assert.equal(allowed.code, 1);
  assert.doesNotMatch(problemsOf(allowed), /query\.sort/);
  assert.match(problemsOf(allowed), /query\.offset \(missing\)/);

  // Back to the correct code: the allowlist entries excuse nothing now, and that is a failure too.
  writeFileSync(books, snapshot.get(books) as string);
  writeFileSync(file(BOOKS, "fixtures", "book-rename.json"), snapshot.get(file(BOOKS, "fixtures", "book-rename.json")) as string);
  const green = await runIn(copy, "npm", ["test"]);
  assert.equal(green.code, 0, green.stdout.slice(-2000));
  const stale = await siteKit(copy, ["verify-params"]);
  assert.equal(stale.code, 1);
  assert.match(problemsOf(stale), /the entry for books-list query\.sort \(extra\) excuses nothing any more; remove it/);
  restore();
  assert.equal((await siteKit(copy, ["verify-params"])).code, 0);
});

test("a write is declared so that it is sent once: any command may send it, and a read that the capture calls a write fails the check", { timeout: 120_000 }, async () => {
  // 1. Nothing in the client holds a write back: a command that sends one with a plain api.call reaches the site.
  plant(file(BOOKS, "commands.ts"), (text) => text.replace('const answer = dict(await api.call("books-list",', 'await api.call("newsletter-set", { body: { subscribed: "true" } });\n    const answer = dict(await api.call("books-list",'));
  assert.equal((await runIn(copy, "npm", ["run", "build"])).code, 0);
  const world = await openWorld(copy.root);
  try {
    await world.signIn();
    world.fake.clear();
    // The write is answered with 503 once: a read would be asked again, a write is not.
    world.fake.override("newsletter-set", { status: 503, body: "busy" }, 1);
    const busy = await world.run(["books"]);
    assert.equal(busy.code, 1, busy.stdout);
    assert.equal(world.fake.sent("newsletter-set").length, 1, "a write was retried");
    const result = await world.run(["books"]);
    assert.equal(result.code, 0, result.stdout);
    assert.equal(world.site.newsletter, true);
  } finally {
    await world.close();
    restore();
    await runIn(copy, "npm", ["run", "build"]);
  }

  // 2. A POST may be declared as a read without further ado (a search, an RPC that only returns something).
  const green = await siteKit(copy, ["verify-params"]);
  assert.equal(green.code, 0, green.stdout);
  assert.match(green.stdout, /declaration_and_capture_disagree: none/);

  // 3. The capture says a request changes something and the operation calls it a read: the check fails, because a read is retried.
  plant(file(BOOKS, "fixtures", "books-list.json"), (text) => text.replace('"effect": "read"', '"effect": "write"'));
  const wrong = await siteKit(copy, ["verify-params"]);
  assert.equal(wrong.code, 1);
  assert.match(problemsOf(wrong), /operation books-list: fixture books-list says this request changes something \("write"\), but the operation is declared as a read, so it would be retried after a failure/);
  assert.match(wrong.stdout, /declaration_and_capture_disagree\[1\]/);
  restore();
  // Every other disagreement is information: a capture that cannot tell, and a declared write the capture calls a read.
  // (The fixtures changed after the recorded run, so the check still fails, for that reason alone.)
  plant(file(BOOKS, "fixtures", "books-list.json"), (text) => text.replace('"effect": "read"', '"effect": "unknown"'));
  const cannotTell = await siteKit(copy, ["verify-params"]);
  assert.equal(problemsOf(cannotTell), "the recorded end-to-end run is older than the build or the fixtures");
  assert.match(cannotTell.stdout, /declaration_and_capture_disagree: none/);
  restore();
  plant(file(BOOKS, "fixtures", "book-rename.json"), (text) => text.replace('"effect": "write"', '"effect": "read"'));
  const info = await siteKit(copy, ["verify-params"]);
  assert.equal(problemsOf(info), "the recorded end-to-end run is older than the build or the fixtures");
  assert.match(info.stdout, /declaration_and_capture_disagree\[1\]/);
  assert.match(info.stdout, /book-rename,"PATCH \/api\/books\/\{id\}",write,"book-rename: read"/);
  restore();
  // A value outside the three is a format error.
  plant(file(BOOKS, "fixtures", "books-list.json"), (text) => text.replace('"effect": "read"', '"effect": "harmless"'));
  const bad = await siteKit(copy, ["verify-params"]);
  assert.notEqual(bad.code, 0);
  assert.match(problemsOf(bad), /books-list\.json: request\.effect must be "read", "write" or "unknown"/);
});

test("the fake answers with an error fixture only when a test selects it, however the files sort", async () => {
  // The captured 404 of the same endpoint, exported next to the 200. Its file name sorts first.
  const ok = JSON.parse(readFileSync(file(BOOKS, "fixtures", "book-get.json"), "utf8"));
  const notFound = { ...ok, id: "book-get-404", response: { status: 404, headers: { "content-type": "application/json" }, body_kind: "json", body: { error: { code: "no_such_book", message: "there is no book with this id" } }, shape: { error: { code: "string", message: "string" } } } };
  writeFileSync(file(BOOKS, "fixtures", "book-get-404.json"), JSON.stringify(notFound, null, 2));
  const world = await openWorld(copy.root);
  try {
    await world.signIn();
    for (let i = 0; i < 2; i++) {
      const view = await world.run(["books", "view", "b-104"]);
      assert.equal(view.code, 0, view.stdout);
    }
    assert.equal(world.fake.sent("book-get-404").length, 0, "the error fixture answered an ordinary request");
    // Two forms of one endpoint stay apart as well: the list and the search are one URL.
    await world.run(["books", "--q", "glass"]);
    await world.run(["books"]);
    assert.equal(world.fake.sent("books-search").length, 1);
    assert.equal(world.fake.sent("books-list").length, 1);

    world.fake.select("book-get-404");
    const gone = await world.run(["books", "view", "b-104"]);
    assert.equal(gone.code, 1);
    assert.match(gone.stdout, /code: NOT_FOUND/);
    assert.equal(world.fake.sent("book-get-404").length, 1);
    // One request was asked for; the next one is ordinary again.
    assert.equal((await world.run(["books", "view", "b-104"])).code, 0);
    assert.deepEqual(world.fake.unmatched, []);
  } finally {
    await world.close();
    rmSync(file(BOOKS, "fixtures", "book-get-404.json"));
  }
});

test("two changes sent to one address are told apart by the keys of their bodies, at every depth and however the files sort", async () => {
  // The same address takes a cover text, too: another body, and the name of its fixture sorts first.
  const rename = JSON.parse(readFileSync(file(BOOKS, "fixtures", "book-rename.json"), "utf8"));
  const blurb = { ...rename, id: "book-blurb", request: { ...rename.request, body: { kind: "json", shape: { target: { blurb: "string" }, "lang?": "string" } } } };
  writeFileSync(file(BOOKS, "fixtures", "book-blurb.json"), JSON.stringify(blurb, null, 2));
  const world = await openWorld(copy.root);
  try {
    await world.signIn();
    const renamed = await world.run(["books", "rename", "b-104", "--title", "Two bodies"]);
    assert.equal(renamed.code, 0, renamed.stdout);
    assert.equal(world.fake.sent("book-rename").length, 1);
    assert.equal(world.fake.sent("book-blurb").length, 0, "the fixture with another body answered");
    const other = await fetch(`${Object.values(world.fake.urls)[0]}/api/books/b-104`, { method: "PATCH", headers: { "content-type": "application/json", cookie: world.fake.sent("book-rename")[0]?.headers.cookie ?? "", "x-csrf-token": world.fake.sent("book-rename")[0]?.headers["x-csrf-token"] ?? "" }, body: JSON.stringify({ target: { blurb: "A new text" } }) });
    await other.arrayBuffer();
    assert.equal(world.fake.sent("book-blurb").length, 1, "the nested key did not decide");
  } finally {
    await world.close();
    rmSync(file(BOOKS, "fixtures", "book-blurb.json"));
  }
});

test("verify-params fails for a fixture no command sends, unless it is kept on purpose with a reason", async () => {
  const extra = file(BOOKS, "fixtures", "wishlist-get.json");
  const fixture = JSON.parse(readFileSync(file("fixtures", "me.json"), "utf8"));
  fixture.id = "wishlist-get";
  fixture.request.path = "/api/wishlist";
  writeFileSync(extra, JSON.stringify(fixture, null, 2));
  try {
    // A new fixture makes the recorded run stale, as it should: run the tests again.
    assert.match(problemsOf(await siteKit(copy, ["verify-params"])), /older than the build or the fixtures/);
    assert.equal((await runIn(copy, "npm", ["test"])).code, 0);
    const unused = await siteKit(copy, ["verify-params"]);
    assert.equal(unused.code, 1);
    assert.match(problemsOf(unused), /fixture wishlist-get: no request of the end-to-end run matched it/);
    plant(file("contract", "params-allowlist.json"), () => JSON.stringify({ unused: [{ fixture: "wishlist-get", reason: "Captured for the wish list feature, which is next in the inventory" }] }));
    assert.equal((await siteKit(copy, ["verify-params"])).code, 0);
  } finally {
    rmSync(extra);
    restore();
  }
  assert.equal((await runIn(copy, "npm", ["test"])).code, 0);
  assert.equal((await siteKit(copy, ["verify-params"])).code, 0);
});

test("one fixture merged from several captures, with an optional query key, backs both forms of the request", { timeout: 120_000 }, async () => {
  const search = file(BOOKS, "fixtures", "books-search.json");
  remember(search);
  rmSync(search);
  try {
    plant(file(BOOKS, "fixtures", "books-list.json"), (text) => {
      const fixture = JSON.parse(text);
      fixture.request.query = { limit: "string", offset: "string", "q?": "string" };
      return `${JSON.stringify(fixture, null, 2)}\n`;
    });
    plant(file(BOOKS, "fake.ts"), (text) => text.replace('fake.handle(["books-list", "books-search"],', 'fake.handle(["books-list"],'));
    const tests = await runIn(copy, "npm", ["test"]);
    assert.equal(tests.code, 0, tests.stdout.slice(-2000));
    const result = await siteKit(copy, ["verify-params"]);
    assert.equal(result.code, 0, result.stdout);
    assert.match(result.stdout, /11 fixtures/);
  } finally {
    restore();
  }
  assert.equal((await runIn(copy, "npm", ["test"])).code, 0);
});

test("doctor and discover compare the live site with the project's baseline", async () => {
  plant(file("contract", "baseline.json"), (text) => {
    const baseline = JSON.parse(text);
    // The stored contract expects a member the site does not send (as if the site had dropped it since).
    baseline.operations.me.response.email = "string";
    baseline.surface.bundles.app = "app-000000.js";
    baseline.surface.endpoints["legacy.export"] = [];
    delete baseline.surface.endpoints["shelf.create"];
    return JSON.stringify(baseline, null, 2);
  });
  const world = await openWorld(copy.root);
  try {
    await world.signIn();
    const doctor = await world.run(["doctor", "--json"]);
    assert.equal(doctor.code, 1);
    const checks = doctor.json().checks as Array<{ check: string; status: string; detail: string }>;
    const me = checks.find((c) => c.check === "contract me");
    assert.equal(me?.status, "FAIL");
    assert.match(me?.detail ?? "", /no longer matches the stored contract: email: expected string, absent/);
    assert.equal(checks.find((c) => c.check === "contract books-list")?.status, "ok");

    const discover = await world.run(["discover", "--json"]);
    assert.equal(discover.code, 0, discover.stdout);
    const out = discover.json();
    assert.equal(out.breaking, "none");
    assert.deepEqual(out.notes, ["new in the site's client code: shelf.create", "no longer in the site's client code (unused by this tool): legacy.export", "app bundle was rebuilt (app-000000.js -> app-3f9a1c.js)"]);

    const written = await world.run(["discover", "--write", "--json"]);
    assert.match(written.json().baseline, /^written/);
    assert.equal((await world.run(["discover", "--json"])).json().notes, "none");
    // Recording the surface leaves the operation contracts alone.
    assert.equal(JSON.parse(readFileSync(file("contract", "baseline.json"), "utf8")).operations.me.response.email, "string");
  } finally {
    await world.close();
    restore();
  }
});

test("a bug in a command is INTERNAL_ERROR: stdout stays structured, the raw failure goes to stderr", { timeout: 120_000 }, async () => {
  const books = file(BOOKS, "commands.ts");
  plant(books, (text) => text.replace("    const { limit, offset } = paging(parsed, 100);", '    const { limit, offset } = paging(parsed, 100);\n    if (limit === 7) throw new TypeError("Cannot read properties of undefined (reading \'secret-detail\')");'));
  assert.equal((await runIn(copy, "npm", ["run", "build"])).code, 0);
  const world = await openWorld(copy.root);
  try {
    await world.signIn();
    const result = await world.run(["books", "--limit", "7"]);
    assert.equal(result.code, 1);
    assert.match(result.stdout, /^error: "internal error: a bug in bookshop-axi, not a problem of Bookshop"$/m);
    assert.match(result.stdout, /^code: INTERNAL_ERROR$/m);
    assert.match(result.stdout, /bookshop-axi-maintain/);
    assert.doesNotMatch(result.stdout, /secret-detail|TypeError|at .*commands\.js/);
    assert.match(result.stderr, /TypeError: Cannot read properties of undefined \(reading 'secret-detail'\)/);
    const json = await world.run(["books", "--limit", "7", "--json"]);
    assert.equal(json.json().code, "INTERNAL_ERROR");
  } finally {
    await world.close();
    restore();
    assert.equal((await runIn(copy, "npm", ["run", "build"])).code, 0);
  }
});

test("site-kit refuses an unknown command or flag with exit 2", async () => {
  const command = await siteKit(copy, ["verify-everything"]);
  assert.equal(command.code, 2);
  assert.match(command.stdout, /commands: skill, baseline, verify-skill, verify-parity, verify-params, verify-nav, walk, live-check, words, verify-fixtures, group, test, e2e-log/);
  const flag = await siteKit(copy, ["verify-skill", "--fix"]);
  assert.equal(flag.code, 2);
  assert.match(flag.stdout, /valid flags for `verify-skill`: none/);
});
