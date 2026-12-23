import { defineApi, rest } from "axi-site-kit";
import { site } from "../../site.ts";

/** Direct messages, and the list in which they stand beside the chats of publications. What Substack takes from its own page only is not here: `src/by-page.ts`. */
export const operations = {
  "messages-list": rest("GET", "/api/v1/messages/inbox", { fixed: { query: { sideload_publications: "true" } }, requires: ["threads:array"], summary: "the conversations and chats" }),
  "messages-invites": rest("GET", "/api/v1/messages/dm/invites", { summary: "requests from people you do not know" }),
  "messages-one": rest("GET", "/api/v1/messages/dm/{id}", { requires: ["thread.id:string", "replies:array"], summary: "one conversation" }),
  "messages-delete": rest("DELETE", "/api/v1/messages/dm/{id}/message", { summary: "delete an own message for everybody" }),
  "messages-leave": rest("DELETE", "/api/v1/messages/dm/{id}", { summary: "leave a conversation", response: "text" }),
  "messages-unreact": rest("DELETE", "/api/v1/messages/dm/{id}/react", { body: "json", summary: "take a reaction back" }),
  "messages-unpin": rest("DELETE", "/api/v1/messages/dm/{id}/pin", { summary: "no longer on top" }),
  "messages-unmute": rest("DELETE", "/api/v1/messages/dm/{id}/mute", { summary: "notifications of a conversation again" }),
};

export const api = defineApi(site, operations);
