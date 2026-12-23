import { defineApi, rest } from "axi-site-kit";
import { site } from "../../site.ts";

/** The posts of the publications the account reads: what has arrived, what was seen, saved and archived. */
export const operations = {
  "inbox-top": rest("GET", "/api/v1/inbox/top", { requires: ["inboxItems:array"], summary: "the inbox in the order Priority" }),
  "inbox-posts": rest("GET", "/api/v1/reader/posts", { requires: ["inboxItems:array"], summary: "the inbox in the order Recent, and its posts by state: seen, paid, saved, archived" }),
  "inbox-saved": rest("GET", "/api/v1/reader/saved", { requires: ["items:array"], summary: "everything saved, posts and notes" }),
  "inbox-archive": rest("POST", "/api/v1/inbox/archive", { summary: "put a post out of the inbox", response: "text" }),
  "inbox-unarchive": rest("DELETE", "/api/v1/inbox/archive", { body: "json", summary: "put a post back into the inbox", response: "text" }),
};

export const api = defineApi(site, operations);
