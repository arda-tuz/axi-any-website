import { readFileSync } from "node:fs";
import type { Fixture } from "axi-site-kit/testing";

/**
 * Builds answers in X's list form for the fake. Recon's fixtures hold the shape of an answer with
 * every text invented, the entry ids and type names too, so they cannot be read as a list. This
 * takes the shapes from the fixture and puts invented posts with real type names into them.
 */
type Json = any;

export interface SamplePost {
  id: string;
  by?: string;
  name?: string;
  text: string;
  at?: number;
  likes?: number;
  replies?: number;
  liked?: boolean;
  /** Any other member of the post, as X sends it. */
  more?: Json;
}

const CUT = ["quoted_tweet_results", "card", "note_tweet", "article", "birdwatch_pivot", "media_entities2", "url_entities", "mention_entities", "reply_to_results", "reply_to_user_results", "content_disclosure", "previous_counts"];

function firstPost(value: Json): Json {
  if (!value || typeof value !== "object") return undefined;
  if (value.details && value.rest_id && value.counts) return value;
  for (const inner of Object.values(value)) {
    const found = firstPost(inner);
    if (found) return found;
  }
  return undefined;
}

/** What X counts on a sample post. No two are alike, so that a command that prints one in the place of another is caught. */
export const COUNTS = { replies: 21, reposts: 32, quotes: 43, likes: 54, bookmarks: 65, views: 7600 };

/** A post in the shape the fixture has, with this content. */
export function post(fixture: Fixture, sample: SamplePost): Json {
  const out = structuredClone(firstPost(fixture.response.body)) as Json;
  for (const key of CUT) delete out[key];
  delete out.legacy?.retweeted_status_results;
  delete out.legacy?.quoted_status_permalink;
  out.__typename = "Tweet";
  out.rest_id = sample.id;
  out.details = { ...out.details, full_text: sample.text, created_at_ms: sample.at ?? Date.UTC(2026, 0, 5, 10) };
  out.counts = { ...out.counts, favorite_count: sample.likes ?? COUNTS.likes, reply_count: sample.replies ?? COUNTS.replies, retweet_count: COUNTS.reposts, quote_count: COUNTS.quotes, bookmark_count: COUNTS.bookmarks };
  out.views = { ...out.views, state: "EnabledWithCount", count: String(COUNTS.views) };
  out.perspective = { ...out.perspective, favorited: sample.liked ?? false, retweeted: false, bookmarked: false };
  const user = out.core.user_results.result;
  user.__typename = "User";
  user.core = { ...user.core, name: sample.name ?? "Sample Writer", screen_name: sample.by ?? "sample_writer" };
  return { ...out, ...sample.more };
}

/** The whole texts of posts that a fake hands out cut, by id. In the many-posts answer they come without the targets of their links, as X sends them. */
export const LONG_TEXTS = new Map<string, { text: string; links?: Array<{ url: string; expanded_url: string }> }>();
/** The small form X uses for a post inside a quoted post: a long text is cut, and nothing says so. */
export function smallForm(result: Json): Json {
  const { note_tweet, grok_annotations, cashtag_attachments, perspective, ...small } = result;
  return small;
}
export function cutInside(result: Json, long: string, links?: Array<{ url: string; expanded_url: string }>): Json {
  const small = smallForm(result);
  LONG_TEXTS.set(result.rest_id, { text: long, ...(links ? { links } : {}) });
  return { ...small, details: { ...small.details, full_text: long.slice(0, 278) } };
}

/** The same post read on its own: the whole text, with the targets of its links. */
export const opened = (result: Json): Json => {
  const long = LONG_TEXTS.get(result.rest_id);
  return long ? { ...result, note_tweet: { note_tweet_results: { result: { text: long.text, entity_set: { urls: long.links ?? [] } } } } } : result;
};

const cursor = (type: string, value: string): Json => ({ entry_id: `cursor-${type.toLowerCase()}-1`, content: { __typename: "TimelineTimelineCursor", cursor_type: type, value } });
export const tweetItem = (result: Json, promoted = false): Json => ({ __typename: "TimelineTweet", tweet_results: { result }, ...(promoted ? { promotedMetadata: {} } : {}) });
export const tweetEntry = (result: Json, promoted = false): Json => ({ entry_id: `${promoted ? "promoted-tweet" : "tweet"}-${result.rest_id}`, content: { __typename: "TimelineTimelineItem", itemContent: tweetItem(result, promoted) } });

/** The instructions of one page: entries, then the cursors X always adds. */
export const instructions = (entries: Json[], cursors: { top?: string; bottom?: string }): Json[] => [
  { __typename: "TimelineAddEntries", entries: [...(cursors.top ? [cursor("Top", cursors.top)] : []), ...entries, ...(cursors.bottom ? [cursor("Bottom", cursors.bottom)] : [])] },
];

/**
 * A page of X's search. The first one has its cursors among the entries; from the second on they come as instructions of their own,
 * each with a single `entry` that takes the place of the old cursor (three pages in a row looked at live on 2026-12-22).
 */
export const searchPage = (entries: Json[], cursors: { top?: string; bottom?: string }, asked: string | null | undefined): Json[] => {
  if (!asked) return instructions(entries, cursors);
  const replace = (type: string, value: string): Json => ({ __typename: "TimelineReplaceEntry", entry_id_to_replace: `cursor-${type.toLowerCase()}-1`, entry: cursor(type, value) });
  return [...instructions(entries, {}), replace("Top", cursors.top ?? "T"), ...(cursors.bottom ? [replace("Bottom", cursors.bottom)] : [])];
};

/** The value of `--after` in the first line of `help` that has one: what an agent would copy. */
export const afterOf = (answer: Json): string => {
  const found = /--after (\S+)`/.exec((answer.help ?? []).join("\n"))?.[1];
  if (!found) throw new Error(`no --after in ${JSON.stringify(answer.help)}`);
  // A cursor with a sign that a shell reads is printed in quotes.
  return found.replace(/^'(.*)'$/, "$1");
};

/** The variables of a request, whether X's client sends them in the query (GET) or in the body (POST). */
export function variablesOf(request: { query?: Json; body?: Json }): Json {
  const given = request.body?.variables ?? request.query?.variables;
  return typeof given === "string" ? JSON.parse(given) : (Array.isArray(given) ? JSON.parse(given[0]) : given) ?? {};
}

export const fixtureOf = (file: string): Fixture => JSON.parse(readFileSync(file, "utf8")) as Fixture;
