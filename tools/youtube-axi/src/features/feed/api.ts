import { defineApi } from "axi-site-kit";
import { tube } from "../../api.ts";
import { site } from "../../site.ts";

export const operations = {
  feedback: tube("feedback", { write: true, requires: ["feedbackResponses[].isProcessed:boolean"], summary: "a choice in the menu of a row: not interested, remove from the history" }),
};
export const api = defineApi(site, operations);
