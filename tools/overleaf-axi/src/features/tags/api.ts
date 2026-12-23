import { defineApi, rest } from "axi-site-kit";
import { site } from "../../site.ts";

/** The account's own tags for its projects; nobody else sees them. */
export const operations = {
  "tag-new": rest("POST", "/tag", { requires: ["_id:string"], summary: "make a tag" }),
  "tag-edit": rest("POST", "/tag/{tag}/edit", { response: "text", summary: "rename a tag or give it another colour" }),
  "tag-delete": rest("DELETE", "/tag/{tag}", { response: "text", summary: "delete a tag" }),
  "tag-put": rest("POST", "/tag/{tag}/projects", { response: "text", summary: "put a tag on projects" }),
  "tag-take": rest("POST", "/tag/{tag}/projects/remove", { response: "text", summary: "take a tag off projects" }),
};

export const api = defineApi(site, operations);
