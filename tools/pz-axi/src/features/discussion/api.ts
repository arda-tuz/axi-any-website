import { defineApi } from "axi-site-kit";
import { piazzaRpc } from "../../api.ts";
import { site } from "../../site.ts";

/**
 * The requests of the discussion group: the answers of a question (the students' answer, a wiki
 * answer the class writes together, and the instructors' answer), the followup discussions under a
 * post and their replies. Ids carry the group's name so that they cannot clash with another group's
 * operation for the same RPC method. What each one was seen sending and answering is in
 * docs/api-notes.md and docs/api-notes.md.
 */
export const operations = {
  // The answer editor's Submit: the whole answer again with the version it was written on. Answers the
  // answer, or `{bad: <the answer as it is>}` when another edit got there first. `requires` stays empty for that reason.
  "discussion-answer": piazzaRpc("content.answer", { write: true, requires: [], summary: "write or edit the students' or the instructors' answer of a question" }),
  // The answer editor opens: the site notes that this account is editing that answer (others see "1 other user is editing this right now").
  "discussion-answer-edit": piazzaRpc("content.edit", { write: true, summary: "tell the site this account opened the editor of an answer (others see that it is being edited)" }),
  // The answer editor's Cancel: the site forgets that this account is editing (it takes the class only).
  "discussion-cancel-edit": piazzaRpc("content.cancel_edit", { write: true, summary: "tell the site this account closed the editor it had open in a class" }),
  // A new followup (type followup, cid: the post) or a reply to one (type feedback, cid: the followup). Answers the new item.
  "discussion-create": piazzaRpc("content.create", { write: true, requires: ["id:string", "type:string"], summary: "start a followup discussion under a post, or reply to a followup" }),
  // Edit of a followup or of a reply: its new text. Answers the followup (with its replies).
  "discussion-update": piazzaRpc("content.update", { write: true, requires: ["id:string", "type:string"], summary: "edit a followup or a reply" }),
  // The Resolved / Unresolved switch of a followup. Answers the followup (`no_answer` 1 when unresolved).
  "discussion-resolve": piazzaRpc("content.mark_resolved", { write: true, requires: ["id:string", "no_answer:number"], summary: "mark a followup resolved or unresolved" }),
  // Post Actions of a followup or reply, Delete (offered to instructors). Answers "OK".
  "discussion-delete": piazzaRpc("content.delete", { write: true, summary: "delete a followup or a reply" }),
  // The editor's server-side draft: {type: followup (a new followup, cid: the post) | feedback (a reply, cid: the followup)}; body null discards it.
  "discussion-draft": piazzaRpc("content.auto_save", { write: true, summary: "save or discard the draft of a new followup or reply" }),
};

export const api = defineApi(site, operations);
