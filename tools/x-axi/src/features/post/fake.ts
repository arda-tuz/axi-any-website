import { join } from "node:path";
import type { Fake } from "axi-site-kit/testing";
import { cutInside, fixtureOf, opened, smallForm, instructions, post, searchPage, tweetEntry, tweetItem, variablesOf } from "../../../test/e2e/timeline.ts";

/** Invented posts with everything a real one can carry, and the pages X builds around them. */
type Json = any;
export interface PostState {
  /** The variables of every request, by operation. */
  asked: Array<{ of: string; variables: Json }>;
}

/** The id of the n-th sample post. */
export const idOf = (n: number): string => String(2000000000000000000n + BigInt(n));
/** The long text: X sends it whole, with characters that a decoder of HTML entities would change. */
export const LONG = `First line & a "quote".\n\n\tif (a &lt; b && c > d) return;\n\nالسلام عليكم 👩‍🚀 日本語\n${"A long sentence that X cuts in lists. ".repeat(20)}\nThe last words, see https://t.co/aaaaaaaaaa`;
export const PLAIN = "A text of more than a hundred characters that X did not cut, because it ends long before the place at which it cuts.";
/** An own thread this long needs a second request. */
export const THREAD = 9;

/** The place of the link in the text is counted in characters. */
const picture = (name: string, link: string, text: string, more: Json = {}): Json => ({ type: "photo", media_url_https: `https://pbs.twimg.com/media/${name}.jpg`, url: link, indices: [[...text].length - 23, [...text].length], original_info: { width: 1200, height: 800 }, ...more });
const film = (name: string, seconds: number): Json => ({
  type: "video",
  media_url_https: `https://pbs.twimg.com/amplify_video_thumb/1/img/${name}.jpg`,
  indices: [0, 0],
  original_info: { width: 1920, height: 1080 },
  additional_media_info: { title: "Garden film", description: "How the pond was dug" },
  video_info: { duration_millis: seconds * 1000, variants: [{ content_type: "application/x-mpegURL", url: `https://video.twimg.com/amplify_video/1/pl/${name}.m3u8?tag=1` }, ...[[256000, "480x270"], [10368000, "1920x1080"], [2176000, "1280x720"]].map(([bitrate, size]) => ({ content_type: "video/mp4", bitrate, url: `https://video.twimg.com/amplify_video/1/vid/avc1/${size}/${name}.mp4?tag=1` }))] },
});
const card = (name: string, values: Record<string, Json>): Json => ({ card: { legacy: { name, binding_values: Object.entries(values).map(([key, v]) => ({ key, value: typeof v === "string" ? { string_value: v } : typeof v === "boolean" ? { boolean_value: v } : v })) } } });
const link = (short: string, target: string): Json => ({ url: short, expanded_url: target, display_url: target.slice(8, 20) });

