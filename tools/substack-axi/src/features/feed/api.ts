import { defineApi, rest } from "axi-site-kit";
import { site } from "../../site.ts";

/** The home feed, its tabs, and "hide this" on a row. */
export const operations = {
  feed: rest("GET", "/api/v1/reader/feed", { requires: ["items:array"], summary: "one part of a tab of the home feed" }),
  "feed-tabs": rest("GET", "/api/v1/reader/feed/tabs", { fixed: { query: { surface: "feed" } }, requires: ["tabs[].id:string", "tabs[].name:string"], summary: "the tabs of the home feed" }),
  "feed-hide": rest("POST", "/api/v1/note/c-{id}/hide", { summary: "hide a note from the feed" }),
  "feed-unhide": rest("DELETE", "/api/v1/note/c-{id}/hide", { body: "json", summary: "take the hiding back" }),
};

export const api = defineApi(site, operations);
