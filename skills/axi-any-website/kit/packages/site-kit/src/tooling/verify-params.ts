import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { join, relative } from "node:path";
import type { Shape } from "../contract.ts";
import { fixtureBacks, loadFixtures, normalizeTemplate, spotShape, type Fixture } from "../fixtures.ts";
import { locatorText } from "../page-data.ts";
import type { Operation } from "../http.ts";
import { isDict } from "../json.ts";
import { allowlistFiles, fixtureDirs, groupDir, receivedDir } from "../layout.ts";
import { report, type SkillProject } from "./project.ts";

/**
 * verify-params: the requests the CLI really sends have the keys the page sent.
 *
 * The witness is the fake server, not the CLI: during the end-to-end run each test process writes
 * one line per request its fake RECEIVED (names and shapes only) to a file of its own in
 * `.site-kit/received/all/` (a group's own run: `.site-kit/received/group-<name>/`). This check
 * compares those lines with the recon fixtures:
 *   - a fixture no request matched is a failure (the CLI never sends what the page sent, or no
 *     test exercises it);
 *   - a request no fixture matched is a failure (the CLI sends something the page was never seen sending);
 *   - an operation no fixture backs is a failure (nothing shows the page sends it);
 *   - for EVERY matched pair, query keys, body keys (deep) and their kinds must be equal, and every
 *     header the fixture names must be sent, except the ones the HTTP runtime sets (RUNTIME_HEADERS); for the
 *     upload of a file's bytes no other header may be sent either;
 *   - where a fixture's `request.effect` and the operation's declaration disagree, that is printed
 *     as information; it fails in one case only: the capture says "write" and the operation is
 *     declared as a read (a read is retried, and a write must be sent once).
 * A deliberate difference goes into `contract/params-allowlist.json` (or the group's own
 * `params-allowlist.json`) with its reason; an entry that no longer excuses anything is a failure
 * too. The log must come from the current build and fixtures (a fingerprint in `run.json`), so a
 * stale or partial run cannot pass.
 *
 * With `group`, the check is that group's own: its fixtures, its operations, the log of its own
 * run. Requests to the site's fixtures (who is signed in, a token page) are matched, not judged.
 */
const SITE_ALLOWLIST = join("contract", "params-allowlist.json");

interface Received {
  fixture: string | null;
  method: string;
  path: string;
  query: Record<string, Shape>;
  headers: string[];
  body_kind: string;
  body: Shape | null;
}

interface Difference {
  key: string;
  kind: "missing" | "extra" | "type";
  detail: string;
}

interface Allowlist {
  /**
   * A key the page sent and the CLI does not (missing), or the reverse (extra), or of another kind (type).
   * `fixture: "*"`, in the site's own file only: a difference of every request (a header the page adds to all).
   */
  allow?: Array<{ fixture: string; key: string; kind: Difference["kind"]; reason: string }>;
  /** A fixture kept on purpose although no command sends its request. */
  unused?: Array<{ fixture: string; reason: string }>;
  /** An operation sent on purpose although the page was never captured sending it. */
  unbacked?: Array<{ operation: string; reason: string }>;
}

function walk(dir: string, into: string[]): void {
  if (!existsSync(dir)) return;
  for (const name of readdirSync(dir).sort()) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) walk(path, into);
    else into.push(path);
  }
}

/** A hash of what an end-to-end run exercises: the built CLI and the fixtures (a group's own run: the group's folder and the site's fixtures). */
export function fingerprint(root: string, group?: string): string {
  const files: string[] = [];
  if (group) walk(groupDir(root, group), files);
  else walk(join(root, "dist"), files);
  for (const dir of fixtureDirs(root, group ? [] : undefined)) walk(dir, files);
  const hash = createHash("sha256");
  for (const file of [...new Set(files)].sort()) {
    hash.update(relative(root, file));
    hash.update("\0");
    hash.update(readFileSync(file));
    hash.update("\0");
  }
  return hash.digest("hex");
}

/** Start a fresh log for an end-to-end run. Called by `npm test` after the build and before the tests, and by `site-kit group`. */
export function resetReceivedLog(root: string, group?: string, quiet = false): void {
  const dir = receivedDir(root, group);
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, "run.json"), `${JSON.stringify({ started_at: new Date().toISOString(), fingerprint: fingerprint(root, group) })}\n`);
  if (!quiet) process.stdout.write(`started ${relative(root, dir)}\n`);
}

