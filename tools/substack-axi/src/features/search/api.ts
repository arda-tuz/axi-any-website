import { defineApi, rest } from "axi-site-kit";
import { site } from "../../site.ts";

/** The search of Substack: one request for each tab of its page. */
export const operations = {
  "search-top": rest("GET", "/api/v1/top/search", { requires: ["items:array"], summary: "tab Top" }),
  "search-recent": rest("GET", "/api/v1/recent/search", { requires: ["items:array"], summary: "tab Recent: notes and posts by time" }),
  "search-posts": rest("GET", "/api/v1/post/search", { fixed: { query: { includePlatformResults: "true" } }, requires: ["results:array"], summary: "tab Posts" }),
  "search-people": rest("GET", "/api/v1/profile/search", { requires: ["results:array"], summary: "tab People" }),
  "search-pubs": rest("GET", "/api/v1/publication/search", { requires: ["results:array"], summary: "tab Publications" }),
  "search-podcasts": rest("GET", "/api/v1/podcast/search", { requires: ["results:array"], summary: "tab Podcasts" }),
  "search-trending": rest("GET", "/api/v1/search/suggestions_v2", { requires: ["suggestedSearches:array"], summary: "what is being looked for, with a line about each" }),
};

export const api = defineApi(site, operations);
