import { defineApi } from "axi-site-kit";
import { FEED_ITEM, piazzaRpc } from "../../api.ts";
import { site } from "../../site.ts";

/**
 * The requests of the class feed and the class landing ("Class at a Glance"). Every call is one
 * JSON-RPC method of `/logic/api` (`piazzaRpc` in src/api.ts); the class page is read for what
 * only its `window.USER` holds (the class's enrolment and licence, the account's feed preferences).
 * The findings behind each line: docs/api-notes.md and docs/api-notes.md.
 */

export const operations = {
  "feed-search": piazzaRpc("network.search", { write: false, requires: FEED_ITEM.map((path) => `[].${path}`), summary: "posts of a class that match a text" }),
  // Feed preferences of the account (all classes): feed.sort, feed_details, feed.icons, feed.followup_count, no_tips. Answer "OK".
  "feed-pref-set": piazzaRpc("user.set", { write: true, summary: "save one feed preference of the account (sort order or a view option)" }),
  "feed-pref-unset": piazzaRpc("user.unset", { write: true, summary: "remove one saved preference of the account (Show Tooltips back on)" }),
  "feed-mark-all": piazzaRpc("network.mark_all", { write: true, summary: "mark every post of a class read for this account" }),
  "feed-class-stats": piazzaRpc("network.get_instructor_stats", { write: false, requires: ["total_posts:number", "total_contributions:number", "unanswered_questions:number", "unanswered_followups:number", "instructors_response:number", "students_response:number"], summary: "the numbers of Class at a Glance" }),
  // Offered on the landing only when the class has summaries on (config.summarize_folders); never captured, from the client code.
  "feed-folder-summary": piazzaRpc("network.summarize_folder", { write: false, requires: ["text:string"], summary: "a written summary of the posts of one folder" }),
};

export const api = defineApi(site, operations);
