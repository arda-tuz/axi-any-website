import { defineApi, page } from "axi-site-kit";
import { BUNDLE_ROOT, CHAT } from "./client-code.ts";
import { query } from "./graphql.ts";
import { site } from "./site.ts";

/** The requests that belong to X as a whole; a feature's own are in its group's `api.ts`. */
export const operations = {
  "page-home": page("/home", { summary: "the start page: who is signed in, the web client's key" }),
  "asset-entry": page(`${BUNDLE_ROOT}/{file}`, { host: "assets", summary: "the entry bundle of the client code" }),
  "asset-chunk": page(`${BUNDLE_ROOT}/assets/{file}`, { host: "assets", summary: "a chunk of the client code" }),
  "chat-manifest": page(CHAT.manifest, { host: "chat", summary: "the files of Chat, a program of its own" }),
  "chat-chunk": page(`${CHAT.root}/assets/{file}`, { host: "assets", summary: "a file of Chat's client code" }),
  "person-profile": query("UserByScreenName", { summary: "a profile, with how the owner's account stands to it" }),
  "person-id": query("userIdRedirectQuery", { requires: ["user_result_by_rest_id:object"], summary: "the name that belongs to a user id" }),
  "account-rights": query("ViewerClaimsQuery", { requires: ["viewer.claims:array"], summary: "what the account's subscription allows: long posts, long videos" }),
  "posts-whole": query("playPostsQuery", { requires: ["tweet_results_by_rest_ids:array"], summary: "many posts by their ids: the whole text of those that X cuts inside another post" }),
  "posts-one": query("TweetResultByRestId", { requires: ["tweet_result_by_rest_id:object"], summary: "one post alone: the link targets of a text that was cut" }),
};

export const api = defineApi(site, operations);
