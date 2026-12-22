import { dict, dicts, num, plural, preview, str, strings, type Dict, type Output } from "axi-site-kit";
import { readClassPage, type ClassPage } from "./class-page.ts";
import { factsOf } from "./known.ts";
import { htmlText, when } from "./piazza.ts";

/**
 * A row of the class feed as the page draws it (its qa bundle, read 2026-12-22): the heading (bin) a
 * post stands under, and the icons and labels on it. The page does not print the site's `bucket_name`
 * as it comes: it puts the questions of the running Live Q&A session in a bin of their own above
 * everything, and it shows the "my reading list" bin to students only; an instructor sees a
 * reading-list post pinned, favorite or by its date like any other.
 */

/** The orders the page sorts by itself, each under one heading of its own. */
export const ACTIVITY: Record<string, string> = { activity_desc: "Most Activity", activity_asc: "Least Activity" };

/** What the class page adds to the rows: who looks (the bins differ) and the account's groups (the group label). */
export type Viewer = Pick<ClassPage, "nid" | "instructor" | "mine">;

const READING_BIN = "must-reads";
const DAY = 864e5;

/** Who looks matters only when a row is on the reading list or was posted to chosen people or a group; the class page is read when no page said it lately. */
export async function viewerFor(rows: Dict[], nid: string): Promise<Viewer> {
  const facts = factsOf(nid);
  if (facts) return { nid, instructor: facts.role > 0, mine: facts.mine };
  if (rows.some((item) => str(item.feed_groups) || str(item.bucket_name).toLowerCase() === READING_BIN)) return readClassPage(nid);
  return { nid, instructor: false, mine: [] };
}

/** "last week" is shown "Last Week". */
const capitals = (bucket: string): string => bucket.replace(/(^|\s)([a-z])/g, (_m, space: string, letter: string) => `${space}${letter.toUpperCase()}`);

/** The bin of a date, as the page counts it: weeks start on Sunday, in the computer's own time zone. */
export function dateBin(date: Date, now: Date): string {
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const week = today.getTime() - DAY * today.getDay();
  const at = date.getTime();
  if (at >= today.getTime()) return "Today";
  if (at >= today.getTime() - DAY) return "Yesterday";
  if (at >= week) return "This Week";
  if (at >= week - 7 * DAY) return "Last Week";
  const start = new Date(date.getFullYear(), date.getMonth(), date.getDate() - date.getDay());
  const end = new Date(start.getFullYear(), start.getMonth(), start.getDate() + 6);
  return `Week ${start.getMonth() + 1}/${start.getDate()} - ${end.getMonth() + 1}/${end.getDate()}`;
}

/** The date the page sorts and bins by: the last change for Last Updated, else the post's own. */
const dateOf = (item: Dict, sort: string): Date => new Date(sort === "updated_desc" && num(item.m) ? num(item.m) : str(item.updated));

/** The question belongs to the running session (`live` of the feed's answer holds the sessions). */
const isLive = (item: Dict, live: Dict): boolean => str(item.live) !== "" && (!live.sessions || str(item.live) === str(live.current));

/** The heading the page puts the post under. */
export function headingOf(item: Dict, sort: string, viewer: Viewer, live: Dict = {}): string {
  if (isLive(item, live)) return "Live Q&A";
  if (str(item.bucket_name).toLowerCase() === READING_BIN) {
    if (!viewer.instructor) return "My Reading List";
    if (strings(item.tags).includes("pin")) return "Pinned";
    if (item.my_favorite) return "Favorites";
    return ACTIVITY[sort] ?? dateBin(dateOf(item, sort), new Date());
  }
  return ACTIVITY[sort] ?? capitals(str(item.bucket_name, "-"));
}

