import { defineApi } from "axi-site-kit";
import { site } from "../../site.ts";
import { internal, tool } from "../../ways.ts";

export const operations = {
  "mcp-get-version-changes": tool("get-version-changes", { write: false, summary: "what changed between two times, before and after, and by whom" }),
  "mcp-view-version": tool("view-version", { write: false, summary: "a page or database as it was at a time" }),
  "history-times": internal("getRecordHistoryTimeline", { write: false, summary: "the times of all changes of a page and who made them" }),
  "history-names": internal("getRecordHistoryBookmarks", { write: false, summary: "the versions somebody gave a name" }),
  "history-name": internal("setRecordHistoryBookmark", { write: true, summary: "give the version at a time a name" }),
  "history-rename": internal("setRecordHistoryBookmarkName", { write: true, summary: "another name for a named version" }),
  "history-unname": internal("deleteRecordHistoryBookmark", { write: true, summary: "take the name of a version away; the version stays" }),
  "history-restore": internal("restoreVersionHistory", { write: true, summary: "put a page or database back to a time" }),
  "history-restore-state": internal("getRestoreVersionHistoryStatus", { write: false, summary: "whether that has ended" }),
  "history-snapshots": internal("getSnapshotsList", { write: false, summary: "the copies of a page that Notion keeps from time to time" }),
  "page-activity": internal("getActivityLog", { write: false, summary: "the edits of a page as its Activity tab lists them" }),
};

export const api = defineApi(site, operations);
