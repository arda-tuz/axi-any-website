import { defineApi } from "axi-site-kit";
import { piazzaRpc } from "../../api.ts";
import { site } from "../../site.ts";

/**
 * The requests of the instr-live group: a Live Q&A session as its instructor runs it. Every call is
 * one JSON-RPC method of `/logic/api` (`piazzaRpc` in src/api.ts); the class page is read for what
 * its `window.USER` holds: the account's role, the class's folders and the running session. Ids carry
 * the group's name so that they cannot clash with another group's operation for the same method.
 * What each one was seen sending and answering: docs/api-notes.md.
 */
export const operations = {
  // "Start Live Q&A" `{nid, new_state: true, hours}` (seq 444, 455) and "Stop Live Q&A" `{nid, new_state: false}`
  // (seq 454, 462). Both answer every session of the class and, while one runs, `current`.
  "instr-live-state": piazzaRpc("network.set_live_state", { write: true, requires: ["sessions"], summary: "start a Live Q&A session for a number of hours, or stop the running one" }),
  // New Post, Post To "Live Q&A session": `config: {live: "<the running session's id>"}` (seq 446, 457). Answers the new post.
  "instr-live-create": piazzaRpc("content.create", { write: true, requires: ["id:string", "nr:number", "config"], summary: "post a new question or note into the running Live Q&A session" }),
  // The open live question, "Close upvotes" (seq 450). Answers "OK"; the page has no way to open them again.
  "instr-live-upvote-close": piazzaRpc("content.upvote_close", { write: true, summary: "close the upvotes of a live question" }),
  // The open live question or its feed item's menu, "Move to class feed" (seq 451). Answers "OK"; the page has no way back.
  "instr-live-convert": piazzaRpc("content.convert_live_to_regular", { write: true, summary: "move a live question to the class feed" }),
};

export const api = defineApi(site, operations);
