import { chmodSync, closeSync, existsSync, mkdirSync, openSync, readdirSync, readFileSync, renameSync, rmdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { fail, usage } from "../errors.ts";
import { BIN } from "../version.ts";
import { withValue } from "./ingest.ts";
import { LEDGER_FORMAT, type BodyFile, type IndexRecord, type Meta, type StoredSnap } from "./model.ts";

/**
 * A ledger is a folder per site under the root: `meta.json`, `index.jsonl`
 * (one line per request), `bodies/<n>.json` (one file per request) and
 * `snaps.jsonl` (one line per page snapshot).
 * The ledger is RAW: it holds what a signed-in page sent and received, with
 * every credential. It is local working data: the default root is `./.recon`
 * inside the project, which must stay git-ignored. Folders are 0700, files 0600.
 *
 * One writer, several readers: a writer takes the site's lock, reads the site
 * again and writes body files first, then the snapshots, the index and the
 * meta file, each by rename. A reader takes no lock: every file it opens is complete, and
 * every record of the index it read has its body file.
 */
export function ledgerRoot(dirFlag: string | undefined): string {
  return resolve(dirFlag || process.env.RECON_DIR || ".recon");
}

export function checkSiteName(site: string): string {
  if (!/^[a-z0-9][a-z0-9._-]{0,63}$/.test(site)) {
    usage(`"${site}" is not a usable site name`, ["A site name is a short label you choose: lowercase letters, digits, dot, dash, underscore (for example `hn` or `shop.example`)"]);
  }
  return site;
}

function writeAtomic(file: string, text: string): void {
  const tmp = `${file}.${process.pid}.tmp`;
  writeFileSync(tmp, text, { mode: 0o600 });
  chmodSync(tmp, 0o600);
  renameSync(tmp, file);
}

const sleep = (ms: number): void => {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
};
const alive = (pid: number): boolean => {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === "EPERM";
  }
};

/**
 * Run `fn` as the only writer of a site. The lock is a file made with O_EXCL that names its owner; a lock
 * whose owner is gone, or that is older than two minutes, is taken over. Waits up to 30 seconds.
 */
export function withLock<T>(root: string, name: string, fn: () => T): T {
  checkSiteName(name);
  const dir = join(root, name);
  const file = join(dir, ".lock");
  const deadline = Date.now() + 30000;
  for (;;) {
    try {
      // Made on every try: a writer whose ingest was refused removes the folder of a site it did not create.
      ensureDir(root);
      ensureDir(dir);
      const fd = openSync(file, "wx", 0o600);
      writeFileSync(fd, `${process.pid}\n`);
      closeSync(fd);
      break;
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code;
      if (code === "ENOENT" && Date.now() <= deadline) continue;
      if (code !== "EEXIST") fail("IO_ERROR", `cannot lock ${dir}: ${(error as Error).message}`);
      let stale = false;
      try {
        const owner = Number(readFileSync(file, "utf8").trim());
        stale = (owner > 0 && !alive(owner)) || Date.now() - statSync(file).mtimeMs > 120000;
      } catch {
        // The owner released it between the two calls, or has not written its pid yet: try again.
      }
      if (stale) {
        // Taken over by rename, so that only one of several waiting writers removes it.
        const mine = `${file}.${process.pid}.stale`;
        try {
          renameSync(file, mine);
          rmSync(mine, { force: true });
        } catch {
          // Another writer took it over first.
        }
        continue;
      }
      if (Date.now() > deadline) fail("IO_ERROR", `site "${name}" is being written by another ${BIN} process for more than 30 seconds`, [`Run the command again; if no ${BIN} is running, delete ${file}`]);
      sleep(25);
    }
  }
  try {
    return fn();
  } finally {
    rmSync(file, { force: true });
    if (!existsSync(join(dir, "meta.json"))) {
      try {
        // Nothing was written: a refused ingest leaves no site behind.
        rmdirSync(dir);
      } catch {
        // Not empty, or another writer is in it.
      }
    }
  }
}

function ensureDir(dir: string): void {
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  chmodSync(dir, 0o700);
}

export interface Site {
  name: string;
  dir: string;
  meta: Meta;
  records: IndexRecord[];
  snaps: StoredSnap[];
}

export function listSites(root: string): string[] {
  if (!existsSync(root)) return [];
  return readdirSync(root, { withFileTypes: true })
    .filter((e) => e.isDirectory() && existsSync(join(root, e.name, "meta.json")))
    .map((e) => e.name)
    .sort();
}

function readJson<T>(file: string): T {
  try {
    return JSON.parse(readFileSync(file, "utf8")) as T;
  } catch (error) {
    fail("IO_ERROR", `cannot read ${file}: ${(error as Error).message}`, ["The ledger file is missing or damaged; ingest the capture again into a new site name"]);
  }
}

