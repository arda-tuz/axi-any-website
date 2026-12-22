import { fail, isAxiError, plural, walkPages, type Walked as Read } from "axi-site-kit";
import { pause, PAUSE_MS } from "./pace.ts";
import { keptNote } from "./place.ts";
import { site } from "./site.ts";
import { promotedIn, timeline, type Timeline } from "./timeline.ts";

/**
 * Reading a list of X page by page: one page, a number of rows, or everything down to where X stops. The kit's `walkPages`
 * does the counting, the cursors and the pages kept for a day; here stands what is X's own: its timelines, the advertising
 * in them, and its passing faults.
 */

export interface Walking<T> {
  /** Which list this is, with every choice that makes it another one: a place in one list means nothing in another. */
  list: string;
  /** Undefined: one page of X. */
  limit: number | undefined;
  after: string | undefined;
  /** Everything down to where X stops, whatever `limit` says. */
  all?: boolean;
  /** One page. `missing` rows are still wanted (undefined: one page), for the lists whose page size X lets the client choose. */
  ask: (cursor: string | null, missing: number | undefined) => Promise<unknown>;
  items: (page: Timeline, cursor: string | null) => T[];
  /** Rows that do not belong into this list; `leftOut` counts them. */
  keep?: (row: T) => boolean;
  /** Only the end is of use: then a limit of X is an error, not a shorter answer. */
  toTheEnd?: boolean;
}
export interface Walked<T> extends Omit<Read<unknown, T>, "first"> {
  /** Advertising between the rows. */
  promoted: number;
  first?: Timeline | undefined;
  /** The last page names no place below it and does not say that the list ends: there can be more. */
  open: boolean;
}
/** One page as the kit keeps it on disk: X's own answer, so that a later run reads it the same way. */
interface Page {
  cursor: string | null;
  answer: unknown;
}

/**
 * X's passing faults: deep in a list it now and then answers "Dependency: Unspecified", and in the place of a whole list
 * nothing at all, which looks like a changed site. Reads only, so asking again is harmless.
 */
async function patiently(ask: () => Promise<unknown>): Promise<unknown> {
  for (let again = 0; ; again++) {
    try {
      return await ask();
    } catch (error) {
      const passing = isAxiError(error) && (error.message.includes("Dependency") || error.code === site.changedCode);
      if (again === 2 || !passing) throw error;
      await pause(3 * (again + 1));
    }
  }
}

export async function walk<T extends { id: string }>({ list, limit, after, all, ask, items, keep, toTheEnd }: Walking<T>): Promise<Walked<T>> {
  let promoted = 0;
  let fault: unknown;
  let pages = 0;
  let last: Timeline | undefined;
  const read = new WeakMap<Page, Timeline>();
  const timelineOf = (page: Page): Timeline => {
    const known = read.get(page) ?? timeline(page.answer);
    read.set(page, known);
    return known;
  };
  try {
    const { first, ...walked } = await walkPages<Page, T>(site, {
      list,
      limit,
      after,
      ...(all ? { all } : {}),
      ...(keep ? { keep } : {}),
      pauseMs: PAUSE_MS,
      ask: async (cursor, missing) => {
        try {
          const page = { cursor, answer: await patiently(() => ask(cursor, missing)) };
          // Counted here: of a page that an earlier run began, the advertising was counted by that run.
          promoted += promotedIn(timelineOf(page));
          return page;
        } catch (error) {
          fault = error;
          throw error;
        }
      },
      rows: (page) => {
        pages++;
        last = timelineOf(page);
        return items(last, page.cursor);
      },
      id: (row) => row.id,
      // X gives a bottom cursor also below the last row; its own end mark, or a page that brings nothing new, is the end.
      next: (page) => (timelineOf(page).ended ? undefined : timelineOf(page).bottom),
    });
    if (walked.stopped && toTheEnd) throw fault;
    return { ...walked, promoted, open: walked.next === undefined && last?.open === true, ...(first ? { first: timelineOf(first) } : {}) };
  } catch (error) {
    // A place of X does not live for ever; X says that with an internal error.
    if (after !== undefined && !pages && isAxiError(error) && error.code === site.errorCode) fail(site.errorCode, `X did not go on at this place: ${error.message}`, ["Run the command without --after to begin at the top"]);
    throw error;
  }
}

export const OPEN = "X named no place below them and did not say that the list ends: there can be more";
/** X puts a place below the last row of many lists too: below so few rows on the first page there is mostly nothing. */
const FEW = 10;
/** What a list says about how it was read. */
export const reading = (read: Walked<unknown>, all = false): Record<string, string | number> => ({
  // In the place of "this is the whole list", which nobody can say here.
  ...(read.open && read.rows.length ? { showing: `${plural(read.rows.length, "row")}; ${OPEN}` } : {}),
  ...(read.next && read.first && read.pages === 1 && read.rows.length && read.rows.length < FEW && !read.leftOut ? { below: `X names a place below, as it does below a last row too: a first page of ${plural(read.rows.length, "row")} is mostly the whole list` } : {}),
  ...(read.keptFrom ? { from_a_kept_page: keptNote(read.keptFrom) } : {}),
  ...(read.promoted ? { advertising_left_out: read.promoted } : {}),
  ...(all ? { read: `${read.pages} ${read.pages === 1 ? "page" : "pages"} of X` } : {}),
  ...(read.stopped ? { stopped_early: read.stopped } : {}),
});
