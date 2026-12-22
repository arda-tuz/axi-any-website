import { defineApi } from "axi-site-kit";
import { mutation, query } from "../../graphql.ts";
import { site } from "../../site.ts";

/**
 * What writing needs over HTTP: a look at the post that is answered, quoted or deleted, and the delete. Creating a post is not here: X answers CreateTweet with 200 and an
 * id when it does not come from its own page, and publishes nothing.
 */
export const operations = {
  "write-post": query("TweetResultByRestId", { summary: "the post that is answered, quoted or deleted" }),
  "write-community": query("CommunityByRestId", { summary: "the community a post goes into: whether the owner may post there, and its rules" }),
  "write-communities": query("communitiesMembershipsQuery", { requires: ["viewer_v2.user_results.result.community_memberships_timeline:object"], summary: "the owner's communities, to find one by its name" }),
  "write-delete": mutation("deleteTweetMutation", { summary: "delete an own post" }),
};

export const api = defineApi(site, operations);
