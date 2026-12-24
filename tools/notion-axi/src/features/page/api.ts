import { defineApi } from "axi-site-kit";
import { site } from "../../site.ts";
import { internal, official, tool } from "../../ways.ts";

export const operations = {
  "rest-page-markdown": official("GET", "/v1/pages/{id}/markdown", { requires: ["markdown:string"], summary: "the content of a page as Notion's markdown" }),
  "rest-page-markdown-update": official("PATCH", "/v1/pages/{id}/markdown", { summary: "find and replace, insert, or replace the whole content of a page; answers the new content" }),
  "rest-page-create": official("POST", "/v1/pages", { summary: "a new page below a page, in a database or in the private pages" }),
  "rest-page-property": official("GET", "/v1/pages/{id}/properties/{property}", { summary: "all values of one property: the page itself carries 25 at most" }),
  "rest-custom-emojis": official("GET", "/v1/custom_emojis", { cache: 600, summary: "the workspace's own emojis, by name" }),
  "rest-async-task": official("GET", "/v1/async_tasks/{id}", { summary: "how far a change is that Notion makes in the background" }),
  "mcp-get-async-task": tool("get-async-task", { write: false, summary: "the same for a task the MCP server started" }),
  "mcp-create-pages": tool("create-pages", { write: true, summary: "up to 100 pages at once, also in a teamspace, as memory, as a draft or as a template" }),
  "mcp-update-page": tool("update-page", { write: true, summary: "verification of a page" }),
  "mcp-move-pages": tool("move-pages", { write: true, summary: "up to 100 pages and databases to a new parent" }),
  "mcp-duplicate-page": tool("duplicate-page", { write: true, summary: "a copy of a page beside it" }),
  "mcp-list-page-backlinks": tool("list-page-backlinks", { write: false, summary: "what mentions or links to a page" }),
  "page-chunk": internal("loadCachedPageChunkV2", { write: false, requires: ["recordMap"], summary: "a page's record with everything above it, and the schema when it is a database" }),
  "export-start": internal("enqueueExportBlock", { write: false, requires: ["outputKey:string"], summary: "start an export; the file is read from the task's output" }),
  "task-output": internal("syncRecordValuesMain", { write: false, requires: ["recordMap"], summary: "the output of a background task" }),
  "page-analytics": internal("getPageAnalytics", { write: false, summary: "views of a page by day" }),
  "page-visitors": internal("getPageVisitors", { write: false, summary: "who opened a page last" }),
  "translate-view": internal("translatePage", { write: false, summary: "a page's text in another language, without changing the page (Notion AI)" }),
  "translate-copy": internal("translateSubtree", { write: true, summary: "a translated copy of a page (Notion AI)" }),
};

export const api = defineApi(site, operations);
