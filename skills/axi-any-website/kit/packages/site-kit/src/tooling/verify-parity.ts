import { readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { loadFixtures } from "../fixtures.ts";
import { fixtureDirs, parityFiles, testFiles } from "../layout.ts";
import { readNeedsBrowser, stepsFollowed } from "./needs-browser.ts";
import { checkInvocation, extractInvocations, indexCommands, indexNeighbours, report, type CommandIndex, type SkillProject } from "./project.ts";

/**
 * verify-parity: the parity documents (`docs/web-parity.md` and each group's `parity.md`) are
 * the record of what the CLI covers of the site as the page offers it, one row per feature. The
 * whole inventory is the scope: every feature of the page is a row, and a row ends in one of
 * five statuses.
 *
 *   covered              built, tested against the fake, and compared with the live page: the
 *                        evidence names fixtures, a test and `live: YYYY-MM-DD`, the date of the
 *                        record `site-kit live-check <id>` wrote (a run of one of the row's
 *                        commands against the real origin that ended with exit code 0, not older
 *                        than LIVE_WINDOW_DAYS; a write command's run sent the write)
 *   built: <reason>      built and tested against the fake; the live comparison is impossible
 *                        for exactly one of BUILT_REASONS (a detail may follow after a colon)
 *   needs-role: <why>    this account lacks the permission
 *   needs-browser        impossible over plain HTTP; the row has a complete section in the
 *                        needs-browser file (see needs-browser.ts), and every section has its row.
 *                        It may name a command that hands over (`defineHandOver`), and its evidence
 *                        `steps followed: YYYY-MM-DD`, the day the steps were done live to the end
 *   open                 not done yet
 *
 * Besides: ids are unique, a command a covered or built row names exists with the flags shown,
 * a row of another status names none (but for the hand-over commands), and every read or write command of the site appears in at
 * least one covered or built row, a hand-over command in a needs-browser row.
 *
 * `--final` is the stop rule of the build: it also fails while a row is `open` or a scaffold
 * example command remains.
 */
export const STATUSES = ["covered", "built", "needs-role", "needs-browser", "open"] as const;
export type Status = (typeof STATUSES)[number];
/** The only reasons a built feature may go without a live comparison. */
export const BUILT_REASONS = {
  "no-live-instance": "the site has no instance of it that this account can reach (nothing to compare with)",
  "account-change": "it would change the account itself: name, email address, password, membership",
  "reaches-people": "it would notify or affect real people outside the test area",
} as const;
/** A live comparison older than this many days no longer counts: the site may have changed since. */
export const LIVE_WINDOW_DAYS = 90;
export const LIVE_CHECKS_DIR = join("docs", "live-checks");
export const ROW_ID = /^[a-z0-9][a-z0-9-]*$/;

/** What `site-kit live-check` stores: that a command ran against the live site, and what its output looked like. */
export interface LiveCheckRecord {
  live_check_version: 1;
  row: string;
  /** The command that ran, the program name first: its path and flags, with `<name>` in place of every value (a record can be committed, so it keeps no argument). */
  command: string[];
  date: string;
  origin: string;
  exit_code: number;
  /** Requests the run sent to the site, and how many of them were writes. */
  requests: number;
  writes: number;
  /** The hosts the run asked: an alias of the site's own (`main`, `files`), or the name of a host a download moved on to. */
  hosts?: string[];
  /** How many of the requests fetched a file. */
  downloads?: number;
  /** True for a command that answers from local state and sends nothing (recorded with `--local`). */
  local?: boolean;
  output: { bytes: number; lines: number; sha256: string; shape: unknown };
}

/** A calendar date that exists: 2026-02-31 is not one. */
export function realDate(text: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(text)) return false;
  const time = Date.parse(`${text}T00:00:00Z`);
  return !Number.isNaN(time) && new Date(time).toISOString().slice(0, 10) === text;
}

export interface FeatureRow {
  id: string;
  /** `docs/web-parity.md:58` */
  at: string;
  feature: string;
  where: string;
  cells: Record<string, string>;
  /** Undefined when the status cell is none of the five. */
  status: Status | undefined;
  /** What follows the status after a colon. */
  reason: string;
}

export function parseStatus(cell: string): { status: Status | undefined; reason: string } {
  const lower = cell.trim().toLowerCase();
  const status = STATUSES.find((s) => lower === s || lower.startsWith(`${s}:`));
  return { status, reason: status ? cell.trim().slice(status.length).replace(/^:\s*/, "").trim() : "" };
}

const COLUMNS = ["id", "feature", "where on the page", "command", "status", "evidence"];