/** The run's header and every line its test processes wrote. */
function readReceived(root: string, group?: string): { fingerprint?: string; received: Received[] } | undefined {
  const dir = receivedDir(root, group);
  if (!existsSync(join(dir, "run.json"))) return undefined;
  const header = JSON.parse(readFileSync(join(dir, "run.json"), "utf8")) as { fingerprint?: string };
  const received: Received[] = [];
  for (const name of readdirSync(dir).filter((file) => file.endsWith(".jsonl")).sort()) {
    for (const line of readFileSync(join(dir, name), "utf8").split("\n").filter(Boolean)) received.push(JSON.parse(line) as Received);
  }
  return { ...(header.fingerprint ? { fingerprint: header.fingerprint } : {}), received };
}

const kindOf = (shape: Shape): string => (Array.isArray(shape) ? "array" : typeof shape === "object" ? "object" : shape);

/** Deep comparison of two body shapes, key by key. `page` is what the fixture recorded, `cli` what the fake received. */
function diffShapes(page: Shape | null, cli: Shape | null, at: string, out: Difference[]): void {
  if (page === null && cli === null) return;
  if (page === null || cli === null) {
    out.push({ key: at, kind: page === null ? "extra" : "missing", detail: page === null ? "the CLI sends a body, the page sent none" : "the page sent a body, the CLI sends none" });
    return;
  }
  if (Array.isArray(page) && Array.isArray(cli)) {
    if (page.length && cli.length) diffShapes(page[0] as Shape, cli[0] as Shape, `${at}[]`, out);
    return;
  }
  if (typeof page === "object" && !Array.isArray(page) && typeof cli === "object" && !Array.isArray(cli)) {
    const bare = (key: string): string => (key.endsWith("?") ? key.slice(0, -1) : key);
    const pageKeys = new Map(Object.entries(page).map(([key, shape]) => [bare(key), { shape, optional: key.endsWith("?") }]));
    const cliKeys = new Map(Object.entries(cli).map(([key, shape]) => [bare(key), shape]));
    // `*` is a map: any key (an id, a name somebody chose) with a value of that shape, or none at all.
    const any = pageKeys.get("*");
    if (any) {
      for (const [key, shape] of cliKeys) if (key === "*" || !pageKeys.has(key)) diffShapes(any.shape, shape, `${at}.*`, out);
      pageKeys.delete("*");
      for (const key of [...cliKeys.keys()]) if (!pageKeys.has(key)) cliKeys.delete(key);
    }
    for (const [key, entry] of pageKeys) {
      const mine = cliKeys.get(key);
      if (mine === undefined) {
        if (!entry.optional) out.push({ key: `${at}.${key}`, kind: "missing", detail: "the page sends it, the CLI does not" });
      } else diffShapes(entry.shape, mine, `${at}.${key}`, out);
    }
    for (const key of cliKeys.keys()) if (!pageKeys.has(key)) out.push({ key: `${at}.${key}`, kind: "extra", detail: "the CLI sends it, the page did not" });
    return;
  }
  const a = kindOf(page);
  const b = kindOf(cli);
  // A null says nothing about the kind, and a union on the page's side accepts any of its kinds.
  if (a === b || a === "null" || b === "null" || a.split("|").includes(b)) return;
  out.push({ key: at, kind: "type", detail: `the page sends ${a}, the CLI sends ${b}` });
}

/**
 * Headers the HTTP runtime sets by itself, or that carry the session. A fixture may list them
 * (a browser export does), but they say nothing about what the page's own code added, so they
 * are not compared. Every other header a fixture names must be sent by the CLI.
 */
export const RUNTIME_HEADERS = [
  "accept", "accept-encoding", "accept-language", "cache-control", "connection", "content-length", "content-type", "cookie", "dnt", "host",
  "if-modified-since", "if-none-match", "if-range", "origin", "pragma", "priority", "range", "referer", "te", "upgrade-insecure-requests", "user-agent",
];
const pageHeader = (name: string): boolean => !RUNTIME_HEADERS.includes(name) && !name.startsWith("sec-") && !name.startsWith(":");