export default function install(fake: Fake): PostState {
  const state: PostState = { asked: [] };
  fake.allowAnonymous(["post-picture", "post-video", "post-playlist", "post-subtitle-list", "post-subtitles"]);
  const shape = fixtureOf(join(import.meta.dirname, "fixtures", "post-one.json"));
  const make = (n: number, text: string, more: Json = {}): Json => post(shape, { id: idOf(n), text, at: Date.UTC(2026, 0, 5, 10, n % 60), more });
  const by = (result: Json, name: string): Json => {
    const user = structuredClone(result.core.user_results.result);
    user.rest_id = `9${name.length}`;
    user.core = { ...user.core, name: `The ${name}`, screen_name: name };
    return { ...result, core: { user_results: { result: user } } };
  };
  const answers = (n: number, name = "sample_writer"): Json => ({ reply_to_results: { rest_id: idOf(n) }, reply_to_user_results: { result: { core: { screen_name: name } } } });
  const holder = (result: Json): Json => ({ rest_id: result.rest_id, result });

  // 1 quotes 2, which quotes 3. X gives 3 only by name at one place and whole at another.
  const inner = "The innermost post &amp; its picture https://t.co/cccccccccc";
  const third = by(make(3, inner, { media_entities2: [picture("inner", "https://t.co/cccccccccc", inner)] }), "third_writer");
  const second = by(make(2, "What I quote", { quoted_tweet_results: { rest_id: idOf(3), result: { __typename: "Tweet", rest_id: idOf(3), core: third.core } }, nested_quoted_tweet_results: holder(third) }), "second_writer");
  const short = "👩‍🚀 First line &amp; a \"quote\". https://t.co/bbbbbbbbbb";
  const posts = new Map<string, Json>();
  const add = (...made: Json[]): void => made.forEach((one) => posts.set(one.rest_id, one));
  add(
    third,
    second,
    make(1, short, {
      note_tweet: { is_expandable: true, note_tweet_results: { result: { text: LONG, entity_set: { urls: [link("https://t.co/aaaaaaaaaa", "https://garden.example/a-long/path?x=1&y=2")] } } } },
      media_entities2: [picture("pond", "https://t.co/bbbbbbbbbb", short, { ext_alt_text: "A pond, seen from above", features: { all: { tags: [{ screen_name: "pond_keeper", name: "Keeper & Co", user_id: "71" }] } } }), film("dig", 21), { ...film("loop", 0), type: "animated_gif", additional_media_info: undefined }],
      quoted_tweet_results: holder(second),
      birdwatch_pivot: { destination_url: "https://x.com/i/birdwatch/n/1", subtitle: { text: "The pond is older than the post says." } },
      content_disclosure: { ai_generated_disclosure: { has_ai_generated_media: true } },
      counts: { reply_count: 5, retweet_count: 4, quote_count: 2, favorite_count: 30, bookmark_count: 6 },
      views: { state: "EnabledWithCount", count: "987" },
    }),
    make(4, "Which one?", card("poll2choice_text_only", { choice1_label: "Oak", choice1_count: "3", choice2_label: "Elm", choice2_count: "1", end_datetime_utc: "2026-01-06T10:00:00Z", counts_are_final: true })),
    make(5, "Which picture?", card("1906814671912599552:poll_choice_images", { choice1_label: "Red", choice1_count: "2", choice1_image_original: { image_value: { url: "https://pbs.twimg.com/card_img/1/red" } }, choice2_label: "Blue", choice2_count: "0", end_datetime_utc: "2030-01-06T10:00:00Z", counts_are_final: false })),
    make(6, "The quoted post is gone", { quoted_tweet_results: { rest_id: idOf(900), result: { __typename: "TweetTombstone", tombstone: { text: { text: "This Post was deleted by the Post author." } } } }, legacy: { quoted_status_permalink: { expanded: `https://x.com/gone_writer/status/${idOf(900)}` } } }),
    make(7, "A link https://t.co/dddddddddd", { url_entities: [link("https://t.co/dddddddddd", "https://garden.example/trees")], ...card("summary_large_image", { title: "Trees of the valley", description: "A walk | in pictures", vanity_url: "garden.example", card_url: "https://t.co/dddddddddd" }) }),
    make(8, "The words after the edit", { edit_control: { edit_control_initial: { edit_tweet_ids: [idOf(9), idOf(8)] } } }),
    make(9, "The words before the edit", { edit_control: { edit_control_initial: { edit_tweet_ids: [idOf(9), idOf(8)] } } }),
  );
  // 10 quotes 11, which quotes 12: X sends the long 12 cut there, and no one says so. 13 is long enough to be asked for, but whole.
  const deep = by(make(12, LONG), "third_writer");
  const plain = by(make(13, PLAIN), "third_writer");
  const middle = (n: number, inside: Json): Json => by(make(n, "In the middle", { nested_quoted_tweet_results: holder(inside) }), "second_writer");
  add(make(10, "Three deep", { quoted_tweet_results: holder(middle(11, cutInside(deep, LONG, [link("https://t.co/aaaaaaaaaa", "https://garden.example/a-long/path?x=1&y=2")]))) }));
  add(deep, make(14, "Three deep, and whole", { quoted_tweet_results: holder(middle(15, smallForm(plain))) }));
  // A thread of its own: 20 begins it, 21 to 28 go on.
  for (let i = 0; i < THREAD; i++) add(make(20 + i, `Part ${i + 1}`, i ? answers(19 + i) : {}));
  // Comments on post 1.
  const comment = (n: number, name: string, text: string, to: number, more: Json = {}): Json => by(make(n, text, { ...answers(to), ...more }), name);
  add(
    comment(40, "first_guest", "Lovely | pond\nsecond line", 1, { media_entities2: [picture("guest", "https://t.co/eeeeeeeeee", "", { ext_alt_text: "My own pond" })], quoted_tweet_results: holder(second) }),
    comment(41, "sample_writer", "Thank you", 40),
    comment(42, "second_guest", "How deep?", 1),
    comment(43, "third_guest", "Spam", 1),
  );

  const at = (n: number): Json => posts.get(idOf(n));
  const module = (n: number, items: Json[], cursor?: string): Json => ({
    entry_id: `conversationthread-${idOf(n)}`,
    content: { __typename: "TimelineTimelineModule", items: [...items.map((itemContent, i) => ({ entry_id: `conversationthread-${idOf(n)}-tweet-${i}`, item: { __typename: "TimelineTimelineItem", itemContent } })), ...(cursor ? [{ entry_id: `conversationthread-${idOf(n)}-cursor-showmore`, item: { __typename: "TimelineTimelineItem", itemContent: { __typename: "TimelineTimelineCursor", cursor_type: "ShowMore", value: cursor } } }] : [])] },
  });
  const own = (result: Json): Json => ({ ...tweetItem(result), display_type: "SelfThread" });
  const page = (list: Json[]): Json => ({ body: { data: { threaded_conversation_with_injections_v2: { instructions: list } } }, unchecked: true });
  const ended = { __typename: "TimelineTerminateTimeline", direction: "Bottom" };

  fake.handle("post-page", (request) => {
    const variables = variablesOf(request);
    state.asked.push({ of: "page", variables });
    const n = Number(BigInt(variables.focalTweetId) - BigInt(idOf(0)));
    const focal = at(n);
    if (!focal) return page([{ __typename: "TimelineAddEntries", entries: [{ entry_id: `tweet-${variables.focalTweetId}`, content: { __typename: "TimelineTimelineItem", itemContent: { __typename: "TimelineTweet", tweet_results: { rest_id: variables.focalTweetId } } } }] }, ended]);
    if (n >= 20 && n < 20 + THREAD) {
      const part = (from: number, to: number): Json[] => Array.from({ length: Math.max(0, to - from) }, (_, i) => at(from + i));
      if (variables.cursor === "rest") return page([{ __typename: "TimelineAddToModule", module_entry_id: `conversationthread-${idOf(n + 1)}`, module_items: part(n + 4, 20 + THREAD).map((result, i) => ({ entry_id: `more-${i}`, item: { __typename: "TimelineTimelineItem", itemContent: own(result) } })) }]);
      const below = part(n + 1, Math.min(n + 4, 20 + THREAD));
      return page([{ __typename: "TimelineAddEntries", entries: [...part(20, n + 1).map((result) => tweetEntry(result)), ...(below.length ? [module(n + 1, below.map(own), n + 4 < 20 + THREAD ? "rest" : undefined)] : [])] }, ended]);
    }
    if (n !== 1) return page([{ __typename: "TimelineAddEntries", entries: [tweetEntry(focal)] }, ended]);
    return page(instructions([
      tweetEntry(focal),
      module(40, [tweetItem(at(40)), tweetItem(at(41))]),
      module(70, [tweetItem(at(43), true)]),
      module(42, [tweetItem(at(42))]),
      { ...module(7, [tweetItem(at(7))]), entry_id: "tweetdetailrelatedtweets-1" },
    ], { bottom: "next" }));
  });

  fake.handle("post-one", (request) => {
    const { restId } = variablesOf(request);
    state.asked.push({ of: "one", variables: { restId } });
    return { unchecked: true, body: { data: { tweet_result_by_rest_id: { rest_id: restId, ...(posts.has(restId) ? { result: opened(posts.get(restId)) } : {}) } } } };
  });
  fake.handle("post-quotes", (request) => {
    const v = variablesOf(request);
    state.asked.push({ of: "quotes", variables: v });
    const from = Number(v.cursor ?? 0);
    const all = v.rawQuery.includes(`quoted_tweet_id:${idOf(2)} `) ? Array.from({ length: 45 }, (_, i) => make(100 + i, `Quote ${i + 1}`)) : [];
    const rows = all.slice(from, from + 20);
    return { unchecked: true, body: { data: { search_by_raw_query: { search_timeline: { timeline: { instructions: searchPage(rows.map((result) => tweetEntry(result)), { bottom: String(from + rows.length) }, v.cursor) } } } } } };
  });
  const guest = (name: string): Json => ({ entry_id: `user-${name}`, content: { __typename: "TimelineTimelineItem", itemContent: { __typename: "TimelineUser", user_results: { result: { __typename: "User", rest_id: `7${name}`, core: { name: `Guest ${name}`, screen_name: `guest_${name}` }, profile_bio: { description: "Grows trees, see https://t.co/guestlink1", entities: { description: { urls: [{ url: "https://t.co/guestlink1", expanded_url: "https://trees.example/" }] } } } } } } } });
  fake.handle("post-reposters", (request) => {
    const v = variablesOf(request);
    const from = Number(v.cursor ?? 0);
    const rows = (v.tweetId === idOf(1) ? ["one", "two", "three"] : []).slice(from).map(guest);
    // Post 2 has a list as X sends followers: every page says that nothing follows, only the place in the cursor is true.
    const list = v.tweetId === idOf(2)
      ? [{ __typename: "TimelineTerminateTimeline", direction: "Bottom" }, ...instructions(v.cursor ? [guest("five")] : [guest("four")], { bottom: v.cursor ? "0|98" : "55|99" })]
      : instructions(rows, { bottom: String(from + rows.length) });
    return { unchecked: true, body: { data: { retweeters_timeline: { timeline: { instructions: list } } } } };
  });
  fake.handle("post-history", (request) => {
    const { tweetId } = variablesOf(request);
    if (!posts.has(tweetId)) return { unchecked: true, body: { data: { tweet_result_by_rest_id: {} } } };
    const edited = tweetId === idOf(8);
    const entry = (name: string, header: string, result: Json): Json => ({ entry_id: name, content: { __typename: "TimelineTimelineModule", header: { text: header }, items: [{ entry_id: `${name}-${result.rest_id}`, item: { __typename: "TimelineTimelineItem", itemContent: tweetItem(result) } }] } });
    return { unchecked: true, body: { data: { tweet_result_by_rest_id: { rest_id: tweetId, result: { __typename: "Tweet", edit_history_timeline: edited ? { timeline: { instructions: [{ __typename: "TimelineAddEntries", entries: [entry("latestTweet", "Latest post", at(8)), entry("staleTweets", "Version history", at(9))] }, { __typename: "TimelineTerminateTimeline", direction: "TopAndBottom" }] } } : {} } } } } };
  });
  return state;
}