/** Open a site that must exist. */
export function openSite(root: string, name: string): Site {
  checkSiteName(name);
  const dir = join(root, name);
  if (!existsSync(join(dir, "meta.json"))) {
    const sites = listSites(root);
    fail("NOT_FOUND", `no site "${name}" in ${root}`, [
      sites.length ? `sites here: ${sites.join(", ")}` : `this ledger root has no sites yet`,
      `Run \`${BIN} ingest ${name} <file>\` to create it from a drain result or a HAR file`,
    ]);
  }
  const meta = readJson<Meta>(join(dir, "meta.json"));
  if (meta.format !== LEDGER_FORMAT) fail("IO_ERROR", `site "${name}" uses ledger format ${meta.format}; this ${BIN} reads format ${LEDGER_FORMAT}`);
  const indexFile = join(dir, "index.jsonl");
  const records: IndexRecord[] = [];
  if (existsSync(indexFile)) {
    for (const line of readFileSync(indexFile, "utf8").split("\n")) {
      if (line.trim()) records.push(JSON.parse(line) as IndexRecord);
    }
  }
  records.sort((a, b) => a.n - b.n);
  // A writer that died between the index and the meta file must not make the next one reuse a number.
  const last = records[records.length - 1];
  if (last && meta.next <= last.n) meta.next = last.n + 1;
  const snaps: StoredSnap[] = [];
  const snapFile = join(dir, "snaps.jsonl");
  if (existsSync(snapFile)) {
    for (const line of readFileSync(snapFile, "utf8").split("\n")) {
      if (line.trim()) snaps.push(JSON.parse(line) as StoredSnap);
    }
  }
  return { name, dir, meta, records, snaps };
}

/** Open a site for writing, creating it when it does not exist. */
export function openOrCreateSite(root: string, name: string): Site {
  checkSiteName(name);
  const dir = join(root, name);
  if (existsSync(join(dir, "meta.json"))) return openSite(root, name);
  const now = new Date().toISOString();
  return { name, dir, records: [], snaps: [], meta: { format: LEDGER_FORMAT, site: name, created: now, updated: now, next: 1, captures: {} } };
}

export function saveSite(root: string, site: Site, bodies: Map<number, BodyFile>): void {
  ensureDir(root);
  ensureDir(site.dir);
  ensureDir(join(site.dir, "bodies"));
  for (const [n, body] of bodies) writeAtomic(join(site.dir, "bodies", `${n}.json`), `${JSON.stringify(body)}\n`);
  site.records.sort((a, b) => a.n - b.n);
  if (site.snaps.length || existsSync(join(site.dir, "snaps.jsonl"))) writeAtomic(join(site.dir, "snaps.jsonl"), site.snaps.map((x) => JSON.stringify(x)).join("\n") + (site.snaps.length ? "\n" : ""));
  writeAtomic(join(site.dir, "index.jsonl"), site.records.map((r) => JSON.stringify(r)).join("\n") + (site.records.length ? "\n" : ""));
  site.meta.updated = new Date().toISOString();
  writeAtomic(join(site.dir, "meta.json"), `${JSON.stringify(site.meta, null, 2)}\n`);
}

export function readBody(site: Site, n: number): BodyFile | null {
  const file = join(site.dir, "bodies", `${n}.json`);
  if (!existsSync(file)) return null;
  const body = readJson<BodyFile>(file);
  // Stored as text, as it was sent; the parsed value is what the analyses work on.
  body.request.body = withValue(body.request.body);
  if (body.response) body.response = withValue(body.response);
  if (body.frames) body.frames = body.frames.map((f) => withValue(f));
  return body;
}

export function findRecord(site: Site, raw: string): IndexRecord {
  if (!/^\d+$/.test(raw)) usage(`"${raw}" is not a sequence number`, [`Run \`${BIN} list ${site.name}\` for the sequence numbers`]);
  const n = Number(raw);
  const rec = site.records.find((r) => r.n === n);
  if (!rec) {
    const last = site.records[site.records.length - 1];
    // The page's index numbers requests per capture; the ledger numbers them per site. Say so when that is the mix-up.
    const inCapture = site.records.filter((r) => r.src === "shim" && r.seq === n).slice(0, 3);
    fail("NOT_FOUND", `no request ${n} in site "${site.name}"`, [
      ...inCapture.map((r) => `the page's index of capture ${r.cap} shows a request ${n}: the ledger stores it as request ${r.n}`),
      last ? `this site holds requests ${(site.records[0] as IndexRecord).n}-${last.n}` : "this site holds no requests",
      `Run \`${BIN} list ${site.name}\` for the sequence numbers`,
    ]);
  }
  return rec;
}
