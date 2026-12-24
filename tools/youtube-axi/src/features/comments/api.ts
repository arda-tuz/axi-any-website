import { defineApi } from "axi-site-kit";
import { tube } from "../../api.ts";
import { site } from "../../site.ts";

export const operations = {
  "comment-write": tube("comment/create_comment", { write: true, summary: "a comment of its own below a video or a post" }),
  "comment-reply": tube("comment/create_comment_reply", { write: true, summary: "an answer below a comment" }),
  "comment-act": tube("comment/perform_comment_action", { write: true, summary: "like, dislike, take back, delete" }),
  "comment-edit": tube("comment/update_comment", { write: true, summary: "change the words of an own comment" }),
  "reply-edit": tube("comment/update_comment_reply", { write: true, summary: "change the words of an own reply" }),
};
export const api = defineApi(site, operations);
