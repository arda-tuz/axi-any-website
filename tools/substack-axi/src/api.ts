import { defineApi, page, rest } from "axi-site-kit";
import { site } from "./site.ts";

/**
 * The requests that belong to the site as a whole: who is signed in, the program files the surface reader fetches, and one
 * post, note, person or publication, which several groups need to name what they change. Everything else is declared in the
 * feature group's own `src/features/<group>/api.ts`; all of them share one operation table and one client.
 */
export const operations = {
  me: rest("GET", "/api/v1/user/profile/self", { requires: ["id:number"], summary: "who is signed in", probe: true }),
  // Pages and program files, read as text: by the surface reader in site.ts, and for the account's own address in src/me.ts.
  "page-home": page("/", { summary: "the start page" }),
  "asset-main": rest("GET", "/bundle/static/js/{file}", { host: "assets", response: "text", summary: "a program file the start page names" }),
  "asset-part": rest("GET", "/bundle/static/js/async/{file}", { host: "assets", response: "text", summary: "a program file that is loaded later" }),
  "post-one": rest("GET", "/api/v1/posts/by-id/{id}", { fixed: { query: { allowMeteredUnlock: "true" } }, requires: ["post.id:number", "post.title:string", "publication.id:number"], summary: "one post, whole, by its id" }),
  "post-slug": rest("GET", "/api/v1/posts/{slug}", { host: "publication", requires: ["id:number"], summary: "one post by the name in its address" }),
  "note-one": rest("GET", "/api/v1/reader/comment/{id}", { requires: ["item.comment.id:number"], summary: "one note or comment" }),
  "person-one": rest("GET", "/api/v1/user/{handle}/public_profile", { requires: ["id:number", "name:string"], summary: "one person" }),
  "publication-one": rest("GET", "/api/v1/publication/public/{id}", { requires: ["pub.id:number", "pub.name:string"], summary: "one publication by its id" }),
  "publication-newest": rest("GET", "/api/v1/archive", { host: "publication", fixed: { query: { sort: "new", limit: "1" } }, requires: ["posts:array"], summary: "a publication's newest post, which carries the publication's id" }),
  "reaction-names": rest("GET", "/api/v1/threads/reactions", { requires: ["reactionTypes:object"], summary: "the names of the reactions" }),
  // What hangs on a note, published or a draft: made first, then named by its id.
  "note-image": rest("POST", "/api/v1/image", { requires: ["url:string"], summary: "upload a picture" }),
  "note-attach": rest("POST", "/api/v1/comment/attachment", { requires: ["id:string"], summary: "make something that can hang on a note: a picture, a link, a poll" }),
  "note-draft": rest("POST", "/api/v1/comment/draft", { requires: ["id:number"], summary: "keep a note as a draft" }),
  "note-poll": rest("PATCH", "/api/v1/comment/attachment/{id}/poll", { summary: "the answers and the end of a poll" }),
};

export const api = defineApi(site, operations);