/** The feature rows of every parity document of the project, and the tables that lack a column. */
export function featureRows(root: string, group?: string): { rows: FeatureRow[]; problems: string[]; files: string[] } {
  const rows: FeatureRow[] = [];
  const problems: string[] = [];
  const files = parityFiles(root, group);
  for (const file of files) {
    const name = relative(root, file);
    for (const table of tables(readFileSync(file, "utf8"))) {
      if (!table.headers.includes("feature") || !table.headers.includes("status")) continue;
      for (const column of COLUMNS) if (!table.headers.includes(column)) problems.push(`${name}: a feature table lacks the column "${column}"`);
      for (const stale of ["must_have"]) if (table.headers.includes(stale)) problems.push(`${name}: the column "${stale}" is gone: the whole inventory is the scope`);
      for (const row of table.rows) rows.push({ id: row.cells.id ?? "", at: `${name}:${row.line}`, feature: row.cells.feature ?? "", where: row.cells["where on the page"] ?? "", cells: row.cells, ...parseStatus(row.cells.status ?? "") });
    }
  }
  return { rows, problems, files };
}

interface Row {
  line: number;
  cells: Record<string, string>;
}

function splitRow(text: string): string[] {
  const cells: string[] = [];
  let current = "";
  let code = false;
  const inner = text.trim().replace(/^\|/, "").replace(/\|$/, "");
  for (let i = 0; i < inner.length; i++) {
    const ch = inner[i] as string;
    if (ch === "\\" && inner[i + 1] === "|") {
      current += "|";
      i++;
    } else if (ch === "`") {
      code = !code;
      current += ch;
    } else if (ch === "|" && !code) {
      cells.push(current.trim());
      current = "";
    } else current += ch;
  }
  cells.push(current.trim());
  return cells;
}

