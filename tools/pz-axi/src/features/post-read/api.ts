import { defineApi, rest } from "axi-site-kit";
import { piazzaRpc } from "../../api.ts";
import { site } from "../../site.ts";

/**
 * The requests of the post-read group: one post (`content.get`), its read state, the attachments
 * linked from it, the similar-post lookup and the followup summary. Ids carry the group's name so
 * that they cannot clash with another group's operation for the same RPC method.
 *
 * The post itself, the class's unread and updated lists and "Mark as Unread" are the site's shared
 * operations (src/api.ts, called by src/post.ts, which reads a post without changing its read state).
 */
export const operations = {
  // What the page sends when it marks a post read without opening it (client code; the feed's read toggle).
  "post-read-mark-read": piazzaRpc("content.view", { write: true, summary: "mark a post read" }),
  // Similar posts, as the New Post form and the post editor look them up while a question is written.
  "post-read-similar": piazzaRpc("network.find_similar", {
    write: false,
    requires: ["query:string", "list[].nr:number", "list[].subject:string", "list[].id:string"],
    summary: "posts similar to a text (the editor's duplicate suggestions)",
  }),
  // The post's "Summarize" button over its followup discussions (AI summary; client code, no live instance).
  "post-read-followup-summary": piazzaRpc("content.get_followup_summary", { write: true, summary: "make (or update) the AI summary of a post's followup discussions; the post then shows it" }),
  // A file linked from a post: /redirect/s3?bucket=uploads&prefix=... answers 302 to the file host.
  // Commands fetch it with `download()`; declared so that the fixtures are backed.
  "post-read-file": rest("GET", "/redirect/s3", { response: "text", summary: "a file attached to a post (redirects to the file host)" }),
  "post-read-file-bytes": rest("GET", "/paste/{user}/{hash}/{name}", { host: "files", response: "text", summary: "the bytes of a post attachment on the file host" }),
};

export const api = defineApi(site, operations);
