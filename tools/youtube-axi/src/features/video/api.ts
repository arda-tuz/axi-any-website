import { defineApi } from "axi-site-kit";
import { tube } from "../../api.ts";
import { site } from "../../site.ts";

export const operations = {
  like: tube("like/like", { write: true, summary: "like a video" }),
  dislike: tube("like/dislike", { write: true, summary: "dislike a video" }),
  unlike: tube("like/removelike", { write: true, summary: "take a like or dislike back" }),
};
export const api = defineApi(site, operations);
