import { defineApi } from "axi-site-kit";
import { mutation, query } from "../../graphql.ts";
import { site } from "../../site.ts";

/** The notifications. Reading them leaves the number on the bell as it is; only `notifications-seen` clears it. */
export const operations = {
  "notifications-list": query("NotificationsTimeline", { requires: ["viewer_v2.user_results.result.notification_timeline.timeline.instructions:array"], summary: "the notifications, tab All or Mentions" }),
  "notifications-posts": query("tweetNotificationsQuery", { requires: ["viewer_v2.user_results.result.tweet_notification_timeline.timeline.instructions:array"], summary: "the new posts of the accounts whose bell is on" }),
  "notifications-badge": query("fetchNotificationBadgeCountsQuery", { requires: ["viewer_v2.user_results.result.badge_counts.ntab_unread_count:number"], summary: "the numbers on the bell and on Chat", probe: true }),
  "notifications-seen": mutation("useReportNotificationsSeenMutation", { requires: ["user_set_notification_last_seen_cursor.cursor:string"], summary: "mark the notifications as seen" }),
};

export const api = defineApi(site, operations);
