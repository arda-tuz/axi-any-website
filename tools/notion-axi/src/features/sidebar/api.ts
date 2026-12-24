import { defineApi } from "axi-site-kit";
import { site } from "../../site.ts";
import { tool } from "../../ways.ts";

export const operations = {
  "mcp-sidebar": tool("get-sidebar-tabs", { write: false, summary: "the tabs of the sidebar with their shortcuts and sections, and what can be added" }),
  "mcp-sidebar-set": tool("update-sidebar-tabs", { write: true, summary: "replace the tabs of the sidebar" }),
};

export const api = defineApi(site, operations);
