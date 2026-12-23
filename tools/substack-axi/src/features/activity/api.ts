import { defineApi, rest } from "axi-site-kit";
import { site } from "../../site.ts";

/** What happened around the account, and how much of it is new. */
export const operations = {
  activity: rest("GET", "/api/v1/activity-feed-web", { fixed: { query: { filter: "all" } }, requires: ["activityItems:array"], summary: "the page Activity" }),
  "activity-unread": rest("GET", "/api/v1/activity/unread", { requires: ["count:number"], summary: "how much is new on the page Activity" }),
  "messages-unread": rest("GET", "/api/v1/messages/unread-count", { requires: ["unreadCount:number"], summary: "unread messages, chats and requests" }),
  "activity-seen": rest("POST", "/api/v1/activity/unread", { summary: "mark everything as seen" }),
};

export const api = defineApi(site, operations);
