import { defineApi } from "axi-site-kit";
import { caller, mutation, query } from "../../graphql.ts";
import { site } from "../../site.ts";

/** The page Activity and the number beside its sign. */
export const operations = {
  "notifications-list": query("BarcelonaActivityFeedV2ListPaginationQuery", { requires: ["notifications.edges[].node"], summary: "what happened, one part of it" }),
  "notifications-count": query("BarcelonaNotificationBadgeContextQueryDirectQuery", { requires: ["xdt_text_app_notification_badge.total_count"], summary: "how much of it is new" }),
  "notifications-seen": mutation("BarcelonaActivityFeedMarkInboxAsSeenMutation", { summary: "mark everything as seen" }),
};
export const api = defineApi(site, operations);
export const { ask, input } = caller(api, operations);
