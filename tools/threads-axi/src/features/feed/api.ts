import { defineApi } from "axi-site-kit";
import { caller, mutation, query } from "../../graphql.ts";
import { site } from "../../site.ts";

/** The timelines of the home page, and what the menu of a post there does. */
export const operations = {
  feed: query("BarcelonaFeedPaginationDirectQuery", { requires: ["feedData.edges[].node", "feedData.page_info.has_next_page"], summary: "one part of a timeline of Home" }),
  "feed-hide": mutation("useTHHidePostMutationHidePostMutation", { summary: "hide a post from the feed" }),
  "feed-unhide": mutation("useTHUnhidePostMutationUnhidePostMutation", { summary: "show a hidden post again" }),
  "feed-reason": mutation("useBarcelonaSendNotInterestedReasonsMutation", { summary: "say why a post is of no interest" }),
  "feed-tabs": query("BarcelonaEditFeedsDialogQuery", { requires: ["xdt_text_app_all_followed_interest_feeds.interest_feeds"], summary: "the tabs of Home in their order" }),
  "feed-arrange": mutation("BarcelonaEditFeedsDialogMutation", { requires: ["xdt_text_app_update_interest_feeds_positions.interest_feeds"], summary: "put the tabs of Home into an order" }),
};
export const api = defineApi(site, operations);
export const { ask, input } = caller(api, operations);
