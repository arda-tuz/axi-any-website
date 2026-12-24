import { defineApi } from "axi-site-kit";
import { site } from "../../site.ts";
import { tool } from "../../ways.ts";

export const operations = {
  "mcp-favorites": tool("update-page-favorites", { write: true, summary: "put pages among the favorites, take them out, order them" }),
};

export const api = defineApi(site, operations);
