import { dict, dicts, expectRequires, num, preview, str, type Dict, type Output } from "axi-site-kit";
import { api } from "./api.ts";
import { ACTIVITY, activitySorted, headingOf, liveOf, pageOrder, viewerFor } from "./feed-item.ts";
import { keptSort } from "./known.ts";
import { rememberPost } from "./names.ts";
import { htmlText } from "./render.ts";
import { site } from "./site.ts";

/**
 * The class feed as one request answers it. The page loads it 170 posts at a time, and each row says
 * whether the account has read the post (`is_new`) and whether it changed since (`main_version` above
 * `version`): the very posts of the Unread and the Updated filter (compared live, 2026-12-22). So one
 * request tells a command the read state of a post, where it stands and how many posts there are.
 * It marks nothing read.
 */

/** How many posts the page asks for at a time. */
export const FEED_PAGE = 170;

/** The orders of the page's Sort options. */
export const SORTS: Record<string, { val: string; label: string }> = {
  newest: { val: "date_desc", label: "Date - Newest" },
  oldest: { val: "date_asc", label: "Date - Oldest" },
  updated: { val: "updated_desc", label: "Last Updated" },
  "most-activity": { val: "activity_desc", label: "Most Activity" },
  "least-activity": { val: "activity_asc", label: "Least Activity" },
};
export const sortLabel = (val: string): string => Object.values(SORTS).find((s) => s.val === val)?.label ?? val;
export const sortName = (val: string): string => Object.entries(SORTS).find(([, s]) => s.val === val)?.[0] ?? val;

export interface FeedRead {
  sort: string;
  rows: Dict[];
  /** The site has more posts below these. */
  more: boolean;
  /** The answer of the first page: drafts, folders, live sessions. */
  answer: Dict;
}

/** The feed in this order: its first `atLeast` rows (whole pages of 170), or until `enough` says so, or to its end. */
export async function readFeed(nid: string, sort: string, atLeast = 1, enough: (rows: Dict[]) => boolean = () => true): Promise<FeedRead> {
  const rows: Dict[] = [];
  let first: Dict | undefined;
  for (let page = 0; page < 60; page++) {
    const answer = dict(await api.call("feed-rows", { body: { nid, sort, offset: page * FEED_PAGE, limit: FEED_PAGE } }));
    if (!first) expectRequires(site, "feed-rows: the drafts of the first page", answer, ["drafts"]);
    first ??= answer;
    rows.push(...dicts(answer.feed));
    for (const item of dicts(answer.feed)) rememberPost(nid, item);
    const more = answer.more === true && dicts(answer.feed).length > 0;
    if (!more) return { sort, rows, more: false, answer: first };
    if (rows.length >= atLeast && enough(rows)) return { sort, rows, more: true, answer: first };
  }
  return { sort, rows, more: true, answer: first ?? {} };
}

/** The whole feed, in the order the page gives it: the two activity orders are its own, and need every post. */
export const wholeFeed = (nid: string, sort: string): Promise<FeedRead> => readFeed(nid, sort, Number.POSITIVE_INFINITY);

export const isPost = (item: Dict, ref: string): boolean => str(item.id) === ref || String(num(item.nr)) === ref;

/** The first page of the feed in the account's order, for the read state and the place of a post. */
export const lookAtFeed = (nid: string): Promise<FeedRead> => readFeed(nid, keptSort() ?? "date_desc");

/** The rows as the page shows them, with their headings. */
export async function shownRows(feed: FeedRead, nid: string): Promise<Array<{ item: Dict; heading: string }>> {
  const viewer = await viewerFor(feed.rows, nid);
  const live = liveOf(feed.answer);
  const rows = ACTIVITY[feed.sort] ? activitySorted(feed.rows, feed.sort) : feed.rows;
  return pageOrder(rows, feed.sort, viewer, live).map((item) => ({ item, heading: headingOf(item, feed.sort, viewer, live) }));
}

const nameOf = (item: Dict | undefined, none: string): string => (item ? `@${num(item.nr)} ${preview(htmlText(str(item.subject)), 80)}` : none);

/** Where the post stands in the feed: its position and heading, the post above and the post below. */
export async function placeOf(feed: FeedRead | undefined, nid: string, ref: string, around: string): Promise<Output | string> {
  if (!feed) return "not read (--mark-read opens the post alone)";
  if (!feed.rows.some((item) => isPost(item, ref))) return feed.more ? `below the first ${feed.rows.length} posts of the feed: \`${around}\` finds it` : "not in the feed: an archived post, or one the page lists elsewhere";
  // An activity order needs every post; what was read is then in the site's order.
  const rows = await shownRows(ACTIVITY[feed.sort] && feed.more ? { ...feed, sort: "date_asc" } : feed, nid);
  const at = rows.findIndex(({ item }) => isPost(item, ref));
  return {
    position: `${at + 1} of ${feed.more ? `more than ${rows.length}` : rows.length} in ${sortLabel(feed.sort)}, under ${rows[at]?.heading}`,
    above: nameOf(rows[at - 1]?.item, "none: it is the first"),
    below: nameOf(rows[at + 1]?.item, feed.more ? "not read" : "none: it is the last"),
    around: `run \`${around}\` for the posts around it`,
  };
}
