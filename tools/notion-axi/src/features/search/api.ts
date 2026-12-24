import { defineApi } from "axi-site-kit";
import { site } from "../../site.ts";
import { tool } from "../../ways.ts";

export const operations = {
  "mcp-search": tool("search", { write: false, summary: "the search of the MCP server: pages, or people by name or email" }),
};

export const api = defineApi(site, operations);
