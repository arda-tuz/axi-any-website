import { defineApi } from "axi-site-kit";
import { caller, mutation, query } from "../../graphql.ts";
import { site } from "../../site.ts";

/** What a reader does with a post, and the list of the own likes. */
export const operations = {
  "react-likes": query("BarcelonaLikedPageRefetchableQuery", { requires: ["xdt_text_app_viewer.liked_media.edges"], summary: "the posts the account liked" }),
  "react-like": mutation("useTHLikeMutationLikeMutation", { summary: "like a post" }),
  "react-unlike": mutation("useTHLikeMutationUnlikeMutation", { summary: "take a like back" }),
  "react-repost": mutation("useTHCreateRepostMutation", { summary: "repost a post" }),
  "react-unrepost": mutation("useTHDeleteRepostMutation", { summary: "undo a repost" }),
  "react-vote": mutation("useTHPollVoteMutation", { summary: "vote in a poll" }),
};
export const api = defineApi(site, operations);
export const { ask, input } = caller(api, operations);