function differences(fixture: Fixture, received: Received): Difference[] {
  const out: Difference[] = [];
  // A query key written `name?` is one the page sent in some captures only: the CLI may send it or not.
  const pageQuery = new Map(Object.keys(fixture.request.query).map((key) => [key.endsWith("?") ? key.slice(0, -1) : key, key.endsWith("?")]));
  const cliQuery = new Set(Object.keys(received.query));
  for (const [key, optional] of pageQuery) if (!optional && !cliQuery.has(key)) out.push({ key: `query.${key}`, kind: "missing", detail: "the page sends it, the CLI does not" });
  for (const key of cliQuery) if (!pageQuery.has(key)) out.push({ key: `query.${key}`, kind: "extra", detail: "the CLI sends it, the page did not" });
  const pageKind = fixture.request.body.kind;
  const cliKind = received.body_kind;
  if (pageKind !== cliKind && !(pageKind === "binary" && cliKind === "text")) out.push({ key: "body", kind: "type", detail: `the page sends a ${pageKind} body, the CLI sends ${cliKind}` });
  else diffShapes(fixture.request.body.shape, received.body, "body", out);
  const cliHeaders = new Set(received.headers);
  for (const name of fixture.request.headers.filter(pageHeader)) if (!cliHeaders.has(name)) out.push({ key: `header.${name}`, kind: "missing", detail: "the page sends this header, the CLI does not" });
  // An upload says in headers what other requests say in the body, call by call: there one too many counts as well.
  if (pageKind === "binary") for (const name of received.headers.filter(pageHeader)) if (!fixture.request.headers.includes(name)) out.push({ key: `header.${name}`, kind: "extra", detail: "the CLI sends this header, the page did not" });
  return out;
}

