import { defineApi } from "axi-site-kit";
import { caller, query } from "../../graphql.ts";
import { site } from "../../site.ts";

/** The page of a post: what stands above and below it, and who did something with it. */
export const operations = {
  "post-above": query("BarcelonaPostPageUpwardQuery", { requires: ["media"], summary: "the posts above a reply" }),
  "post-views": query("BarcelonaPostViewCountQuery", { summary: "how often a post was seen" }),
  "post-activity": query("BarcelonaFeedbackHubTabQuery", { requires: ["feedback_hub_tab_items.edges[].node"], summary: "who liked, reposted or quoted a post" }),
};
export const api = defineApi(site, operations);
export const { ask, input } = caller(api, operations);