/** The rows in the page's order: the site's, with the running session's questions first and an instructor's reading-list posts back among the others. */
export function pageOrder(rows: Dict[], sort: string, viewer: Viewer, live: Dict = {}): Dict[] {
  const moved = (item: Dict): boolean => isLive(item, live) || (viewer.instructor && str(item.bucket_name).toLowerCase() === READING_BIN);
  if (ACTIVITY[sort] || !rows.some(moved)) return rows;
  const rank = (item: Dict): number => ["Live Q&A", "Pinned", "My Reading List", "Favorites"].indexOf(headingOf(item, sort, viewer, live)) + 1 || 9;
  const way = sort === "date_asc" ? -1 : 1;
  return [...rows].sort((a, b) => rank(a) - rank(b) || way * (dateOf(b, sort).getTime() - dateOf(a, sort).getTime()));
}

/** The label of the group a post went to: the page names only a group the account is in. */
export const groupLabel = (item: Dict, viewer: Viewer): string => viewer.mine.find((one) => str(item.feed_groups).includes(one.id))?.name ?? "";

/** The marks the page puts on a feed item (its icons and labels), in its words. */
export function marks(item: Dict, viewer: Viewer): string {
  const out: string[] = [];
  const tags = strings(item.tags);
  if (item.is_new === true) out.push("unread");
  const changes = num(item.main_version) - num(item.version);
  if (changes > 0) out.push(changes === 1 ? "1 update since you last viewed this" : `${changes} updates since you last viewed this`);
  const sentTo = str(item.feed_groups);
  const group = groupLabel(item, viewer);
  if (str(item.status) === "private" || (!group && (sentTo.includes(",") || sentTo.includes(`instr_${viewer.nid}`)))) out.push("private");
  if (group) out.push(`group ${group}`);
  if (tags.includes("instructor-note") || tags.includes("instructor-question") || tags.includes("instructor-poll")) out.push("Instr");
  if (tags.includes("pin")) out.push("pinned");
  if (item.hidden) out.push("archived");
  if (str(item.type) === "question" && num(item.no_answer) > 0) out.push("unanswered");
  if (item.has_i === true) out.push("instructors' answer");
  if (item.has_s === true) out.push(item.tag_endorse_prof ? "students' answer, endorsed by an instructor" : "students' answer");
  if (num(item.upvotes) > 0) out.push(plural(num(item.upvotes), "upvote"));
  if (item.live_closed) out.push("Upvotes closed");
  if (item.mr) out.push(`Added to reading list${num(item.mrx) > 0 && num(item.mrx) <= Date.now() ? " (expired)" : item.mrp ? " (required)" : ""}`);
  if (num(item.tag_good_prof) > 0) out.push(`An instructor thinks this is a good ${str(item.type)}`);
  if (num(item.gd_f) > 0) out.push("An instructor thinks there are good followups");
  const unresolved = num(item.no_answer_followup);
  if (unresolved > 0) out.push(unresolved === 1 ? "1 unresolved followup" : `${unresolved} unresolved followups`);
  if (num(item.lk) > 0) out.push(plural(num(item.lk), "like"));
  if (item.has_attach) out.push("attachment");
  return out.join("; ") || "-";
}

/** The site cuts the start of a post at this length without a word. */
const SNIPET = 120;
/** The start of the post on one line, marked as cut where the site cut it. */
export const startOf = (item: Dict): string => {
  const text = str(item.content_snipet);
  return preview(`${htmlText(text)}${text.length >= SNIPET ? "..." : ""}`, 160);
};

/** `date`: the one the page prints on the row and sorts by. `changed`: the last change of anything in the post, a followup too, when that is another minute. */
export function dates(item: Dict): Output {
  const [date, changed] = [when(item.updated), num(item.m) ? when(num(item.m)) : ""];
  return { date, changed: changed && changed !== date ? changed : "-" };
}

/** The page's own order for the activity sorts: by the number of log entries, stable over the site's order. */
export function activitySorted(feed: Dict[], sort: string): Dict[] {
  const size = (item: Dict): number => dicts(item.log).length;
  return [...feed].sort((a, b) => (sort === "activity_desc" ? size(b) - size(a) : size(a) - size(b)));
}

/** The Live Q&A sessions a feed answer carries. */
export const liveOf = (answer: Dict): Dict => dict(answer.live);
