import { join } from "node:path";
import type { Fake } from "axi-site-kit/testing";
import { fixtureOf, instructions, post, searchPage, tweetEntry, tweetItem, variablesOf } from "../../../test/e2e/timeline.ts";
import { network, type NetworkState } from "./fake-network.ts";

/** The invented accounts: an agency with everything on its profile, a protected one, one with nothing, one that asks to follow, and the owner's own. */
type Json = any;
export interface PeopleState {
  following: Record<string, boolean>;
  requested: boolean;
  /** So many profile reads after a write still show the state before it. */
  slow: number;
  /** The writes, in order: `follow 9001`. */
  writes: string[];
  asked: Array<{ of: string; variables: Json }>;
  /** So many reads of a tab below its first page fail with X's passing fault. */
  faults: number;
  /** X's limit is used up from the second page on. */
  limited: boolean;
  network: NetworkState;
}

export const idOf = (n: number): string => String(2000000000000003000n + BigInt(n));
const day = (n: number): number => Date.UTC(2026, 0, 31 - n, 10);
/** Posts of the tab Posts, X's 20 per page. */
export const POSTS = 45;

export default function install(fake: Fake): PeopleState {
  const state: PeopleState = { following: { "9001": false, "9002": false }, requested: false, slow: 0, writes: [], asked: [], faults: 0, limited: false, network: network(fake, (name) => name in profiles) };
  fake.allowAnonymous(["people-picture", "people-video"]);
  const shape = fixtureOf(join(import.meta.dirname, "fixtures", "people-post.json"));
  const make = (n: number, text: string, more: Json = {}, at = day(n % 30)): Json => post(shape, { id: idOf(n), by: "sample_agency", name: "Sample Agency", text, at, likes: n, more });
  const by = (result: Json, name: string): Json => {
    const user = structuredClone(result.core.user_results.result);
    user.core = { ...user.core, name: `The ${name}`, screen_name: name };
    return { ...result, core: { user_results: { result: user } } };
  };
  const answering = (n: number, name: string): Json => ({ reply_to_results: { rest_id: idOf(n) }, reply_to_user_results: { result: { core: { screen_name: name } } } });
  const picture = (name: string): Json => ({ type: "photo", media_url_https: `https://pbs.twimg.com/media/${name}.jpg`, original_info: { width: 1200, height: 800 }, ext_alt_text: `Alt of ${name}` });
  const film = (name: string, files = true): Json => ({ type: "video", media_url_https: `https://pbs.twimg.com/x/${name}.jpg`, original_info: { width: 1280, height: 720 }, video_info: { duration_millis: 21000, variants: files ? [{ content_type: "video/mp4", bitrate: 1, url: `https://video.twimg.com/amplify_video/1/vid/avc1/320x180/${name}.mp4` }, { content_type: "video/mp4", bitrate: 9, url: `https://video.twimg.com/amplify_video/1/vid/avc1/1280x720/${name}.mp4` }] : [] } });

  // The profiles.
  const profiles: Record<string, Json> = {
    sample_agency: {
      __typename: "User", rest_id: "9001", id: "u1", core: { name: "Sample Agency", screen_name: "sample_agency", created_at_ms: Date.UTC(2010, 4, 6) },
      profile_bio: { description: "We look up &amp; report. https://t.co/bio", entities: { description: { urls: [{ url: "https://t.co/bio", expanded_url: "https://agency.example/news", display_url: "agency.example/news", indices: [0, 1] }] }, url: { urls: [{ url: "https://t.co/web", expanded_url: "https://agency.example/", display_url: "agency.example" }] } } },
      location: { location: "Sample City" }, legacy_extended_profile: { birthdate: { day: 6, month: 5, year: 1990, visibility: "Public", year_visibility: "Public" } },
      verification: { is_blue_verified: true, verified_type: "Government" }, verification_info: { id: "v", reason: { description: { entities: [], text: "Verified" }, verified_since_msec: String(Date.UTC(2012, 0, 2)) } },
      relationship_counts: { followers: 1200, following: 7 }, business_account: { affiliates_count: 3 }, tweet_counts: { tweets: 230, media_tweets: 40 }, highlights_info: { can_highlight_tweets: true, highlighted_tweets: "1" },
      legacy: { can_dm: true, withheld_scope: "" }, privacy: { protected: false }, profile_image_shape: "Square",
    },
    sample_locked: { __typename: "User", rest_id: "9002", id: "u2", core: { name: "Locked", screen_name: "sample_locked", created_at_ms: Date.UTC(2011, 0, 1) }, profile_bio: { description: "", entities: { description: {} } }, privacy: { protected: true }, relationship_counts: { followers: 2, following: 1 }, tweet_counts: { tweets: 5, media_tweets: 0 }, legacy: { withheld_scope: "" }, profile_image_shape: "Circle" },
    sample_asker: { __typename: "User", rest_id: "9004", id: "u4", core: { name: "Asker", screen_name: "sample_asker", created_at_ms: Date.UTC(2020, 0, 1) }, profile_bio: { description: "", entities: { description: {} } }, privacy: { protected: false }, relationship_counts: { followers: 0, following: 0 }, tweet_counts: { tweets: 0, media_tweets: 0 }, legacy: { withheld_scope: "" }, profile_image_shape: "Circle" },
    sample_reader: { __typename: "User", rest_id: "1000000000000000001", id: "u9", core: { name: "Reader", screen_name: "sample_reader", created_at_ms: Date.UTC(2020, 0, 1) }, profile_bio: { description: "", entities: { description: {} } }, privacy: { protected: false }, relationship_counts: { followers: 0, following: 0 }, tweet_counts: { tweets: 0, media_tweets: 0 }, legacy: { withheld_scope: "" }, profile_image_shape: "Circle" },
    sample_quiet: { __typename: "User", rest_id: "9003", id: "u3", core: { name: "Quiet", screen_name: "sample_quiet", created_at_ms: Date.UTC(2020, 0, 1) }, profile_bio: { description: "", entities: { description: {} } }, privacy: { protected: false }, relationship_counts: { followers: 0, following: 0 }, tweet_counts: { tweets: 0, media_tweets: 0 }, legacy: { withheld_scope: "" }, profile_image_shape: "Circle" },
  };
  const named = (request: Json): string => String(variablesOf(request).screenName).toLowerCase();
  let stale = 0;
  let before: Json = {};
  fake.handle("person-profile", (request) => {
    const name = named(request);
    state.asked.push({ of: "profile", variables: variablesOf(request) });
    if (name === "sample_banned") return { unchecked: true, body: { data: { user_result_by_screen_name: { result: { __typename: "UserUnavailable", unavailable_reason: "Suspended", unavailable_message: { text: "X suspends accounts which violate the X Rules" } } } } } };
    const user = profiles[name];
    if (!user) return { unchecked: true, body: { data: {} } };
    const now = { following: state.following[user.rest_id] === true, requested: state.requested && name === "sample_locked" };
    const shown = stale > 0 ? before : now;
    if (stale > 0) stale--;
    return { unchecked: true, body: { data: { user_result_by_screen_name: { id: "r", result: { ...user, is_following: shown.following, follow_request_sent: shown.requested, privacy: { protected: user.privacy.protected || (name === "sample_reader" && state.network.closed) }, legacy: { ...user.legacy, notifications: shown.following && state.network.bell.has(user.rest_id), want_retweets: shown.following && !state.network.hidden.has(user.rest_id) }, relationship_perspectives: { following: shown.following, followed_by: state.network.followsOwner.get(user.rest_id) ?? name === "sample_agency", muting: state.network.muted.has(user.rest_id), blocking: state.network.blocked.has(user.rest_id), blocked_by: false } } } } } };
  });
  fake.handle("person-id", (request) => {
    const user = Object.values(profiles).find((p: Json) => p.rest_id === variablesOf(request).userId) as Json;
    return { unchecked: true, body: { data: { user_result_by_rest_id: { id: "r", ...(user ? { result: { __typename: "User", id: user.id, core: { screen_name: user.core.screen_name } } } : {}) } } } };
  });
  fake.handle("people-known", () => ({ unchecked: true, body: { users: ["friend_one", "friend_two", "friend_three"].map((screen_name) => ({ screen_name })), total_count: 12, next_cursor: 0 } }));
  fake.handle("people-about", (request) => {
    const user = profiles[named(request)];
    return { unchecked: true, body: { data: user ? { user_result_by_screen_name: { id: "r", result: { __typename: "User", id: user.id, rest_id: user.rest_id, core: user.core, privacy: user.privacy, verification: user.verification ?? {}, verification_info: { ...user.verification_info, is_identity_verified: false }, about_profile: { account_based_in: "Sampleland", location_accurate: false, source: "Sampleland App Store", username_changes: { count: "2", last_changed_at_msec: String(Date.UTC(2021, 2, 3)) } } } } } : {} } };
  });
  const press = (id: "people-follow" | "people-unfollow", on: boolean): void =>
    fake.handle(id, (request) => {
      const user = String((request.body as Json).user_id);
      before = { following: state.following[user] === true, requested: state.requested };
      stale = state.slow;
      state.writes.push(`${on ? "follow" : "unfollow"} ${user}`);
      if (on && user === "9002") state.requested = true;
      else state.following[user] = on;
      // As X does: the answer still tells the state before the call.
      return { unchecked: true, body: { id_str: user, following: before.following } };
    });
  press("people-follow", true);
  press("people-unfollow", false);

  fake.handle("people-cancel-request", (request) => {
    before = { following: false, requested: state.requested };
    stale = state.slow;
    state.writes.push(`cancel ${variablesOf(request).userId}`);
    state.requested = false;
    return { unchecked: true, body: { data: { cancel_follow_request: { __typename: "UserResults" } } } };
  });

  // The tabs.
  const answer = (list: string, all: Json[]): Json => ({ unchecked: true, body: { data: { user_result_by_screen_name: { id: "r", result: { __typename: "User", id: "u1", [list]: { id: "t", timeline: { id: "t2", instructions: all } } } } } } });
  const talk = (prefix: string, items: Json[]): Json => ({ entry_id: `${prefix}-${items.at(-1).rest_id}`, content: { __typename: "TimelineTimelineModule", items: items.map((result) => ({ entry_id: `${prefix}-tweet-${result.rest_id}`, item: { itemContent: result.gone ? { __typename: "TimelineTweet", tweet_results: {} } : tweetItem(result) } })) } });
  const suggestions = { entry_id: "who-to-follow-1", content: { __typename: "TimelineTimelineModule", items: [{ entry_id: "who-to-follow-1-user-5", item: { itemContent: { __typename: "TimelineUser", user_results: { result: { rest_id: "5" } } } } }] } };
  const tab = (id: string, list: string, pages: (cursor: string | null, variables: Json) => Json[]): void =>
    fake.handle(id, (request) => {
      const variables = variablesOf(request);
      state.asked.push({ of: id, variables });
      const name = named(request);
      if (!profiles[name]) return { unchecked: true, body: { data: {} } };
      if (state.limited && variables.cursor) return { unchecked: true, status: 429, headers: { "x-rate-limit-reset": String(Math.floor(Date.now() / 1000) + 600) }, body: "" };
      if (state.faults > 0 && variables.cursor) {
        state.faults--;
        return { unchecked: true, body: { errors: [{ message: "Dependency: Unspecified", code: 0 }], data: {} } };
      }
      if (name !== "sample_agency") return answer(list, instructions([], { top: "T", bottom: "B" }));
      return answer(list, pages(variables.cursor, variables));
    });
  const own = (n: number): Json => make(n, n === 4 ? `A long one. ${"Many words about the sky. ".repeat(20)}The end.` : `Post ${n}`, n === 4 ? { media_entities2: [picture("sky")] } : {});
  const pin = { __typename: "TimelinePinEntry", entry: tweetEntry(make(900, "Read this first")) };
  tab("people-posts", "profile_user_originals_timeline", (cursor, variables) => {
    if (variables.sortByMostLiked) return instructions(cursor ? [] : [tweetEntry(own(44)), tweetEntry(own(43))], { bottom: "END" });
    const from = Number(cursor ?? 0);
    const list = Array.from({ length: Math.max(0, Math.min(20, POSTS - from)) }, (_, i) => own(from + i + 1));
    const entries = list.map((result) => tweetEntry(result));
    if (from === 0) entries.splice(2, 0, suggestions, tweetEntry(make(990, "Buy this"), true));
    return [pin, ...instructions(entries, { top: "T", bottom: String(from + list.length) })];
  });
  const question = by(make(101, "A question for you"), "first_guest");
  tab("people-replies", "profile_user_replies_timeline", (cursor) =>
    instructions(cursor ? [] : [talk("profile-conversation", [question, make(102, "@first_guest An answer", answering(101, "first_guest"))]), talk("profile-conversation", [{ gone: true, rest_id: idOf(103) }, make(104, "To a lost post", answering(103, "second_guest"))]), talk("profile-conversation", [make(105, "My own remark", answering(4, "sample_agency"))])], { bottom: "R" }),
  );
  tab("people-reposts", "profile_user_reposts_timeline", (cursor) => instructions(cursor ? [] : [tweetEntry(make(110, "RT @first_guest: A quest", { legacy: { retweeted_status_results: { result: question } } }, Date.UTC(2026, 1, 1, 12)))], { bottom: "S" }));
  tab("people-photos", "profile_user_photo_timeline", (cursor) => {
    const tile = (n: number, files: Json[]): Json => ({ entry_id: `profile-photo-grid-0-tweet-${idOf(n)}`, item: { itemContent: tweetItem(make(n, `Album ${n}`, { media_entities2: files })) } });
    if (cursor === "G2") return [{ __typename: "TimelineAddToModule", module_entry_id: "profile-photo-grid-0", module_items: [tile(122, [picture("three")])] }, ...instructions([], { bottom: "G3" })];
    if (cursor) return instructions([], { bottom: "G3" });
    return [{ __typename: "TimelineTerminateTimeline", direction: "Top" }, ...instructions([{ entry_id: "profile-photo-grid-0", content: { __typename: "TimelineTimelineModule", items: [tile(120, [picture("one"), picture("two")]), tile(121, [picture("solo")])] } }], { bottom: "G2" })];
  });
  const clip = make(130, "A film without its files", { media_entities2: [film("dig", false)] });
  tab("people-videos", "profile_user_video_timeline", (cursor) => instructions(cursor ? [] : [tweetEntry(clip)], { bottom: "V" }));
  fake.handle("people-post", (request) => (variablesOf(request).restId === idOf(130) ? { unchecked: true, body: { data: { tweet_result_by_rest_id: { result: { ...clip, media_entities2: [film("dig")] } } } } } : { unchecked: true, body: { data: { tweet_result_by_rest_id: {} } } }));
  tab("people-articles", "profile_articles_timeline", (cursor) => instructions(cursor ? [] : [tweetEntry(make(140, "https://t.co/art", { article: { article_results: { result: { title: "How we look up", preview_text: "It began\nwith a telescope" } } } }))], { bottom: "A" }));
  tab("people-highlights", "profile_highlights_timeline", (cursor) => instructions(cursor ? [] : [tweetEntry(make(150, "Our best day"))], { bottom: "H" }));

  // The search knows posts that the tab no longer gives.
  fake.handle("people-search", (request) => {
    const v = variablesOf(request);
    state.asked.push({ of: "people-search", variables: v });
    // Up to the end of 2011 there are 45, on three pages.
    const from = Number(v.cursor ?? 0);
    const many = Array.from({ length: 45 }, (_, i) => make(400 + i, `Older ${i + 1}`, {}, Date.UTC(2011, 5, 1) - i * 86_400_000)).slice(from, from + 20);
    if (v.rawQuery.includes("until_time:1325375999")) return { unchecked: true, body: { data: { search_by_raw_query: { search_timeline: { timeline: { instructions: searchPage(many.map((result) => tweetEntry(result)), { bottom: String(from + many.length) }, v.cursor) } } } } } };
    const old = v.rawQuery.startsWith("from:sample_agency") && !v.cursor ? [make(160, "An old post", {}, Date.UTC(2015, 0, 2)), make(161, "@first_guest An old answer", answering(101, "first_guest"), Date.UTC(2015, 0, 1)), make(162, "My old thread goes on", answering(160, "sample_agency"), Date.UTC(2015, 0, 1))] : [];
    return { unchecked: true, body: { data: { search_by_raw_query: { search_timeline: { timeline: { instructions: searchPage(old.map((result) => tweetEntry(result)), { bottom: "Q" }, v.cursor) } } } } } };
  });
  return state;
}
