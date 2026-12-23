import { defineApi, page, rest } from "axi-site-kit";
import { site } from "../../site.ts";

/** The chats of publications: a channel holds threads, a thread holds replies. */
export const operations = {
  "chat-page": page("/chat/{id}", { summary: "the chat of a publication by the publication's number: the page leads to its channel" }),
  "chat-channel": rest("GET", "/api/v1/chat/channels/{id}", { requires: ["channel.id:string"], summary: "one channel" }),
  "chat-threads": rest("GET", "/api/v1/chat/channels/{id}/posts", { requires: ["threads:array"], summary: "the threads of a channel" }),
  "chat-thread": rest("GET", "/api/v1/community/posts/{id}", { requires: ["communityPost.id:string"], summary: "one thread" }),
  "chat-replies": rest("GET", "/api/v1/community/posts/{id}/comments", { fixed: { query: { order: "asc", initial: "true" } }, requires: ["replies:array"], summary: "the replies in a thread" }),
  "chat-reactions": rest("GET", "/api/v1/community/posts/{id}/reactions", { requires: ["reactions:array"], summary: "who reacted to a thread" }),
  "chat-search": rest("GET", "/api/v1/chat/search", { requires: ["results:array"], summary: "search in a channel" }),
  "chat-reply": rest("POST", "/api/v1/community/posts/{id}/comments", { summary: "answer a thread" }),
  "chat-delete": rest("DELETE", "/api/v1/community/comments/{id}", { summary: "delete an own reply" }),
  "chat-react": rest("POST", "/api/v1/community/posts/{id}/reaction", { summary: "react to a thread" }),
  "chat-unreact": rest("DELETE", "/api/v1/community/posts/{id}/reaction", { summary: "take a reaction back" }),
  "chat-mute": rest("POST", "/api/v1/chat/channels/{id}/mute", { summary: "the notifications of a channel off or on" }),
  "chat-pin": rest("POST", "/api/v1/chat/channels/{id}/pin", { summary: "keep a channel on top" }),
  "chat-unpin": rest("DELETE", "/api/v1/chat/channels/{id}/pin", { summary: "no longer on top" }),
};

export const api = defineApi(site, operations);
