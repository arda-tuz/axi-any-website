import { defineApi } from "axi-site-kit";
import { mutation, query } from "../../graphql.ts";
import { site } from "../../site.ts";

/**
 * There is no operation for saving a new draft: X refuses it from here (needs-browser.md).
 * Texts that are not posted yet: drafts, and posts that X publishes by itself at a given time. Only the owner sees them.
 */
export const operations = {
  "drafts-post": query("TweetResultByRestId", { summary: "the post that a text answers or quotes" }),
  "drafts-list": query("draftPostsQuery", { requires: ["viewer_v2.draft_list.response_data:array"], summary: "all drafts, the newest first" }),
  "drafts-put": mutation("saveDraftTweetUpdateMutation", { summary: "replace a draft" }),
  "drafts-delete": mutation("deleteDraftTweetsMutation", { summary: "delete drafts" }),
  "drafts-scheduled": query("scheduledPostsQuery", { requires: ["viewer_v2.scheduled_tweet_list:array"], summary: "all scheduled posts, the next one first" }),
  "drafts-schedule": mutation("scheduleTweetCreateMutation", { summary: "schedule a new post" }),
  "drafts-reschedule": mutation("scheduleTweetUpdateMutation", { summary: "replace a scheduled post and its time" }),
  "drafts-unschedule": mutation("deleteScheduledTweetMutation", { summary: "delete a scheduled post" }),
};

export const api = defineApi(site, operations);
