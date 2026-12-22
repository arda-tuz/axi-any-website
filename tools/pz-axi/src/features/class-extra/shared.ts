import { num, str, strings, type Dict } from "axi-site-kit";

/** What the commands of the class-extra group share about feed items. */

/** The page's own order for the two activity sorts: by the number of log entries (the site answers them in date order). */
export function ordered(items: Dict[], sort: string): Dict[] {
  if (sort !== "activity_desc" && sort !== "activity_asc") return items;
  const size = (item: Dict): number => (Array.isArray(item.log) ? item.log.length : 0);
  return [...items].sort((a, b) => (sort === "activity_desc" ? size(b) - size(a) : size(a) - size(b)));
}

/** A post the caller named, found in a list the command already read (by number or id). */
export const findItem = (items: Dict[], ref: string): Dict | undefined => items.find((item) => str(item.id) === ref || String(num(item.nr)) === ref);

/** "Instr" when an instructor wrote it, as the feed marks it. */
export const byInstructor = (item: Dict): boolean => strings(item.tags).some((tag) => tag === "instructor-note" || tag === "instructor-question" || tag === "instructor-poll");
