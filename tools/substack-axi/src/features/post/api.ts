import { defineApi, rest } from "axi-site-kit";
import { site } from "../../site.ts";

/** One post of a publication: its comments, who reacted, and what the account does with it. The post itself is `post-one` of the site. */
export const operations = {
  "post-translation": rest("GET", "/api/v1/posts/{id}/translate", { fixed: { query: { bodyFormat: "html" } }, summary: "a post in the account's language" }),
  "post-comments": rest("GET", "/api/v1/post/{id}/comments", { host: "publication", fixed: { query: { all_comments: "true" } }, requires: ["comments:array"], summary: "all comments of a post, nested" }),
  "post-likers": rest("GET", "/api/v1/post/{id}/reactors", { summary: "who liked a post" }),
  "post-restackers": rest("GET", "/api/v1/post/{id}/restackers", { summary: "who restacked a post" }),
  "post-comment": rest("POST", "/api/v1/post/{id}/comment", { requires: ["id:number"], summary: "comment on a post, or answer a comment" }),
  "post-like": rest("POST", "/api/v1/post/{id}/reaction", { summary: "like a post" }),
  "post-unlike": rest("DELETE", "/api/v1/post/{id}/reaction", { body: "json", summary: "take a like back" }),
  "post-save": rest("POST", "/api/v1/posts/saved", { summary: "save a post" }),
  "post-unsave": rest("DELETE", "/api/v1/posts/saved", { body: "json", summary: "take a post out of the saved ones" }),
  "post-restack": rest("POST", "/api/v1/restack/feed", { summary: "restack a post" }),
  "post-unrestack": rest("DELETE", "/api/v1/restack/feed", { body: "json", summary: "undo a restack" }),
};

export const api = defineApi(site, operations);
