import { defineApi, rest } from "axi-site-kit";
import { tube } from "../../api.ts";
import { site } from "../../site.ts";

export const operations = {
  search: tube("search", { summary: "the results for words, with the page's filters packed in `params`" }),
  suggest: rest("GET", "/complete/search", { host: "suggestions", fixed: { query: { client: "youtube", ds: "yt", hl: "en", oe: "utf8", xhr: "t" } }, summary: "what the search box offers while one types" }),
};
export const api = defineApi(site, operations);
