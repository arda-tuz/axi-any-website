import { readdirSync, rmSync, statSync } from "node:fs";
import { join } from "node:path";
import { flagInt, flagString, type FlagSpec, type Parsed } from "./args.ts";
import { fail, isAxiError, usage } from "./errors.ts";
import type { Site } from "./site.ts";
import { cachePath, readJson, readSession, writeJsonAtomic } from "./state.ts";

/**
 * A list the site gives page by page, read as the caller asked for it: one page, exactly N rows, or
 * everything. The site's cursors name its pages, not its rows, so three things are done here:
 *
 * - `--limit` is exact, also when a page of the site is bigger or smaller than it.
 * - `--after` goes on with the very next row. A page that was printed in part is kept on disk for a
 *   day, and the rows below come from that same page: no row is printed twice or lost, also where the
 *   site makes its pages anew on every request or puts new rows on top.
 * - A cursor of the site that is long is kept on disk too, and `--after` is a short name for it.
 * - The value of `--after` is checked before anything is sent. It carries a check of the account and
 *   the list it was printed for, because many sites answer a cursor they do not know with the top of
 *   the list, which would then be printed as "the rows below".
 */

/** `--limit` and `--after` for `walkPages`. `page` says what one page of the site holds: "20 to 35 posts". */
export function pageFlags(page: string): FlagSpec[] {
  return [
    { name: "limit", type: "int", desc: `Exactly so many rows, if there are so many (without it: one page of the site, ${page})` },
    { name: "after", type: "string", value: "<cursor>", desc: "Go on right below the last row of an earlier run: the value its `help` gave" },
  ];
}

/** Read `--limit` / `--after`. Whether the cursor is a good one, `walkPages` says. */
export function pagePaging(parsed: Parsed, max = 1000): { limit: number | undefined; after: string | undefined } {
  const limit = flagInt(parsed, "limit");
  if (limit !== undefined && (limit < 1 || limit > max)) usage(`--limit must be between 1 and ${max}`);
  return { limit, after: flagString(parsed, "after") };
}

/** `node:crypto` is loaded when a list needs it, not at every start of the tool. */
const digest = (value: unknown, length: number): string => process.getBuiltinModule("node:crypto").createHash("sha256").update(JSON.stringify(value)).digest("hex").slice(0, length);
const checkOf = (site: Site, list: string, place: string): string => {
  const user = readSession(site)?.user;
  return digest([user?.id ?? user?.name ?? "", list, place], 8);
};

/**
 * A place in a list as the value to print for `--after`: the place, and a check of the list and the
 * account it belongs to. `list` names every choice that makes it another list (its search words, its order).
 */
export const sealCursor = (site: Site, list: string, place: string): string => `${checkOf(site, list, place)}.${place}`;

/** The place in a value of `--after`; a usage error for one that is damaged, invented or of another list, before anything is sent. */
export function unsealCursor(site: Site, list: string, given: string): string {
  const place = given.slice(9);
  if (given[8] !== "." || given.slice(0, 8) !== checkOf(site, list, place)) {
    usage("this value of --after was not printed for this list: it is damaged, or it belongs to another list, another order or another account", ["Copy it whole from the `help` of the run above, and use the same flags", "Run the command without --after to begin at the top"]);
  }
  return place;
}

interface Kept {
  /** When the site sent it. */
  at: string;
  /** The site's cursor of this page; null for the first one. */
  cursor: string | null;
  /** Absent: nothing of it was printed yet, and only its long cursor is kept. */
  page?: unknown;
}
const DAY = 86_400_000;
const MOST = 50;
/** An agent writes the cursor again for the next page, and some sites have one of 600 characters: a longer one is kept on disk under a short name. */
const LONG = 90;
const folderOf = (site: Site): string => cachePath(site, "pages");

/** Keep a page that was printed in part, and give the name it is found under again. */
function keepPage(site: Site, kept: Kept): string {
  const id = digest(kept, 12);
  const folder = folderOf(site);
  writeJsonAtomic(join(folder, `${id}.json`), kept, 0o600);
  const files = readdirSync(folder)
    .map((name) => ({ path: join(folder, name), time: statSync(join(folder, name), { throwIfNoEntry: false })?.mtimeMs ?? 0 }))
    .sort((a, b) => b.time - a.time);
  for (const [i, file] of files.entries()) if (i >= MOST || Date.now() - file.time > DAY) rmSync(file.path, { force: true });
  return id;
}

function keptPage(site: Site, id: string): Kept {
  const kept = readJson(join(folderOf(site), `${id}.json`)) as Kept | undefined;
  if (!kept?.at || Date.now() - Date.parse(kept.at) > DAY) fail("NOT_FOUND", "that place is not here any more: it is kept for a day", ["Run the command without --after to begin at the top"]);
  return kept;
}

