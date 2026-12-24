import { defineApi } from "axi-site-kit";
import { operations as shared } from "../../api.ts";
import { site } from "../../site.ts";
import { official, tool } from "../../ways.ts";

export const operations = {
  "mcp-memory-search": tool("memory-search", { write: false, summary: "memories that fit some words" }),
  "mcp-memory-add": tool("create-pages", { write: true, summary: "save a memory" }),
  "mcp-memory-change": tool("update-page", { write: true, summary: "change a memory or the About page" }),
  "rest-memories": official("POST", "/v1/data_sources/{id}/query", { write: false, requires: ["results[].id:string"], summary: "the memories, newest first" }),
  "mcp-fetch": shared["mcp-fetch"],
  "rest-page-update": shared["rest-page-update"],
};

export const api = defineApi(site, operations);
