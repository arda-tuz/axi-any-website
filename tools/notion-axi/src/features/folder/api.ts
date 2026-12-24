import { defineApi, upload } from "axi-site-kit";
import { operations as shared } from "../../api.ts";
import { site } from "../../site.ts";
import { tool } from "../../ways.ts";

export const operations = {
  "mcp-folder-create": tool("create-folder", { write: true, summary: "make a folder" }),
  "mcp-folder-update": tool("update-folder", { write: true, summary: "put files or a folder into a folder, take files out" }),
  // The official API cannot reach into a folder, and the MCP server takes only files that were announced to itself.
  "mcp-upload-create": tool("create-file-upload", { write: true, summary: "announce a file to the MCP server" }),
  "ticket-upload-send": upload("/v1/mcp/file_uploads/{id}/send", { host: "uploads", summary: "send a file that was announced to the MCP server" }),
  records: shared.records,
  transact: shared.transact,
};

export const api = defineApi(site, operations);
