import { defineApi, rest } from "axi-site-kit";
import { operations as shared } from "../../api.ts";
import { site } from "../../site.ts";

const thread = "/project/{project}/thread/{thread}";
const inDoc = "/project/{project}/doc/{doc}/thread/{thread}";
/** The review panel: comments with their answers, tracked changes. The mark in the text itself goes over the live channel. */
export const operations = {
  threads: rest("GET", "/project/{project}/threads", { summary: "all comments with their messages" }),
  ranges: rest("GET", "/project/{project}/ranges", { requires: ["[].id:string"], summary: "where comments and tracked changes stand in the text" }),
  "comment-say": rest("POST", `${thread}/messages`, { response: "text", summary: "write a comment or an answer" }),
  "comment-edit": rest("POST", `${thread}/messages/{message}/edit`, { response: "text", summary: "change a message of a comment" }),
  "comment-unsay": rest("DELETE", `${thread}/messages/{message}`, { response: "text", summary: "delete a message of a comment" }),
  "comment-resolve": rest("POST", `${inDoc}/resolve`, { body: "none", response: "text", summary: "mark a comment as resolved" }),
  "comment-reopen": rest("POST", `${inDoc}/reopen`, { body: "none", response: "text", summary: "open a resolved comment again" }),
  "comment-delete": rest("DELETE", inDoc, { response: "text", summary: "delete a comment with its answers" }),
  "changes-accept": rest("POST", "/project/{project}/doc/{doc}/changes/accept", { response: "text", summary: "accept tracked changes" }),
  "changes-track": rest("POST", "/project/{project}/track_changes", { response: "text", summary: "turn the tracking of changes on or off" }),
};

export const api = defineApi(site, operations);
/** With the live channel, for a comment that is put on a text and for a change that is taken back. */
export const both = defineApi(site, { ...shared, ...operations });
