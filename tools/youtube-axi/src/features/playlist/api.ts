import { defineApi } from "axi-site-kit";
import { tube } from "../../api.ts";
import { site } from "../../site.ts";

export const operations = {
  "playlist-create": tube("playlist/create", { write: true, requires: ["playlistId:string"], summary: "a new playlist" }),
  "playlist-edit": tube("browse/edit_playlist", { write: true, requires: ["status:string"], summary: "add, take out, move, rename, describe, who can see it" }),
  "playlist-delete": tube("playlist/delete", { write: true, summary: "delete an own playlist" }),
  "playlist-save": tube("like/like", { write: true, summary: "keep somebody's playlist among your own" }),
  "playlist-unsave": tube("like/removelike", { write: true, summary: "keep it no longer" }),
};
export const api = defineApi(site, operations);
