import { cachePath, fail, readJson, writeJsonAtomic } from "axi-site-kit";
import { createHash } from "node:crypto";
import { readdirSync, rmSync, statSync } from "node:fs";
import { join } from "node:path";
import { site } from "./site.ts";

/**
 * Where a list goes on. The kit's `walkPages` does it for every flat list (`src/walk.ts`). The comments of a post are a tree in
 * sections, which it cannot walk: they keep the page that was printed in part here, for a day, and seal their own places with
 * the kit's `sealCursor`.
 */

/** The flag again, for the command that goes on below. */
export const limitAgain = (limit: number | undefined, all = false): string => (all ? " --all" : limit === undefined ? "" : ` --limit ${limit}`);

interface Kept {
  /** When X sent it. */
  at: string;
  /** X's cursor of this page; null for the first one. */
  cursor: string | null;
  answer: unknown;
}
const DAY = 86_400_000;
const PAGES = 50;
const folder = (): string => cachePath(site, "comment-pages");

/** Keeps a page that was printed in part, and gives the name under which it is found again. */
export function keepPage(cursor: string | null, answer: unknown, at = new Date().toISOString()): string {
  const id = createHash("sha256").update(JSON.stringify([at, cursor, answer])).digest("hex").slice(0, 12);
  writeJsonAtomic(join(folder(), `${id}.json`), { at, cursor, answer } satisfies Kept, 0o600);
  const files = readdirSync(folder()).map((name) => ({ path: join(folder(), name), time: statSync(join(folder(), name), { throwIfNoEntry: false })?.mtimeMs ?? 0 })).sort((a, b) => b.time - a.time);
  for (const [i, file] of files.entries()) if (i >= PAGES || Date.now() - file.time > DAY) rmSync(file.path, { force: true });
  return id;
}
/** What a list says when its first rows come from such a page. */
export const keptNote = (at: string): string => `the first of these rows are the rest of the page that X sent at ${at.slice(0, 16).replace("T", " ")}, with the numbers of that moment`;
export function keptPage(id: string): Kept {
  const kept = /^[0-9a-f]{12}$/.test(id) ? (readJson(join(folder(), `${id}.json`)) as Kept | undefined) : undefined;
  return kept?.at ? kept : fail("NOT_FOUND", "the rest of that page is not here any more: this tool keeps a page that was printed in part for a day", ["Run the command without --after to begin at the top"]);
}
