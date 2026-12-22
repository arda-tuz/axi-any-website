import { join } from "node:path";
import type { Fake } from "axi-site-kit/testing";
import { cutInside, fixtureOf, instructions, post, tweetEntry, tweetItem, variablesOf } from "../../../test/e2e/timeline.ts";

/** A post with more comments than one page holds, as X cuts them into pages, conversations, "Show replies" and probable spam. */
type Json = any;
export interface CommentsState {
  /** Every request for a page: the post, the cursor, the order. */
  asked: Array<{ focal: string; cursor: string | null; sort: string | null }>;
  /** After so many more pages X says that its limit is reached. */
  pagesLeft: number;
}

/** The id of the n-th sample post. */
export const idOf = (n: number): string => String(2000000000000000000n + BigInt(n));

/** Comment 31 quotes a post that quotes this one, which X sends cut. */
export const DEEP = `${"Words that X cuts inside a quoted post. ".repeat(9)}The last word: https://t.co/deeplink02`;

export default function install(fake: Fake): CommentsState {
  const state: CommentsState = { asked: [], pagesLeft: Number.POSITIVE_INFINITY };
  fake.allowAnonymous(["comments-picture"]);
  const shape = fixtureOf(join(import.meta.dirname, "fixtures", "comments-page.json"));
  const posts = new Map<number, Json>();
  /** `to` 0: no answer to anybody. `counted`: the replies X counts. */
  const make = (n: number, name: string, text: string, to: number, counted = 0, more: Json = {}): void => {
    const made = post(shape, { id: idOf(n), text, by: name, name: `The ${name}`, at: Date.UTC(2026, 0, 5, 10, n % 60), replies: counted, more: { ...(to ? { reply_to_results: { rest_id: idOf(to) } } : {}), ...more } });
    const user = structuredClone(made.core.user_results.result);
    user.rest_id = `9${name}`;
    posts.set(n, { ...made, core: { user_results: { result: user } } });
  };
  const photo = (name: string): Json => ({ media_entities2: [{ type: "photo", media_url_https: `https://pbs.twimg.com/media/${name}.jpg`, indices: [0, 0], original_info: { width: 640, height: 480 }, ext_alt_text: `The ${name}` }] });

  make(1, "writer", "What do you grow?", 0, 9);
  make(2, "writer", "The second part", 1);
  // 10: a conversation of five, of which the page shows two, "Show replies" a third, the comment's own page a fourth, and that one's page the last.
  make(10, "first", "Beans | and\n- peas\n\n| a | b |", 1, 2, photo("beans"));
  make(11, "writer", "Which beans?", 10, 1);
  make(12, "first", "Runner beans", 11);
  make(13, "second", "Mine died", 10, 1);
  make(14, "third", "Too much water", 13, 0, photo("pot"));
  make(20, "second", "Roses", 1, 0, { grok_translated_post_with_availability: { data: { source_language: "tr", translation: "Roses, in translation" } } });
  make(30, "third", "Tulips", 1);
  const deep = cutInside(post(shape, { id: idOf(33), by: "deep", text: "" }), DEEP, [{ url: "https://t.co/deeplink02", expanded_url: "https://garden.example/figs" }]);
  const quoted = { ...post(shape, { id: idOf(32), by: "second", text: "On figs" }), nested_quoted_tweet_results: { rest_id: deep.rest_id, result: deep } };
  make(31, "fourth", "Figs", 1, 0, { quoted_tweet_results: { rest_id: quoted.rest_id, result: quoted } });
  make(40, "robot", "Buy seeds now", 1);
  make(50, "rude", "I hate gardens", 1);
  make(60, "elsewhere", "Something that is no comment", 0);
  make(70, "seller", "An advertisement", 0);

  const at = (n: number): Json => posts.get(n);
  const show = (n: number): Json => tweetItem(at(n));
  const module = (id: string, items: Json[], cursor?: string): Json => ({
    entry_id: id,
    content: { __typename: "TimelineTimelineModule", items: [...items.map((itemContent, i) => ({ entry_id: `${id}-tweet-${i}`, item: { __typename: "TimelineTimelineItem", itemContent } })), ...(cursor ? [{ entry_id: `${id}-cursor-showmore`, item: { __typename: "TimelineTimelineItem", itemContent: { __typename: "TimelineTimelineCursor", cursor_type: "ShowMore", value: cursor } } }] : [])] },
  });
  const talk = (n: number, items: number[], cursor?: string): Json => module(`conversationthread-${idOf(n)}`, items.map(show), cursor);
  const last = (type: string, value: string): Json => ({ entry_id: `cursor-${type}`, content: { __typename: "TimelineTimelineCursor", cursor_type: type, value } });
  const ended = { __typename: "TimelineTerminateTimeline", direction: "Bottom" };
  const pages: Record<string, () => Json[]> = {
    "1:": () => instructions([
      tweetEntry(at(1)),
      module(`conversationthread-${idOf(2)}`, [{ ...show(2), display_type: "SelfThread" }]),
      talk(10, [10, 11], "replies-10"),
      module("conversationthread-70", [tweetItem(at(70), true)]),
      talk(20, [20]),
      // A comment that X names and does not show.
      module(`conversationthread-${idOf(25)}`, [{ __typename: "TimelineTweet", tweet_results: { rest_id: idOf(25), result: { __typename: "TweetTombstone", tombstone: { text: { text: "You're unable to view this Post" } } } } }]),
    ], { bottom: "two" }),
    "1:replies-10": () => [{ __typename: "TimelineAddToModule", module_entry_id: `conversationthread-${idOf(10)}`, module_items: [{ entry_id: "more", item: { __typename: "TimelineTimelineItem", itemContent: show(12) } }] }],
    "1:two": () => [{ __typename: "TimelineAddEntries", entries: [talk(30, [30]), talk(31, [31]), module("tweetdetailrelatedtweets-1", [show(60)]), last("ShowMoreThreads", "spam")] }],
    "1:spam": () => [{ __typename: "TimelineAddEntries", entries: [{ entry_id: "label", content: { __typename: "TimelineTimelineItem", itemContent: { __typename: "TimelineLabel", content: { text: "Probable spam" } } } }, talk(40, [40])] }, ended],
    "10:": () => [{ __typename: "TimelineAddEntries", entries: [tweetEntry(at(1)), tweetEntry(at(10)), talk(11, [11, 12]), talk(13, [13])] }, ended],
    "13:": () => [{ __typename: "TimelineAddEntries", entries: [tweetEntry(at(1)), tweetEntry(at(10)), tweetEntry(at(13)), talk(14, [14])] }, ended],
  };

  fake.handle("comments-page", (request) => {
    const v = variablesOf(request);
    state.asked.push({ focal: v.focalTweetId, cursor: v.cursor, sort: v.rankingMode });
    if (state.pagesLeft-- <= 0) return { unchecked: true, status: 429, headers: { "x-rate-limit-reset": String(Math.floor(Date.now() / 1000) + 600) }, body: "Rate limit exceeded" };
    const n = Number(BigInt(v.focalTweetId) - BigInt(idOf(0)));
    const page = pages[`${n}:${v.cursor ?? ""}`]?.() ?? [{ __typename: "TimelineAddEntries", entries: posts.has(n) ? [tweetEntry(at(n))] : [] }, ended];
    return { unchecked: true, body: { data: { threaded_conversation_with_injections_v2: { instructions: page } } } };
  });
  fake.handle("comments-hidden-by-author", (request) => {
    const { rootTweetId } = variablesOf(request);
    return { unchecked: true, body: { data: { tweet_result_by_rest_id: rootTweetId === idOf(999) ? {} : { result: { __typename: "Tweet", moderated_tweet_timeline: { timeline: { instructions: [{ __typename: "TimelineAddEntries", entries: rootTweetId === idOf(1) ? [tweetEntry(at(50))] : [] }] } } } } } } };
  });
  return state;
}
