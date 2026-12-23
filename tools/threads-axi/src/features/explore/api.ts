import { defineApi } from "axi-site-kit";
import { caller, query } from "../../graphql.ts";
import { site } from "../../site.ts";

/** The search page before anything is typed. */
export const operations = {
  "explore-trends": query("BarcelonaSearchTrendingTopicsSectionQuery", { summary: "topics many talk about now" }),
  "explore-people": query("BarcelonaSearchRecommendedUsersRefetchableQuery", { summary: "people Threads suggests to follow" }),
};
export const api = defineApi(site, operations);
export const { ask, input } = caller(api, operations);
