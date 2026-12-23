import { defineApi, rest } from "axi-site-kit";
import { site } from "../../site.ts";

/** Notes that are not published yet: kept as drafts, or with a time at which Substack publishes them. */
export const operations = {
  drafts: rest("GET", "/api/v1/feed/drafts", { requires: ["drafts:array"], summary: "the drafts of notes" }),
  draft: rest("GET", "/api/v1/feed/drafts/{id}", { requires: ["draft.id:number"], summary: "one draft" }),
  "draft-edit": rest("PATCH", "/api/v1/feed/comment/{id}", { summary: "change a draft, or give it a time" }),
  "draft-delete": rest("DELETE", "/api/v1/comment/{id}", { summary: "delete a draft" }),
};

export const api = defineApi(site, operations);
