import { join } from "node:path";
import type { Fake } from "axi-site-kit/testing";
import { fixtureOf, instructions, post, tweetEntry, tweetItem, variablesOf } from "../../../test/e2e/timeline.ts";

/** Home on the fake site: For you brings other posts on every read, Following always the same ones, newest first. */
export interface FeedState {
  /** How often For you was read from the top. */
  refreshes: number;
  /** The variables of every read of a timeline, in order. */
  asked: Array<Record<string, unknown>>;
  /** What was told about posts: the text of X that names the post, and whether it was taken back. */
  told: string[];
  /** How many of the next first pages of Following come without a post, as X sends some when requests run side by side. */
  hollow: number;
}

/** The post that the one in the tab Gardens quotes. */
export const QUOTED = "2000000000000000901";
const ROBOTS = "1000000000000000102";

export default function install(fake: Fake): FeedState {
  const state: FeedState = { refreshes: 0, asked: [], told: [], hollow: 0 };
  const shape = fixtureOf(join(import.meta.dirname, "fixtures", "home-timeline.json"));
  const sample = (n: number, text: string, more = {}): unknown => post(shape, { id: String(2000000000000000000n + BigInt(n)), text, likes: n, ...more });
  // Everything a row can hold. X gives no `indices` in some lists: then the media link is the last word of the text.
  const pond = sample(900, `A pond in spring\nwith frogs${" and more frogs".repeat(30)}. The last word https://t.co/pppppppppp`, { more: {
    media_entities2: [{ type: "photo", media_url_https: "https://pbs.twimg.com/media/pond.jpg", original_info: { width: 1200, height: 800 } }],
    quoted_tweet_results: { rest_id: QUOTED, result: sample(901, "What is quoted") },
    counts: { reply_count: 1, retweet_count: 3, quote_count: 2, favorite_count: 9 },
    views: { state: "Enabled" },
  } });
  // X sends what can be said about a post beside the list, and names it in the entry by a key.
  const page = (entries: any[], bottom: string, feedback = false): unknown => {
    const said = feedback ? entries.map((entry, i) => ({ ...entry, content: { ...entry.content, feedback_info: { feedback_keys: [`k${i}`] } } })) : entries;
    const actions = entries.flatMap((entry, i) => [
      { key: `k${i}`, value: { feedback_type: "DontLike", child_keys: [`f${i}`], has_undo_action: true, feedback_url: `/2/timeline/feedback.json?feedback_type=DontLike&action_metadata=${encodeURIComponent(`about+${entry.entry_id}/=`)}` } },
      { key: `f${i}`, value: { feedback_type: "SeeFewer", feedback_url: "/2/timeline/feedback.json?feedback_type=SeeFewer&action_metadata=other" } },
    ]);
    return { data: { home: { home_timeline_urt: { instructions: instructions(said, { top: "TOP", bottom }), ...(feedback ? { response_objects: { feedback_actions: actions } } : {}) } } } };
  };

  fake.handle("pinned-tabs", () => ({
    unchecked: true,
    body: { data: { pinned_timelines: { pinned_timelines: [{ __typename: "TagPinnedTimeline", name: "Garden Design", tab_label: "Gardens", tag: "1000000000000000101" }, { __typename: "TagPinnedTimeline", name: "Robotics", tab_label: "Robots", tag: ROBOTS }] } } },
  }));

  fake.handle("home-timeline", (request) => {
    const asked = variablesOf(request);
    state.asked.push(asked);
    if (asked.tag) return { unchecked: true, body: page([tweetEntry(asked.tag === ROBOTS ? sample(900, "A robot folds a towel") : pond)], "END") };
    if (asked.cursor) return { unchecked: true, body: page(asked.cursor.startsWith("P2") ? [tweetEntry(sample(50, "Below the first page"))] : [], "P3") };
    state.refreshes++;
    // X looks at no `count` here and picks other posts for every read, also behind one and the same cursor.
    const base = state.refreshes * 100;
    return { unchecked: true, body: page([tweetEntry(sample(base + 1, `Fresh post of refresh ${state.refreshes} &amp; more`)), tweetEntry(sample(base + 2, "Buy this"), true), tweetEntry(sample(base + 3, "Second post"))], "P2", true) };
  });

  fake.handle("home-feedback", (request: any) => {
    state.told.push(`${[request.query.action_metadata].flat()[0]} undo=${request.body.undo}`);
    return { unchecked: true, body: {} };
  });
  fake.handle("posts-one", (request) => {
    const id = String(variablesOf(request).restId);
    return { unchecked: true, body: { data: { tweet_result_by_rest_id: { result: sample(Number(BigInt(id) - 2000000000000000000n), "Second post") } } } };
  });

  fake.handle("home-following", (request) => {
    const asked = variablesOf(request);
    state.asked.push(asked);
    if (asked.cursor) return { unchecked: true, body: page([], "F3") };
    if (state.hollow > 0) {
      state.hollow--;
      return { unchecked: true, body: page([], "F2") };
    }
    // A repost stands at the time of the repost, above posts that are younger than the post it shares.
    const shared = sample(18, "RT @old_writer: An old post", { at: Date.UTC(2026, 0, 5, 9, 30), more: { legacy: { retweeted_status_results: { result: sample(2, "An old post", { by: "old_writer", at: Date.UTC(2026, 0, 1, 8) }) } } } });
    const talk = { entry_id: "home-conversation-1", content: { __typename: "TimelineTimelineModule", items: [sample(11, "The question"), sample(19, "The new answer")].map((result, i) => ({ entry_id: `home-conversation-1-tweet-${i}`, item: { itemContent: tweetItem(result) } })) } };
    return { unchecked: true, body: page([tweetEntry(sample(20, "Newest")), talk, tweetEntry(shared), tweetEntry(sample(12, "Older"))], "F2") };
  });
  return state;
}
