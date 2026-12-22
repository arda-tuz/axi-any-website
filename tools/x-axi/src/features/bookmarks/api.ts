import { defineApi } from "axi-site-kit";
import { mutation, query } from "../../graphql.ts";
import { site } from "../../site.ts";

/** The bookmarks and their folders. X calls a folder a "bookmark collection". */
const FOLDERS = "viewer_v2.user_results.result.bookmark_collections_slice.items";

export const operations = {
  "bookmarks-list": query("BookmarkTimeline", { requires: ["bookmark_timeline_v2.timeline.instructions:array"], summary: "all bookmarks, the one saved last first" }),
  "bookmarks-search": query("bookmarkSearchQuery", { requires: ["search_by_raw_query.bookmarks_search_timeline.timeline.instructions:array"], summary: "bookmarks that match words" }),
  "bookmarks-folder": query("bookmarkCollectionQuery", { requires: ["bookmark_collection_timeline.timeline.instructions:array"], summary: "the posts of one folder" }),
  "bookmarks-folders": query("bookmarkFolderPagesQuery", { requires: [`${FOLDERS}[].id:string`, `${FOLDERS}[].name:string`], summary: "the folders", probe: true }),
  "bookmarks-membership": query("bookmarksAddToFolderQuery", { requires: [`${FOLDERS}[].id:string`, `${FOLDERS}[].name:string`, `${FOLDERS}[].contains_requested_tweet:boolean`], summary: "the folders, and which of them hold one post" }),
  "bookmarks-post": query("TweetResultByRestId", { summary: "one post: its author, and whether it is bookmarked" }),
  "bookmarks-add": mutation("BookmarkAdd", { requires: ["tweet_bookmark_put:string"], summary: "bookmark a post" }),
  "bookmarks-remove": mutation("BookmarkDelete", { requires: ["tweet_bookmark_delete:string"], summary: "remove a bookmark, from every folder too" }),
  "bookmarks-put": mutation("bookmarksAddToFolderPutMutation", { requires: ["done:string"], summary: "put a post into a folder (this alone does not bookmark it)" }),
  "bookmarks-take": mutation("shareButtonRemoveFromFolderMutation", { requires: ["done:string"], summary: "take a post out of a folder" }),
  "bookmarks-folder-create": mutation("bookmarksCreateFolderModalMutation", { requires: ["bookmark_collection_create.id:string"], summary: "create a folder" }),
  "bookmarks-folder-rename": mutation("bookmarksFolderModalsEditMutation", { requires: ["bookmark_collection_update.id:string"], summary: "rename a folder" }),
  "bookmarks-folder-delete": mutation("bookmarksFolderModalsDeleteMutation", { requires: ["bookmark_collection_delete:string"], summary: "delete a folder; its posts stay bookmarked" }),
};

export const api = defineApi(site, operations);
