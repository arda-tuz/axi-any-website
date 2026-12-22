import { defineApi } from "axi-site-kit";
import { piazzaRpc } from "../../api.ts";
import { site } from "../../site.ts";

/**
 * The requests of the class-extra group: class statistics, class groups (join, leave), polls, the reading list, Live Q&A (the live feed, upvotes) and the teammate search. Every
 * call is one JSON-RPC method of `/logic/api` (`piazzaRpc` in src/api.ts); the class page is read for
 * what only its `window.USER` holds. Ids carry the group's name so that they cannot clash with another
 * group's operation for the same method. What each one was seen sending: docs/api-notes.md.
 */
export const operations = {
  // Statistics tab (paid feature). Never captured: the qa bundle's call, `{nid}`. The page fills in every
  // part the answer leaves out (`total`, `daily`, `top_users`, ...), so nothing is required here either.
  "class-extra-stats": piazzaRpc("network.get_stats", {
    write: false,
    requires: [],
    summary: "the class statistics: totals, usage per day, top contributors, participation (a paid feature)",
  }),
  // Poll, Submit: {cid, votes: [choice ids]}. Never captured (paid in the test classes); answers the poll's `data`.
  "class-extra-vote": piazzaRpc("content.vote", { write: true, summary: "vote in a poll (the chosen answers)" }),
  // Reading list, "I've read this" {cid, ver} and "Add back to reading list bin" {cid}.
  "class-extra-confirm-read": piazzaRpc("content.confirm_read", { write: true, summary: "confirm a reading-list post as read, or put it back on the reading list" }),
  // Live question, Upvote (only while its session runs; there is no undo). Answers "OK".
  "class-extra-upvote": piazzaRpc("content.upvote", { write: true, summary: "upvote a question of the running Live Q&A session" }),
  // Groups tab, Join {nid, section, join: 1} / Drop Group {nid, section, leave: 1}. Answers {}.
  "class-extra-sections": piazzaRpc("network.manage_users_to_sections", { write: true, summary: "join or drop a class group" }),
  // The "Search for Teammates!" post: every request of the class, with its responses.
  "class-extra-teammates": piazzaRpc("network.get_groups", { write: false, requires: ["groups:array"], summary: "the teammate-search requests of a class, with their responses" }),
  "class-extra-teammate-add": piazzaRpc("network.add_group", { write: true, requires: ["group_id:string"], summary: "post a teammate-search request (it cannot be deleted, only closed)" }),
  "class-extra-teammate-edit": piazzaRpc("network.update_group", { write: true, summary: "edit the account's own teammate-search request" }),
  "class-extra-teammate-status": piazzaRpc("network.update_group_status", { write: true, summary: "mark the account's own teammate-search request open or closed" }),
  "class-extra-teammate-respond": piazzaRpc("network.add_response", { write: true, requires: ["response_id:string"], summary: "respond to a teammate-search request" }),
  "class-extra-teammate-unrespond": piazzaRpc("network.delete_response", { write: true, summary: "delete the account's own response to a teammate-search request" }),
};

export const api = defineApi(site, operations);
