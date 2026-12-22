import { defineApi } from "axi-site-kit";
import { piazzaRpc } from "../../api.ts";
import { site } from "../../site.ts";

/**
 * The requests of the post-write group: a new post, an edit of one, its deletion, the New Post
 * form's saved drafts, the editor's own draft of an edit in progress, uploads and the account's
 * uploaded files, the edit history switch, Convert to Note and Mark as Duplicate. Ids carry the
 * group's name so that they cannot clash with another group's operation for the same RPC method.
 * What each one was seen sending is in docs/api-notes.md and docs/api-notes.md.
 */
export const operations = {
  // New Post, Post My Question / Post My Note. Answers the new post (nr, id, history, change_log).
  "post-write-create": piazzaRpc("content.create", {
    write: true,
    requires: ["id:string", "nr:number", "type:string", "history[].subject:string", "folders:array"],
    summary: "post a new question or note to a class",
  }),
  // Edit, Submit: the whole post again with the next revision. Answers the whole post.
  "post-write-update": piazzaRpc("content.update", {
    write: true,
    requires: [],
    summary: "save an edit of a post (a new version), or convert a question to a note and back",
  }),
  // Post Actions, Delete. Answers "OK".
  "post-write-delete": piazzaRpc("content.delete", { write: true, summary: "delete a post" }),
  // The editor's server-side draft of what is being written ({type: self | followup | s_answer | i_answer}); body null discards it.
  "post-write-autosave": piazzaRpc("content.auto_save", { write: true, summary: "save (or, with no text, discard) the editor's draft of an edit in progress" }),
  // Post Actions, Mark as Duplicate: MERGES the duplicate into the target for good.
  "post-write-duplicate": piazzaRpc("content.duplicate", { write: true, summary: "mark a post as a duplicate of another (merges it into that post)" }),
  // The history toggle above the post's Question History: {cid, hide: "yes" | "no"}.
  "post-write-history": piazzaRpc("content.show_hide_history", { write: true, summary: "hide or show the edit history of a post" }),
  // Drafts bucket, trash, Yes.
  "post-write-draft-delete": piazzaRpc("network.delete_draft", { write: true, summary: "delete a saved post draft" }),
  // Insert file dialog: the account's earlier uploads in a class ({<nid>: {<fid>: {...}} | null}).
  "post-write-files": piazzaRpc("user.get_files", { write: false, requires: [], summary: "the files the account uploaded earlier in a class" }),
  // Insert file dialog, Remove (the file stays downloadable).
  "post-write-file-remove": piazzaRpc("user.remove_file", { write: true, summary: "remove a file from the account's earlier uploads" }),
};

export const api = defineApi(site, operations);
