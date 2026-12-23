import { defineApi } from "axi-site-kit";
import { caller, mutation, query } from "../../graphql.ts";
import { site } from "../../site.ts";

/** Communities: a topic with members, a page of its own and a sign beside the names of its members. */
export const operations = {
  "communities-page": query("BarcelonaCommunitiesPageQuery", { requires: ["viewer.user.profile_tags.edges"], summary: "the own communities and the ones Threads suggests" }),
  "communities-find": query("useBarcelonaSearchCommunityFilterDataSourceQuery", { requires: ["xdt_text_app_tags_search.edges[].node.entity"], summary: "communities by words" }),
  "communities-posts": query("BarcelonaSearchResultsRefetchableQuery", { requires: ["searchResults.edges[].node.thread", "searchResults.page_info"], summary: "the posts of a community" }),
  "communities-members": query("BarcelonaTagCommunitiesMembersDialogQueryRefetchableQuery", { summary: "the members of a community" }),
  "communities-join": mutation("useBarcelonaAddToProfileTagsMutation", { summary: "join a community" }),
  "communities-set": mutation("useBarcelonaUpdateBioInterestsMutation", { summary: "replace the list of the own communities" }),
};
export const api = defineApi(site, operations);
export const { ask, input } = caller(api, operations);
