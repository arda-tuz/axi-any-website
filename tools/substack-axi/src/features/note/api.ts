import { defineApi, rest } from "axi-site-kit";
import { site } from "../../site.ts";

/** A note, and equally a comment under a post: Substack keeps both as the same thing. The note itself is `note-one` of the site. */
export const operations = {
  "note-translation": rest("GET", "/api/v1/note/c-{id}/translate", { requires: ["item:object"], summary: "a note in the account's language" }),
  "note-replies": rest("GET", "/api/v1/reader/comment/{id}/replies", { requires: ["commentBranches:array"], summary: "the replies below a note, by pages" }),
  "note-likers": rest("GET", "/api/v1/comment/{id}/reactors", { summary: "who liked a note" }),
  "note-restacks": rest("GET", "/api/v1/note/c-{id}/restacks", { requires: ["items:array"], summary: "the restacks of a note that have words" }),
  "note-restackers": rest("GET", "/api/v1/comment/{id}/restackers", { summary: "everybody who restacked a note, with words or without" }),
  "note-stats": rest("GET", "/api/v1/note_stats/c-{id}", { summary: "the numbers of an own note" }),
  "note-edit": rest("PATCH", "/api/v1/feed/comment/{id}", { summary: "change an own note" }),
  "comment-edit": rest("PATCH", "/api/v1/comment/{id}", { summary: "change an own comment under a post" }),
  "note-delete": rest("DELETE", "/api/v1/comment/{id}", { summary: "delete an own note or comment" }),
  "note-vote": rest("POST", "/api/v1/comment/attachment/{id}/poll/vote", { summary: "vote in a poll" }),
  "note-like": rest("POST", "/api/v1/comment/{id}/reaction", { summary: "like a note or comment" }),
  "note-unlike": rest("DELETE", "/api/v1/comment/{id}/reaction", { body: "json", summary: "take a like back" }),
  "note-save": rest("POST", "/api/v1/note/c-{id}/save", { body: "none", summary: "save a note" }),
  "note-unsave": rest("DELETE", "/api/v1/note/c-{id}/save", { summary: "take a note out of the saved ones" }),
  "note-restack": rest("POST", "/api/v1/restack/feed", { summary: "restack a note" }),
  "note-unrestack": rest("DELETE", "/api/v1/restack/feed", { body: "json", summary: "undo a restack" }),
  "note-mute": rest("POST", "/api/v1/notification_settings/comment/{id}/mute", { summary: "no more notifications about a note", response: "text" }),
  "note-unmute": rest("DELETE", "/api/v1/notification_settings/comment/{id}/mute", { summary: "notifications about a note again", response: "text" }),
};

export const api = defineApi(site, operations);
