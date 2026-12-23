import { flagInt, flagString, listView, usage, view, type FlagSpec, type Output, type Parsed } from "axi-site-kit";
import { api } from "./api.ts";
import { readFeed, storyRow } from "./rss.ts";

export const FEED_FLAGS: FlagSpec[] = [
  { name: "limit", type: "int", value: "<1-25>", desc: "So many of them (a feed holds the 10 newest, seldom more)" },
  { name: "since", type: "string", value: "<YYYY-MM-DD>", desc: "Only stories published on this day (UTC) or later" },
];

/** A day that is in the calendar. */
const isDay = (text: string): boolean => /^\d{4}-\d\d-\d\d$/.test(text) && new Date(`${text}T00:00Z`).toJSON()?.slice(0, 10) === text;

/** Every feed as the same list. A feed is the newest part of a longer list and does not say how long that is. */
export async function feedList(parsed: Parsed, wanted: { operation: "feed" | "feed-own" | "feed-topic" | "feed-tagged"; input: Record<string, unknown>; what: string; page: string; tabs?: string; older: string; only?: string; none?: string }): Promise<Output> {
  const since = flagString(parsed, "since");
  const limit = flagInt(parsed, "limit") ?? 25;
  if (since && !isDay(since)) usage(`'${since}' is no day`, ["Write it as `2026-12-01`"]);
  if (limit < 1 || limit > 25) usage("--limit is 1 to 25: a feed holds the newest stories only", [`More of them: \`${wanted.older}\``]);
  const feed = readFeed(String(await api.call(wanted.operation, wanted.input)));
  const all = feed.stories.filter((story) => (!since || story.published >= since) && (!wanted.only || story.topics.includes(wanted.only)));
  return listView({
    name: "stories",
    noun: "story",
    nouns: "stories",
    view: view(`${wanted.what}${feed.title ? ` (${feed.title})` : ""}`, "newest first, from Medium's feed"),
    page: wanted.page,
    ...(wanted.tabs ? { tabs: wanted.tabs } : {}),
    open: "medium-axi story view <id>",
    rows: all.slice(0, limit).map(storyRow),
    total: undefined,
    offset: 0,
    limit,
    emptyScope: since ? `since ${since} in this feed` : "in this feed",
    help: [...(wanted.none && !feed.stories.length ? [wanted.none] : []), ...(all.length > limit ? [`${all.length - limit} more of this feed: leave \`--limit\` out`] : []), `A feed ends after its newest stories. Older ones: \`${wanted.older}\``],
  });
}
