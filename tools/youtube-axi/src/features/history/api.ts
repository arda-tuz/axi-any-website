import { defineApi } from "axi-site-kit";
import { tube } from "../../api.ts";
import { site } from "../../site.ts";

export const operations = {
  "history-change": tube("feedback", { write: true, requires: ["feedbackResponses[].isProcessed:boolean"], summary: "take a video out of the history, pause it, go on, clear it" }),
};
export const api = defineApi(site, operations);
