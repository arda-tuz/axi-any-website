import { defineApi } from "axi-site-kit";
import { mutation, query } from "../../graphql.ts";
import { site } from "../../site.ts";

/** Communities of X: public groups with rules and moderators. Everybody can read them; only members post. */
export const operations = {
  "communities-mine": query("communitiesMembershipsQuery", { requires: ["viewer_v2.user_results.result.community_memberships_timeline:object"], summary: "the communities the owner is a member of" }),
  "communities-new": query("communitiesHomeQuery", { summary: "posts of the own communities, newest first" }),
  "communities-ranked": query("communitiesHomeRankedQuery", { summary: "posts of the own communities, ranked by X" }),
  "communities-search": query("communitiesSearchResultsQuery", { requires: ["communities_search_slice.items_results:array"], summary: "communities by words, 20 at most" }),
  "communities-topics": query("communitiesExploreTopicsQuery", { requires: ["fetch_user_community_topics.community_topics:array"], summary: "the topics X sorts communities by" }),
  "communities-explore": query("communitiesExploreQuery", { summary: "posts of communities X picks, by topic" }),
  "communities-one": query("CommunityByRestId", { summary: "what a community is, and what the owner may do there" }),
  "communities-posts": query("communityTimelineRankedQuery", { summary: "the posts of a community, in one of three orders" }),
  "communities-media": query("communityTimelineMediaQuery", { summary: "the posts of a community that have pictures or videos" }),
  "communities-words": query("searchCommunityPostsQuery", { summary: "the posts of a community by words" }),
  "communities-members": query("communityMembersQuery", { summary: "who is in a community" }),
  "communities-moderators": query("communityModeratorsQuery", { summary: "who moderates a community" }),
  "communities-join": mutation("communityJoinButtonJoinMutation", { summary: "join an open community" }),
  "communities-ask": mutation("communityJoinButtonRequestMutation", { summary: "ask the moderators to be let in" }),
  "communities-leave": mutation("communityJoinButtonLeaveMutation", { summary: "leave a community" }),
};

export type OperationId = keyof typeof operations;
export const api = defineApi(site, operations);
