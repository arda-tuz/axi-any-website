import { defineApi } from "axi-site-kit";
import { operations as shared } from "../../api.ts";
import { site } from "../../site.ts";
import { official, tool } from "../../ways.ts";

export const operations = {
  "rest-comment-create": official("POST", "/v1/comments", { requires: ["id:string", "discussion_id:string"], summary: "comment on a page or block, or reply" }),
  "rest-comment-update": official("PATCH", "/v1/comments/{id}", { requires: ["id:string"], summary: "change the text of a comment" }),
  "rest-comment-delete": official("DELETE", "/v1/comments/{id}", { requires: ["id:string"], summary: "delete a comment" }),
  "mcp-comment-create": tool("create-comment", { write: true, summary: "comment on words inside a page" }),
  transact: shared.transact,
};

export const api = defineApi(site, operations);