/** Tables of a Markdown document as rows keyed by lower-cased header text. */
function tables(markdown: string): Array<{ headers: string[]; rows: Row[] }> {
  const lines = markdown.split("\n");
  const found: Array<{ headers: string[]; rows: Row[] }> = [];
  let fenced = false;
  for (let i = 0; i < lines.length; i++) {
    const text = lines[i] as string;
    if (/^\s*```/.test(text)) fenced = !fenced;
    if (fenced || !text.trim().startsWith("|")) continue;
    const separator = lines[i + 1] ?? "";
    if (!/^\s*\|?[\s:|-]+\|?\s*$/.test(separator) || !separator.includes("-")) continue;
    const headers = splitRow(text).map((h) => h.toLowerCase());
    const rows: Row[] = [];
    let j = i + 2;
    for (; j < lines.length && (lines[j] as string).trim().startsWith("|"); j++) {
      const cells = splitRow(lines[j] as string);
      rows.push({ line: j + 1, cells: Object.fromEntries(headers.map((h, k) => [h, cells[k] ?? ""])) });
    }
    found.push({ headers, rows });
    i = j - 1;
  }
  return found;
}

function testTitles(root: string, group?: string): Set<string> {
  const titles = new Set<string>();
  for (const file of testFiles(root, group ? [group] : undefined)) {
    const source = readFileSync(file, "utf8");
    for (const match of source.matchAll(/\b(?:test|it)\(\s*(["'`])((?:\\.|(?!\1)[^\\])*)\1/g)) titles.add((match[2] as string).replace(/\\(["'`])/g, "$1"));
  }
  return titles;
}

/** The commands a row names, each checked like an invocation in a skill. */
export function commandsOf(row: FeatureRow, index: CommandIndex, bin: string): { named: string[]; problems: string[] } {
  const named: string[] = [];
  const problems: string[] = [];
  for (const invocation of extractInvocations(row.cells.command ?? "", bin)) {
    const result = checkInvocation(index, invocation.tokens);
    problems.push(...result.problems);
    if (result.command) named.push(result.command.path);
  }
  return { named, problems };
}

/** With `group`, only that group's rows, sections and commands are checked (its own check while the others are still being built). */
export async function verifyParity(root: string, project: SkillProject, final: boolean, group?: string): Promise<void> {
  const site = project.api.site;
  const check = group ? `verify-parity (${group})` : final ? "verify-parity --final" : "verify-parity";
  const { rows, problems, files } = featureRows(root, group);
  if (files.length === 0) return report(check, [group ? `the feature group "${group}" has no parity.md` : "there is no parity document (docs/web-parity.md, or parity.md of a feature group)"], "");
  const index = await indexCommands(project);
  if (group) problems.push(...(await indexNeighbours(root, project, index, rows.map((row) => row.cells.command ?? ""))));
  const fixtures = new Set(loadFixtures(fixtureDirs(root, group ? [group] : undefined)).map((f) => f.id));
  const titles = testTitles(root, group);
  const browser = readNeedsBrowser(root, group);
  problems.push(...browser.problems);
  const inRows = new Set<string>();
  const today = new Date().toISOString().slice(0, 10);
  const oldest = new Date(Date.now() - LIVE_WINDOW_DAYS * 86_400_000).toISOString().slice(0, 10);
  const ids = new Set<string>();
  let followed = 0;
  const counts: Record<Status, number> = { covered: 0, built: 0, "needs-role": 0, "needs-browser": 0, open: 0 };

  for (const row of rows) {
    const feature = row.feature || "(no feature text)";
    const say = (problem: string): void => void problems.push(`${row.at} "${feature}": ${problem}`);
    if (!row.feature) say("the feature cell is empty");
    const id = row.id;
    if (!ROW_ID.test(id)) say(`the id "${id}" must be a short name of lower-case letters, digits and dashes (\`site-kit live-check <id>\`, the live-check record and the needs-browser file use it)`);
    else if (ids.has(id)) say(`the id "${id}" is used by another row`);
    ids.add(id);
    if (!row.where) say("it does not say where on the page the feature is");

    const { named, problems: commandProblems } = commandsOf(row, index, site.bin);
    const { status, reason } = row;
    if (!status) {
      say(`status "${row.cells.status ?? ""}" is not one of: ${STATUSES.join(" | ")}`);
      continue;
    }
    counts[status]++;
    const handsOver = (path: string): boolean => index.leaves.find((c) => c.path === path)?.spec.handsOver === true;
    if (status === "covered" || status === "built" || (status === "needs-browser" && named.length > 0 && named.every(handsOver))) {
      for (const problem of commandProblems) say(problem);
      for (const path of named) inRows.add(path);
      if (status !== "needs-browser" && named.length > 0 && named.every(handsOver)) say(`its command only hands over to a browser (${named.join(", ")}): the status is \`needs-browser\``);
    } else if ((row.cells.command ?? "").replace(/[-\s]/g, "") !== "") {
      // A row that is not built has no command to name; one that has a command is built.
      say(`a \`${status}\` row names no command (the command cell stays empty): a feature that has a command is \`covered\` or \`built\`${status === "needs-browser" ? " (only a command made with `defineHandOver` may stand here)" : ""}`);
    }
    const evidence = row.cells.evidence ?? "";
    const section = browser.entries.find((entry) => entry.id === id);
    if (section && status !== "needs-browser") say(`the needs-browser file has a section for this row (${section.at}), but its status is \`${status}\``);

    if (status === "open") {
      if (final) say("the row is still `open`: build it, or close it as `needs-role: <why>` or `needs-browser`");
      continue;
    }
    if (status === "needs-role") {
      if (reason.length < 8) say("`needs-role` needs its reason after a colon: which permission the account lacks, and how that was seen");
      continue;
    }
    if (status === "needs-browser") {
      if (reason) say("`needs-browser` takes nothing after it: the why is the `why:` field of the row's section in the needs-browser file");
      if (!section) say(`no section \`## ${id}: <feature>\` in the needs-browser file (docs/needs-browser.md, or needs-browser.md of the feature group)`);
      const day = stepsFollowed(evidence);
      if (day) followed++;
      if (day && !realDate(day)) say(`"steps followed: ${day}" is not a date (YYYY-MM-DD)`);
      else if (day && day > today) say(`the steps were followed on a day in the future (${day})`);
      if (final && section && named.some((path) => index.leaves.find((c) => c.path === path)?.spec.example)) say("a row of the scaffold's example remains: delete the example group");
      continue;
    }
    if (status === "covered" && reason) say("`covered` takes no qualification");
    if (status === "built") {
      const key = reason.split(":")[0]?.trim().toLowerCase() ?? "";
      if (!(key in BUILT_REASONS)) say(`\`built\` names why no live comparison is possible, one of: ${Object.keys(BUILT_REASONS).join(" | ")} (a detail may follow after a colon)`);
    }

    // covered and built: a command, fixtures and a test.
    if (named.length === 0) say(`no command: a ${status} feature names the command that does it, in backticks`);
    const examples = named.filter((path) => index.leaves.find((c) => c.path === path)?.spec.example === true);
    if (final && examples.length) say("a row of the scaffold's example remains: delete the example group");

    // A live record that says the command sends nothing: such a row has no fixtures to name.
    let record: LiveCheckRecord | undefined;
    const recordFile = join(LIVE_CHECKS_DIR, `${id}.json`);
    try {
      record = JSON.parse(readFileSync(join(root, recordFile), "utf8")) as LiveCheckRecord;
    } catch {
      record = undefined;
    }
    const fixtureList = /fixtures?:\s*([^;]+)/i.exec(evidence)?.[1]?.trim();
    const local = status === "covered" && record?.local === true;
    if (!fixtureList) say("no fixture ids in the evidence (`fixtures: <id>, <id>`; `fixtures: none` for a command that sends no request)");
    else if (fixtureList.toLowerCase() === "none") {
      if (!local) say(`\`fixtures: none\` is for a covered command that sends no request, recorded with \`npx site-kit live-check ${id} --local -- ${site.bin} <command...>\``);
    } else {
      for (const fixture of fixtureList.split(",").map((s) => s.trim().replace(/`/g, "")).filter(Boolean)) {
        if (!fixtures.has(fixture)) say(`the evidence names fixture "${fixture}", which is in no fixtures folder`);
      }
    }
    const tests = [...evidence.matchAll(/test:\s*"([^"]+)"/gi)].map((m) => m[1] as string);
    if (tests.length === 0) say('no test in the evidence (`test: "<title of an end-to-end test>"`)');
    for (const title of tests) if (!titles.has(title)) say(`the evidence names the test "${title}", which is in no end-to-end test file`);
    if (status === "built") continue;

    const live = /live:\s*([^;]+)/i.exec(evidence)?.[1]?.trim();
    const how = `run \`npx site-kit live-check ${id} -- ${site.bin} <command...>\` and compare its output with the page`;
    if (!live) say(`no live comparison in the evidence (\`live: YYYY-MM-DD\`): ${how}. A feature that cannot be compared is \`built: <reason>\``);
    else if (!realDate(live)) say(`"live: ${live}" is not a date (YYYY-MM-DD)`);
    else if (live > today) say(`the live comparison is dated in the future (${live})`);
    else if (live < oldest) say(`the live comparison of ${live} is older than ${LIVE_WINDOW_DAYS} days: ${how}`);
    // The date is only as good as the record `site-kit live-check` wrote when the command really ran.
    else if (!record || typeof record !== "object") say(`the evidence says \`live: ${live}\`, but there is no live-check record ${recordFile}: ${how}`);
    else if (record.row !== id || !Array.isArray(record.command)) say(`${recordFile} is not the record of this row: ${how}`);
    else if (record.date !== live) say(`the evidence says \`live: ${live}\`, but ${recordFile} was recorded on ${record.date}`);
    else if (record.exit_code !== 0) say(`${recordFile} records a run that failed (exit code ${record.exit_code}): a failed run compares nothing`);
    else if (record.origin !== site.origin) say(`${recordFile} records a run against ${record.origin}, not against ${site.origin}`);
    else if (record.local === true && record.requests !== 0) say(`${recordFile} says the command is local, and that it sent ${record.requests} request${record.requests === 1 ? "" : "s"}`);
    else if (record.local !== true && !(record.requests >= 1)) say(`${recordFile} records a run that sent no request to the site (a help page, a usage error): it compared nothing. A command that never sends one is recorded with \`--local\``);
    else {
      const ran = record.command[0] === site.bin ? checkInvocation(index, record.command.slice(1).map(String)).command : undefined;
      if (!ran || !named.includes(ran.path)) say(`${recordFile} records \`${record.command.slice(0, 3).join(" ")} ...\`, which is not a command of this row`);
      else if (ran.kind === "write" && record.local !== true && !(record.writes >= 1)) {
        say(`${recordFile} records a run of a write command that changed nothing (a dry run or a no-op): the write itself was never compared. Run it for real in the test area, or close the row as \`built: <reason>\``);
      }
    }
  }

  for (const entry of browser.entries) {
    if (!rows.some((row) => row.id === entry.id)) problems.push(`${entry.at}: the section "${entry.id}" has no row in a parity document`);
  }
  if (rows.length === 0 && final) problems.push("the inventory is empty: no parity document has a feature row (a table with the columns id, feature, where on the page, command, status, evidence)");
  for (const command of index.leaves) {
    if (command.builtin || command.kind === "setup") continue;
    if (group && command.path.split(" ")[0] !== group) continue;
    if (!inRows.has(command.path)) problems.push(`\`${site.bin} ${command.path}\` is in no row of a parity document: it was never compared with the page`);
    if (final && command.spec.example) problems.push(`\`${site.bin} ${command.path}\` is one of the scaffold's example commands and is still there`);
  }

  const summary = STATUSES.filter((s) => counts[s] > 0).map((s) => `${counts[s]} ${s}${s === "needs-browser" && followed ? ` with the steps of ${followed} followed live` : ""}`).join(", ");
  report(check, problems, `${rows.length} feature rows hold (${summary})`, [
    "Each row: id | feature | where on the page | command | status | evidence",
    `Status: ${STATUSES.join(" | ")}; \`built: <reason>\` with one of ${Object.keys(BUILT_REASONS).join(", ")}`,
    'Evidence of a covered row: `fixtures: <ids>; test: "<title>"; live: YYYY-MM-DD`, the date of the record `npx site-kit live-check <row id> -- <command...>` wrote',
  ]);
}
