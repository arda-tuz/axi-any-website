import { defineApi, rest } from "axi-site-kit";
import { site } from "../../site.ts";

/** The leaderboards and what Substack recommends. */
export const operations = {
  "explore-topics": rest("GET", "/api/v1/categories", { fixed: { query: { purpose: "leaderboard" } }, summary: "the topics of the leaderboards" }),
  "explore-leaders": rest("GET", "/api/v1/category/leaderboard/{id}/{ranking}", { requires: ["items:array"], summary: "one leaderboard" }),
  "explore-recommended": rest("GET", "/api/v1/reader/publications/recommended", { summary: "publications Substack recommends to the account" }),
  "explore-listen": rest("GET", "/api/v1/reader/listen_tab/feed", { fixed: { query: { part: "above_fold" } }, requires: ["items:array"], summary: "what there is to listen to and watch" }),
};

export const api = defineApi(site, operations);