export function verifyParams(root: string, project: SkillProject, group?: string): void {
  const site = project.api.site;
  const check = group ? `verify-params (${group})` : "verify-params";
  const problems: string[] = [];
  const all = loadFixtures(fixtureDirs(root, group ? [group] : undefined));
  // The fixtures this check judges: every one, or in a group's own check the group's.
  const fixtures = group ? loadFixtures(fixtureDirs(root, [group]).filter((dir) => dir.startsWith(groupDir(root, group)))) : all;
  const own = group ? new Set(project.groups.find((g) => g.name === group)?.operations ?? []) : undefined;
  const allowlist: Required<Allowlist> = { allow: [], unused: [], unbacked: [] };
  for (const file of allowlistFiles(root, group)) {
    const name = relative(root, file);
    try {
      const data = JSON.parse(readFileSync(file, "utf8")) as unknown;
      if (!isDict(data)) continue;
      const part = data as Allowlist;
      for (const key of ["allow", "unused", "unbacked"] as const) {
        for (const entry of part[key] ?? []) {
          // In a group's own check the site's file counts for what it says of every request.
          if (group && name === SITE_ALLOWLIST && (entry as { fixture?: string }).fixture !== "*") continue;
          if (typeof entry.reason !== "string" || entry.reason.trim().length < 10) problems.push(`${name}: every entry needs a reason that explains it (at least a short sentence)`);
          if ((entry as { fixture?: string }).fixture === "*" && (key !== "allow" || name !== SITE_ALLOWLIST)) problems.push(`${name}: \`fixture: "*"\` speaks for the whole site, so it stands under "allow" of ${SITE_ALLOWLIST} only`);
          else (allowlist[key] as unknown[]).push({ ...entry, at: name });
        }
      }
    } catch {
      problems.push(`${name} is not valid JSON`);
    }
  }
  const whereOf = (entry: object): string => (entry as { at: string }).at;

  // What can be said without a recorded run comes first, so it is reported even when the run is missing or stale.
  const unbacked = new Map(allowlist.unbacked.map((u) => [u.operation, whereOf(u)]));
  const disagreements: Array<{ operation: string; request: string; declared: string; capture: string }> = [];
  for (const [id, op] of Object.entries<Operation>(project.api.operations)) {
    if (own && !own.has(id)) continue;
    const fitting = all.filter((fixture) => fixtureBacks(site, op, fixture));
    // A command that sends any request of the site (`/api/{method}`) has a fixture that fits every operation: the one of the same address speaks for it.
    const same = fitting.filter((fixture) => normalizeTemplate(fixture.request.path) === normalizeTemplate(op.path));
    const backing = same.length ? same : fitting;
    const backed = backing.length > 0;
    if (!op.auth) {
      const declared = op.write ? "write" : "read";
      for (const fixture of backing) {
        const effect = fixture.request.effect;
        if (effect === undefined || effect === "unknown" || effect === declared) continue;
        disagreements.push({ operation: id, request: `${op.method} ${op.path}`, declared, capture: `${fixture.id}: ${effect}` });
        if (!op.write) problems.push(`operation ${id}: fixture ${fixture.id} says this request changes something ("write"), but the operation is declared as a read, so it would be retried after a failure. Declare it with write: true`);
      }
    }
    if (!backed && !unbacked.has(id)) problems.push(`operation ${id}: no fixture backs it, so nothing shows the page sends this request`);
    // Data inside a page: each spot the operation reads was seen in the document, in a page fixture.
    if (op.kind === "page-data" && backed) {
      const pages = backing.filter((fixture) => fixture.response.page);
      if (pages.length === 0) problems.push(`operation ${id}: it reads data inside the page, and its fixture (${backing.map((f) => f.id).join(", ")}) is not a page fixture (no \`response.page\`; write it with \`recon fixture --page\`)`);
      else {
        for (const [name, spot] of Object.entries(op.data ?? {})) {
          if (!pages.some((fixture) => spotShape(fixture, spot) !== undefined)) problems.push(`operation ${id}: no page fixture records the spot "${name}" (${locatorText(spot)}${spot.at ? `, at ${spot.at}` : ""})`);
        }
      }
    }
    if (backed && unbacked.has(id)) problems.push(`${unbacked.get(id)}: "unbacked" names operation ${id}, which a fixture backs; remove the entry`);
  }

  const extra = { declaration_and_capture_disagree: disagreements.length ? disagreements : "none" };

  const logDir = relative(root, receivedDir(root, group));
  const help = [
    group ? `Run \`npm run test:group -- ${group}\` (it starts a fresh log, runs the group's tests and this check)` : "Run `npm test` (it builds, starts a fresh log and runs every end-to-end test), then this check again",
    "A deliberate difference belongs in contract/params-allowlist.json (or the group's params-allowlist.json) with its reason",
  ];
  const run = readReceived(root, group);
  if (!run) return report(check, [...problems, `no end-to-end run was recorded (${logDir}/run.json is missing)`], "", help, extra);
  if (run.fingerprint !== fingerprint(root, group)) return report(check, [...problems, "the recorded end-to-end run is older than the build or the fixtures"], "", help, extra);
  const received = run.received;

  const usedAllow = new Set<number>();
  const allowed = (fixture: string, difference: Difference): boolean => {
    const index = allowlist.allow.findIndex((a) => (a.fixture === fixture || a.fixture === "*") && a.key === difference.key && a.kind === difference.kind);
    if (index === -1) return false;
    usedAllow.add(index);
    return true;
  };

  for (const request of received.filter((r) => r.fixture === null)) {
    problems.push(`the CLI sent ${request.method} ${request.path}, which no fixture backs: the page was never captured sending it`);
  }
  const unused = new Map(allowlist.unused.map((u) => [u.fixture, whereOf(u)]));
  const seenUnused = new Set<string>();
  for (const fixture of fixtures) {
    const mine = received.filter((r) => r.fixture === fixture.id);
    if (mine.length === 0) {
      if (unused.has(fixture.id)) seenUnused.add(fixture.id);
      else problems.push(`fixture ${fixture.id}: no request of the end-to-end run matched it (no command sends it, or no test runs that command)`);
      continue;
    }
    // Every request that was matched to this fixture must have its keys. A command that sends the
    // endpoint in another form (one key fewer, one more) needs a capture of the page doing the same,
    // or an allowlist entry that says why; otherwise one correct caller would hide a wrong one.
    const seen = new Set<string>();
    for (const request of mine) {
      for (const d of differences(fixture, request)) {
        const id = `${d.key} (${d.kind})`;
        if (seen.has(id) || allowed(fixture.id, d)) continue;
        seen.add(id);
        problems.push(`fixture ${fixture.id}: ${id} - ${d.detail}`);
      }
    }
  }
  for (const [id, at] of unused) if (!seenUnused.has(id)) problems.push(`${at}: "unused" names fixture ${id}, which is used or does not exist; remove the entry`);
  allowlist.allow.forEach((entry, i) => {
    // One group's run cannot tell whether an entry for the whole site is still needed.
    if (!usedAllow.has(i) && !(group && entry.fixture === "*")) problems.push(`${whereOf(entry)}: the entry for ${entry.fixture} ${entry.key} (${entry.kind}) excuses nothing any more; remove it`);
  });

  report(check, problems, `${fixtures.length} fixtures, ${received.length} requests received in the end-to-end run: same identity, same query and body keys, same page headers`, help, extra);
}
