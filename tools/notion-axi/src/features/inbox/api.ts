import { defineApi } from "axi-site-kit";
import { site } from "../../site.ts";
import { internal } from "../../ways.ts";

export const operations = {
  notifications: internal("getNotificationsForInbox", { write: false, requires: ["notifications:array"], summary: "the notifications of the inbox with the words the page shows; reading marks nothing as read" }),
  "unread-count": internal("getWorkspaceUnreadNotificationsCount", { write: false, summary: "the numbers of unread notifications" }),
  "notification-ids": internal("getUnvisitedNotificationIds", { write: false, requires: ["notificationIds:array"], summary: "the ids of notifications, read or unread, of the inbox (`mentions`) or of followed pages (`following`)" }),
};

export const api = defineApi(site, operations);
