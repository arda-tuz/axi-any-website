import { defineApi } from "axi-site-kit";
import { site } from "../../site.ts";
import { internal, tool } from "../../ways.ts";

export const operations = {
  "recent-visits": internal("getRecentPageVisits", { write: false, requires: ["pages[].id:string"], summary: "the pages this account opened last, with the time of the visit" }),
  teams: internal("getTeamsV2", { write: false, requires: ["teams[].id:string"], summary: "the teamspaces of the workspace, with their pages" }),
  "mcp-list-pages": tool("list-pages", { write: false, summary: "recent pages, or the favorites, shared or private pages of the sidebar" }),
  "mcp-meetings": tool("query-meeting-notes", { write: false, summary: "the meeting notes of this account" }),
};

export const api = defineApi(site, operations);
