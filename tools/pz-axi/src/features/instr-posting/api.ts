import { defineApi } from "axi-site-kit";
import { piazzaRpc } from "../../api.ts";
import { site } from "../../site.ts";

/**
 * The requests of the instr-posting group: the instructor's New Post form (Post To, Posting
 * Options, polls), the Scheduled bin of the feed, and a post's audience changed on edit. Every call
 * is one JSON-RPC method of `/logic/api` (`piazzaRpc` in src/api.ts); the class page is read for what
 * only its `window.USER` holds. Ids carry the group's name so that they cannot clash with another
 * group's operation for the same method. What each one was seen sending: docs/api-notes.md.
 */
export const operations = {
  // New Post, "Post My ... !" / "Schedule My Post": the form with its Posting Options. A post answers the
  // new post; a scheduled one answers `{scheduled: true}` (seq 403), so nothing is required of the answer.
  "instr-posting-create": piazzaRpc("content.create", {
    write: true,
    requires: [],
    summary: "post a new question, note or poll as an instructor (Posting Options, Post To), or schedule it",
  }),
  // The Scheduled bin, the post's "Unschedule": it stays a draft. Answers "OK".
  "instr-posting-unschedule": piazzaRpc("network.unschedule_post", { write: true, summary: "unschedule a scheduled post (it stays a saved draft)" }),
  // Edit, Post To, Submit: the whole post with `visibility` ("all", a group id, or user ids with the author).
  "instr-posting-update": piazzaRpc("content.update", { write: true, summary: "save an edit of a post that changes who sees it (Post To)" }),
};

export const api = defineApi(site, operations);
