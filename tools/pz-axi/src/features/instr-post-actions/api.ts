import { defineApi } from "axi-site-kit";
import { piazzaRpc } from "../../api.ts";
import { site } from "../../site.ts";

/**
 * The requests of the instr-post-actions group: what an instructor does to a post from its menus and
 * its answer boxes. Every call is one JSON-RPC method of `/logic/api` (`piazzaRpc` in src/api.ts); the
 * class page is read for what only its `window.USER` holds. Ids carry the group's name so that they
 * cannot clash with another group's operation for the same method. What each one was seen sending and
 * answering: docs/api-notes.md.
 *
 * Reading a post (`content.get`) marks it read: the commands that do not change the read state
 * themselves keep it with the feed (for the read state) and `content.mark_unread` (a copy of the guard
 * of the post-read, post-marks and discussion groups, in shared.ts).
 */
export const operations = {
  // Post Actions / feed item menu, "Pin (to top of everyone's feed)" and "Unpin": the post id; both answer the feed item.
  "instr-post-actions-pin": piazzaRpc("content.pin", { write: true, requires: ["item.id:string", "item.nr:number", "item.tags:array"], summary: "pin a post to the top of everyone's feed" }),
  "instr-post-actions-unpin": piazzaRpc("content.unpin", { write: true, requires: ["item.id:string", "item.nr:number", "item.tags:array"], summary: "unpin a post from the top of everyone's feed" }),
  // Post Actions, "Add to Reading List": the instructor's edit with the reading-list options (seq 378). Answers the post,
  // or `{bad: <the post>}` when the revision sent is not the post's number of versions.
  "instr-post-actions-update": piazzaRpc("content.update", { write: true, requires: [], summary: "save an instructor's edit of a post: here its reading-list options" }),
  // The instructors' answer box, "Set timer" / "Timer length": `delay` in half hours, `false` turns it off (seq 379, 381, 382).
  "instr-post-actions-timer": piazzaRpc("content.update_timer", { write: true, summary: "set, change or clear the timer of a question's instructors' answer" }),
  // The post header's lock (a paid feature): `{cid, key: "locked", val}` with val true, {date, time, i} or false (qa bundle).
  "instr-post-actions-lock": piazzaRpc("content.set_config", { write: true, summary: "lock a post now or at a time, or unlock it (paid feature)" }),
  // Post Actions / feed item menu, "Delete (from everyone's feed)", modal Delete (seq 438). Answers "OK", also for a deleted post.
  "instr-post-actions-delete": piazzaRpc("content.delete", { write: true, summary: "delete a post from everyone's feed" }),
  // The User Ban Console: `{cid, idx, days}`, idx the contribution's place in the post's change log, days 1, 7, 14, 36525 or 0 (qa bundle).
  "instr-post-actions-ban": piazzaRpc("content.ban_user_from_network", { write: true, requires: [], summary: "ban the author of one contribution of a post from posting in the class, or lift the ban" }),
  // Feed item menu, "Copy to Another Class...": `{content_id, new_course_id}`, a private copy (qa bundle).
  "instr-post-actions-clone": piazzaRpc("network.clone_single_content", { write: true, summary: "copy a post to another class the account teaches, as a private post" }),
  // The students' answer menu, "Reset Students' Answer", modal Reset: the question's id (qa bundle).
  "instr-post-actions-reset-answer": piazzaRpc("content.delete_student_answer", { write: true, summary: "reset the students' answer of a question (removes it and its versions)" }),
  // The thumbs button of a post (tag_good) or of an answer (tag_endorse), as an instructor (seq 488, 489).
  "instr-post-actions-endorse": piazzaRpc("content.add_feedback", { write: true, summary: "endorse a post or an answer (as an instructor: \"Endorsed by Instructor\")" }),
  "instr-post-actions-unendorse": piazzaRpc("content.remove_feedback", { write: true, summary: "take back an endorsement of a post or an answer" }),
  // Feed options, "Display student feed": the feed with `student_view: true` (seq 484).
  "instr-post-actions-student-feed": piazzaRpc("network.get_my_feed", {
    write: false,
    requires: ["feed[].id:string", "feed[].nr:number", "feed[].subject:string", "feed[].type:string", "more:boolean"],
    summary: "the class feed as a student sees it (Display student feed)",
  }),
};

export const api = defineApi(site, operations);
