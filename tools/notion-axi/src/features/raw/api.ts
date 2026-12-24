import { defineApi, rpc } from "axi-site-kit";
import { site } from "../../site.ts";
import { internal, official } from "../../ways.ts";

const MCP = { host: "mcp", fixed: { body: { jsonrpc: "2.0", id: 1 }, headers: { accept: "application/json, text/event-stream" } } } as const;

/** Every endpoint and every tool Notion has, by its own name: what no command of its own covers yet, or never will. */
export const operations = {
  "rest-raw-get": official("GET", "/v1/{+path}", { summary: "any read of the official API" }),
  "rest-raw-post": official("POST", "/v1/{+path}", { summary: "any POST of the official API" }),
  "rest-raw-patch": official("PATCH", "/v1/{+path}", { summary: "any PATCH of the official API" }),
  "rest-raw-delete": official("DELETE", "/v1/{+path}", { summary: "any DELETE of the official API" }),
  "mcp-tools": rpc("/mcp", "tools/list", { ...MCP, write: false, cache: 86_400, surfaceKey: "tools/list", summary: "the tools of the MCP server with their schemas" }),
  "mcp-resources": rpc("/mcp", "resources/list", { ...MCP, write: false, cache: 86_400, surfaceKey: "resources/list", summary: "the guides of the MCP server" }),
  "mcp-resource": rpc("/mcp", "resources/read", { ...MCP, write: false, cache: 86_400, surfaceKey: "resources/read", summary: "one guide of the MCP server" }),
  "mcp-raw": rpc("/mcp", "tools/call", { ...MCP, write: true, surfaceKey: "tools/call", summary: "any tool of the MCP server" }),
  "page-raw": internal("{endpoint}", { write: true, summary: "any endpoint of the page's own API" }),
};

export const api = defineApi(site, operations);
