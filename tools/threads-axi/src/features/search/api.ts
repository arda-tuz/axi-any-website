import { defineApi } from "axi-site-kit";
import { caller, query } from "../../graphql.ts";
import { site } from "../../site.ts";

/** The search page and what it suggests. */
export const operations = {
  "search-posts": query("BarcelonaSearchResultsRefetchableQuery", { requires: ["searchResults.edges[].node.thread", "searchResults.page_info"], summary: "posts by words" }),
  "search-people": query("useBarcelonaAccountSearchGraphQLDataSourceQuery", { requires: ["xdt_api__v1__users__search_connection.edges[].node.username"], summary: "people by name" }),
  "search-words": query("useBarcelonaKeywordSearchGraphQLDataSourceQuery", { requires: ["xdt_api__v1__text_feed__keyword_search.keywords"], summary: "what the search box suggests" }),
};
export const api = defineApi(site, operations);
export const { ask, input } = caller(api, operations);
