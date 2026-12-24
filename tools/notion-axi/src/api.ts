import { defineApi, page } from "axi-site-kit";
import { site } from "./site.ts";
import { internal, official, tool } from "./ways.ts";

/** What more than one group needs. A feature's own requests are in its group's `api.ts`. */
export const operations = {
  me: internal("getUserAnalyticsSettings", { write: false, tokens: false, requires: ["user_id:string"], summary: "who is signed in", probe: true }),
  spaces: internal("getSpaces", { write: false, tokens: false, cache: 86_400, summary: "the workspaces of the account, with their settings and the account's place in them" }),
  records: internal("syncRecordValues", { write: false, requires: ["recordMap"], summary: "records of the page's database, by table and id, as they are now" }),
  transact: internal("saveTransactionsFanout", { write: true, summary: "changes to records, as the page sends them" }),
  find: internal("search", { write: false, requires: ["results[].id:string"], summary: "the search of the page: words, filters, order, trash" }),
  "mcp-users": tool("get-users", { write: false, cache: 86_400, summary: "people and connections of the workspace" }),
  "rest-page": official("GET", "/v1/pages/{id}", { summary: "a page with its properties" }),
  "rest-data-source": official("GET", "/v1/data_sources/{id}", { cache: 600, summary: "a data source with its schema" }),
  "rest-page-update": official("PATCH", "/v1/pages/{id}", { summary: "change properties, icon, cover, lock or trash of a page" }),
  "mcp-fetch": tool("fetch", { write: false, summary: "a page, database, data source, view or resource as Notion's markdown" }),
  "page-home": page("/login", { tokens: false, summary: "a page of the site, for the version of its client" }),
};

export const api = defineApi(site, operations);
