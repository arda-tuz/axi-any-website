import { defineApi } from "axi-site-kit";
import { site } from "../../site.ts";
import { internal } from "../../ways.ts";

export const operations = {
  "activity-log": internal("getActivityLog", { write: false, requires: ["activityIds:array"], summary: "what changed in the workspace or on one page, the newest first" }),
};

export const api = defineApi(site, operations);
