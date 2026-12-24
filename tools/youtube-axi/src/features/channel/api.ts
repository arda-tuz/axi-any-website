import { defineApi } from "axi-site-kit";
import { tube } from "../../api.ts";
import { site } from "../../site.ts";

export const operations = {
  subscribe: tube("subscription/subscribe", { write: true, summary: "subscribe to channels" }),
  unsubscribe: tube("subscription/unsubscribe", { write: true, summary: "leave channels" }),
  bell: tube("notification/modify_channel_preference", { write: true, summary: "how often a channel's bell rings" }),
};
export const api = defineApi(site, operations);
