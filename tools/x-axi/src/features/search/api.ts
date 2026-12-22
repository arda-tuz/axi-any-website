import { defineApi } from "axi-site-kit";
import { query } from "../../graphql.ts";
import { site } from "../../site.ts";

/** X's search box: posts and people are one operation, the suggestions while typing another. */
export const operations = {
  "search-results": query("SearchByRawQuery", { requires: ["search_by_raw_query.search_timeline.timeline.instructions:array"], summary: "what X finds for a text: posts, people, posts with media" }),
  "search-suggestions": query("globalSearchTypeaheadQuery", { requires: ["viewer.search_search_by_raw_query.global_search_typeahead.items:array"], summary: "what the search box offers while somebody types" }),
};

export const api = defineApi(site, operations);
