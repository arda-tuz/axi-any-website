import { defineApi } from "axi-site-kit";
import { site } from "../../site.ts";
import { internal, tool } from "../../ways.ts";

/** What the trash window sends. The page group uses the same requests: a page is deleted, restored and purged from both places. */
export const operations = {
  "delete-records": internal("deleteContentRecords", { write: true, summary: "pages, databases and data sources to the trash, or for good with `permanentlyDelete`; several at once" }),
  "restore-record": internal("restoreRecord", { write: true, summary: "one record back out of the trash; where to is a choice when its parent is gone for good" }),
  "mcp-restore-pages": tool("restore-pages", { write: true, summary: "up to 20 pages or databases back out of the trash" }),
};

export const api = defineApi(site, operations);
