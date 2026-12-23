import { defineApi, rest } from "axi-site-kit";
import { site } from "../../site.ts";

/** The settings a reader has. Password, e-mail address, picture and leaving Substack are not among them, by the owner's wish. */
export const operations = {
  notifications: rest("GET", "/api/v1/notification_settings", { summary: "which notifications come by e-mail and on the phone" }),
  "notifications-set": rest("PUT", "/api/v1/notification_settings", { summary: "one notification on or off", response: "text" }),
  "feed-controls": rest("GET", "/api/v1/reader/feed/controls", { summary: "what the feed shows more and less of" }),
  "feed-controls-set": rest("PUT", "/api/v1/reader/feed/controls/{name}", { summary: "more or less of something in the feed" }),
  "settings-read": rest("GET", "/api/v1/settings", { requires: ["settings:object"], summary: "the other switches of the settings page" }),
  "settings-set": rest("POST", "/api/v1/settings", { summary: "one of the other switches" }),
  "profile-set": rest("PUT", "/api/v1/user/profile", { summary: "name and bio" }),
};

export const api = defineApi(site, operations);
