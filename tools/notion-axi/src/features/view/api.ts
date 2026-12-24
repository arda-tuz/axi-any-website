import { defineApi } from "axi-site-kit";
import { operations as shared } from "../../api.ts";
import { site } from "../../site.ts";
import { official, tool } from "../../ways.ts";
import { operations as database } from "../db/api.ts";

export const operations = {
  "mcp-update-view": tool("update-view", { write: true, summary: "name and settings of a view, in Notion's view language" }),
  "rest-view-create": official("POST", "/v1/views", { summary: "a new view with filter, order and settings as the official API has them" }),
  "rest-view-update": official("PATCH", "/v1/views/{id}", { summary: "name, filter, quick filters and order of a view" }),
  "rest-view-delete": official("DELETE", "/v1/views/{id}", { summary: "delete a view" }),
};

/** A view is one part of a database, so its changes have steps of that group too. */
export const api = defineApi(site, { ...shared, ...database, ...operations });
