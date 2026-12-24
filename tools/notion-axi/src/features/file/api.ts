import { defineApi, multipart, type Operation } from "axi-site-kit";
import { operations as shared } from "../../api.ts";
import { site } from "../../site.ts";
import { internal, official, tool } from "../../ways.ts";

const { surfaceKey: _, ...send }: Operation = multipart("/v1/file_uploads/{id}/send", { host: "api", fixed: { headers: { "notion-version": "2026-12-01" } }, summary: "send the bytes of a file, or of one part of it" });

export const operations = {
  "rest-upload-create": official("POST", "/v1/file_uploads", { requires: ["id:string"], summary: "announce a file" }),
  "rest-upload-send": send as Operation,
  "rest-upload-complete": official("POST", "/v1/file_uploads/{id}/complete", { requires: ["id:string"], summary: "say that every part of a file is there" }),
  "rest-upload": official("GET", "/v1/file_uploads/{id}", { requires: ["id:string"], summary: "one uploaded file" }),
  "rest-uploads": official("GET", "/v1/file_uploads", { requires: ["results[].id:string"], summary: "the files this tool uploaded" }),
  "file-addresses": internal("getSignedFileUrls", { write: false, requires: ["signedUrls"], summary: "addresses that open stored files for a short time" }),
  "mcp-file-content": tool("get-file-content", { write: false, summary: "what is in a file of a page" }),
  "mcp-attachment-text": tool("download-attachment", { write: false, summary: "the text of an uploaded file" }),
  "rest-page": shared["rest-page"],
  "rest-page-update": shared["rest-page-update"],
};

export const api = defineApi(site, operations);
