import { defineApi } from "axi-site-kit";
import { piazzaRpc } from "../../api.ts";
import { site } from "../../site.ts";

/**
 * The requests of the post-marks group: the one-click marks on a post and its parts. Every mark is
 * one JSON-RPC call that answers `result: "OK"` (seen live in the write class); the page then
 * changes its own copy of the post. Ids carry the group's name so that they cannot clash with
 * another group's operation for the same method.
 *
 * - good question / good note, good answer / thanks, good comment / helpful: `content.add_feedback`
 *   and `content.remove_feedback {cid, type}`; `type` is `tag_endorse` for an answer and `tag_good`
 *   for everything else (the post, a followup, a reply). The page decides add or remove by whether
 *   the account's user id is in the item's `tag_endorse_arr` / `tag_good_arr`.
 * - follow: `content.bookmark` / `content.unbookmark {cid}` (the post's `is_bookmarked`).
 * - favorite: `content.mark_favorite` / `content.mark_unfavorite {cid}` (the post's `my_favorite`).
 * - archive (hide from the account's own feed): `network.del_item` / `network.add_item {cid}`; the post
 *   then lists under the feed's "Posts I Archived" filter (`posts-filter` of src/api.ts with `{hidden: 1}`).
 * - Flag as Inappropriate: `content.report_spam {cid}` (client code; it notifies the Piazza Team).
 *
 * The post is read through src/post.ts, which keeps its read state.
 */
export const operations = {
  "post-marks-add-feedback": piazzaRpc("content.add_feedback", { write: true, summary: "mark a post, answer, followup or reply good / helpful (the thumbs button)" }),
  "post-marks-remove-feedback": piazzaRpc("content.remove_feedback", { write: true, summary: "take back a good / helpful mark (the thumbs button again)" }),
  "post-marks-follow": piazzaRpc("content.bookmark", { write: true, summary: "follow a post (its updates are notified)" }),
  "post-marks-unfollow": piazzaRpc("content.unbookmark", { write: true, summary: "stop following a post" }),
  "post-marks-favorite": piazzaRpc("content.mark_favorite", { write: true, summary: "add a post to the account's favorites" }),
  "post-marks-unfavorite": piazzaRpc("content.mark_unfavorite", { write: true, summary: "remove a post from the account's favorites" }),
  "post-marks-archive": piazzaRpc("network.del_item", { write: true, summary: "archive a post: hide it from the account's own feed" }),
  "post-marks-unarchive": piazzaRpc("network.add_item", { write: true, summary: "unarchive a post: show it in the account's feed again" }),
  "post-marks-flag": piazzaRpc("content.report_spam", { write: true, summary: "flag a post or followup as inappropriate (notifies the Piazza Team)" }),
};

export const api = defineApi(site, operations);
