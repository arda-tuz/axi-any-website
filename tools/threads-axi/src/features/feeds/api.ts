import { defineApi } from "axi-site-kit";
import { caller, mutation, query } from "../../graphql.ts";
import { site } from "../../site.ts";

/** Feeds of one's own: people and topics under a name, public or not. */
export const operations = {
  "feeds-one": query("BarcelonaCustomFeedColumnMetadataQuery", { requires: ["feed"], summary: "what a feed holds" }),
  "feeds-posts": query("BarcelonaCustomFeedRefetchableQuery", { requires: ["results.edges", "results.page_info"], summary: "the posts of a feed" }),
  "feeds-create": mutation("useBarcelonaCustomFeedCreationMutation", { summary: "make a feed" }),
  "feeds-edit": mutation("useBarcelonaCustomFeedEditMutation", { summary: "replace everything a feed is" }),
  "feeds-delete": mutation("useBarcelonaCustomFeedDeleteMutation", { summary: "delete a feed" }),
  "feeds-add": mutation("useBarcelonaAppendToCustomFeedMutation", { summary: "add a person or topic to a feed" }),
  "feeds-take-out": mutation("useBarcelonaPopFromCustomFeedMutation", { summary: "take a person or topic out of a feed" }),
  "feeds-follow": mutation("useBarcelonaCustomFeedFollowFeedFollowMutation", { summary: "follow somebody's feed" }),
  "feeds-unfollow": mutation("useBarcelonaCustomFeedFollowFeedUnfollowMutation", { summary: "stop following a feed" }),
  "feeds-parts": query("BarcelonaCustomFeedEditDialogQuery", { requires: ["xdt_text_app_get_interest_feed"], summary: "the name of a feed as its owner gave it, and its topics by name" }),
};
export const api = defineApi(site, operations);
export const { ask, input } = caller(api, operations);