export interface PageWalk<Page, Row> {
  /** Which list this is, with every choice that makes it another one: `books search river, newest first`. */
  list: string;
  /** Exactly so many rows; undefined: one page of the site. */
  limit?: number | undefined;
  /** The value of `--after`. */
  after?: string | undefined;
  /** Down to the end, whatever `limit` says. */
  all?: boolean;
  /** One page: `cursor` is null for the first; `missing` rows are still wanted (undefined: one page), for a site that lets the client choose the page size. */
  ask: (cursor: string | null, missing: number | undefined) => Promise<Page>;
  /** The rows of a page, in its order. */
  rows: (page: Page) => Row[];
  /** What a row is known by: one that comes again on a later page (a pinned item, a list that moved) is printed once. */
  id: (row: Row) => string;
  /** The site's cursor of the page below; nothing at the end. A page number works too, as text. */
  next: (page: Page) => string | null | undefined;
  /** Rows that do not belong into this list are left out and counted. */
  keep?: (row: Row) => boolean;
  /** Pause between two requests, for a site that counts them. Default: none. */
  pauseMs?: number;
}

export interface Walked<Page, Row> {
  rows: Row[];
  /** The value of `--after` for the rows below; absent at the end. `cursorView({ next })` prints it. */
  next?: string | undefined;
  /** Pages read, one from disk included. */
  pages: number;
  leftOut: number;
  /** Why the read ended before it was done: the site's error after some rows had arrived. `next` goes on from there. */
  stopped?: string;
  /** The first page, for what it says about the list as a whole (a total, a name). */
  first?: Page;
  /** When the site sent the page the first rows are from, if an earlier run had kept it. */
  keptFrom?: string;
}

/** The place at the top of a page of the site. */
const pagePlace = (site: Site, cursor: string | null): string => (cursor !== null && cursor.length > LONG ? `k${keepPage(site, { at: new Date().toISOString(), cursor })}-0` : `p${cursor ?? ""}`);

/** Read a list of the site page by page (see the top of this file). */
export async function walkPages<Page, Row>(site: Site, walk: PageWalk<Page, Row>): Promise<Walked<Page, Row>> {
  const { list, ask, id, keep } = walk;
  const wanted = walk.all ? Number.POSITIVE_INFINITY : walk.limit;
  // A place is a page of the site by its cursor (`p<cursor>`), or what was kept of it and how many of its rows are done (`k<name>-<n>`).
  const place = walk.after === undefined ? undefined : unsealCursor(site, list, walk.after);
  const begun = place === undefined ? undefined : /^k([0-9a-f]{12})-(\d+)$/.exec(place);
  const kept = begun ? keptPage(site, begun[1] as string) : undefined;
  let done = begun ? Number(begun[2]) : 0;
  let cursor: string | null = kept ? kept.cursor : place === undefined ? null : place.slice(1);
  const out: Walked<Page, Row> = { rows: [], pages: 0, leftOut: 0, ...(kept?.page === undefined ? {} : { keptFrom: kept.at }) };
  const seen = new Set<string>();
  for (;;) {
    const old = out.pages === 0 && kept?.page !== undefined ? kept : undefined;
    let page: Page;
    try {
      if (walk.pauseMs && out.pages > (kept?.page === undefined ? 0 : 1)) await new Promise((resume) => setTimeout(resume, walk.pauseMs));
      page = old ? (old.page as Page) : await ask(cursor, wanted === undefined ? undefined : wanted - out.rows.length);
    } catch (error) {
      // What was read is the answer, and the page that failed is where the next run goes on.
      if (!isAxiError(error) || error.code === "AUTH_REQUIRED" || error.code.endsWith("_CHANGED") || out.rows.length === 0) throw error;
      return { ...out, next: sealCursor(site, list, pagePlace(site, cursor)), stopped: [error.message, ...error.suggestions].join(". ") };
    }
    out.first ??= page;
    out.pages++;
    const found = walk.rows(page);
    const before = seen.size;
    for (const row of found.slice(0, done)) seen.add(id(row));
    for (; done < found.length; done++) {
      const row = found[done] as Row;
      if (seen.has(id(row))) continue;
      const belongs = !keep || keep(row);
      if (belongs && wanted !== undefined && out.rows.length >= wanted) {
        const name = keepPage(site, { at: old?.at ?? new Date().toISOString(), cursor, page });
        return { ...out, next: sealCursor(site, list, `k${name}-${done}`) };
      }
      seen.add(id(row));
      if (belongs) out.rows.push(row);
      else out.leftOut++;
    }
    done = 0;
    const below = walk.next(page);
    // Some sites give a cursor below the last row too: a page that brings nothing new is the end.
    if (below === null || below === undefined || below === "" || below === cursor || seen.size === before) return out;
    if (wanted === undefined ? out.rows.length > 0 : out.rows.length >= wanted) return { ...out, next: sealCursor(site, list, pagePlace(site, below)) };
    cursor = below;
  }
}

/** What a list says about how it was read, for `extra` of `cursorView`: only what is not as one expects. */
export const walkNotes = (read: Walked<unknown, unknown>): Record<string, string | number> => ({
  ...(read.keptFrom ? { first_rows: `the rest of the page the site sent at ${read.keptFrom.slice(0, 16).replace("T", " ")} UTC, as it was then` } : {}),
  ...(read.leftOut ? { left_out: read.leftOut } : {}),
  ...(read.stopped ? { stopped_early: read.stopped } : {}),
});
