import { join } from "node:path";
import type { Fake } from "axi-site-kit/testing";
import { fixtureOf, instructions, post, tweetEntry, tweetItem, variablesOf } from "../../../test/e2e/timeline.ts";

/** The notifications of the fake site: two pages, the two newest are new until they are marked as seen. */
export interface NotificationsState {
  unread: number;
  /** Everything after this time is new. */
  line: number;
  empty: boolean;
  /** X leaves out the line between new and seen. */
  silent?: boolean;
  /** Cursors that were sent as seen. */
  seen: string[];
}

const T = Date.UTC(2026, 0, 5, 10);
const MINUTE = 60_000;

export default function install(fake: Fake): NotificationsState {
  const state: NotificationsState = { unread: 9, line: T - 2 * MINUTE, empty: false, seen: [] };
  const shape = fixtureOf(join(import.meta.dirname, "fixtures", "notifications-list.json"));
  const sample = (id: string, text: string): any => post(shape, { id, text });
  const user = (name: string): unknown => ({ __typename: "TimelineNotificationUserRef", id_results: { id: name, result: { __typename: "User", core: { screen_name: name } } } });
  const entry = (n: number, element: string, itemContent: unknown): any => ({ entry_id: `notification-${n}`, sort_index: String(T - n * MINUTE), content: { __typename: "TimelineTimelineItem", client_event_info: { element }, itemContent } });
  const told = (text: string, users: string[], posts: any[], url: string): unknown => ({
    __typename: "TimelineNotification",
    rich_message: { text },
    url: { url, url_type: "ExternalUrl" },
    template: { from_users: users.map(user), target_objects: posts.map((result) => ({ __typename: "TimelineNotificationTweetRef", id_results: { id: "t", rest_id: result.rest_id, result } })) },
  });
  const mention = entry(1, "user_mentioned_you", tweetItem(sample("2000000000000000801", "@sample_reader is this a pond?")));
  const pages: Record<string, any[]> = {
    "": [
      entry(0, "users_followed_you", told("Ann &amp; 7 others followed you", ["ann_sample", "bo_sample"], [], "https://twitter.com/sample_reader/followers")),
      mention,
      // X names the accounts here, and has the posts themselves on a page of their own.
      { ...entry(4, "device_follow_tweet_notification_entry", { ...(told("New post notifications for Ann and Bo", [], [], "") as any), url: { url: "/2/notifications/device_follow.json", url_type: "UrtEndpoint" } }) },
      entry(5, "users_liked_your_tweet", told("Cem liked your post", ["cem_sample"], [sample("2000000000000000802", "My garden")], "https://twitter.com/sample_reader/status/2000000000000000802")),
    ],
    P2: [entry(9, "follow_from_recommended_user", told("Dia followed you", ["dia_sample"], [], "https://twitter.com/dia_sample"))],
  };
  fake.handle("notifications-list", (request) => {
    const { cursor, timelineType } = variablesOf(request);
    const all = state.empty ? [] : (pages[cursor ?? ""] ?? []);
    const entries = timelineType === "Mentions" ? all.filter((e) => e === mention) : all;
    const parts = [...instructions(entries, { top: "TOP", bottom: cursor === "P2" ? "P3" : "P2" }), ...(state.silent ? [] : [{ __typename: "TimelineMarkEntriesUnreadGreaterThanSortIndex", sort_index: String(state.line) }])];
    return { unchecked: true, body: { data: { viewer_v2: { user_results: { id: "u", result: { __typename: "User", id: "u", notification_timeline: { id: "n", timeline: { id: "t", instructions: parts } } } } } } } };
  });
  fake.handle("notifications-posts", (request) => {
    const { cursor } = variablesOf(request);
    const posts = cursor ? [] : [sample("2000000000000000811", "A frog moved in"), sample("2000000000000000810", "The pond is full")];
    return { unchecked: true, body: { data: { viewer_v2: { user_results: { id: "u", result: { __typename: "User", id: "u", tweet_notification_timeline: { id: "n", timeline: { id: "t", instructions: instructions(posts.map((result) => tweetEntry(result)), { top: "TOP", bottom: "D2" }) } } } } } } } };
  });
  fake.handle("notifications-badge", () => ({ body: { data: { viewer_v2: { user_results: { id: "u", result: { __typename: "User", id: "u", badge_counts: { grok_bot_primary_unread_count: 0, grok_bot_unread_conversations: 0, ntab_unread_count: state.unread, xchat_unread_count: 2 } } } } } } }));
  fake.handle("notifications-seen", (request) => {
    const { cursor } = variablesOf(request);
    state.seen.push(cursor);
    state.unread = 0;
    state.line = T;
    return { body: { data: { user_set_notification_last_seen_cursor: { cursor } } } };
  });
  return state;
}
