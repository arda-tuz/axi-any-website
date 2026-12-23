import { defineApi } from "axi-site-kit";
import { caller, query } from "../../graphql.ts";
import { site } from "../../site.ts";

/** The replies below a post, to their end. */
export const operations = {
  "comments-next": query("BarcelonaPostPageDirectRepliesRefetchQuery", { requires: ["media.text_post_app_info.direct_replies.edges"], summary: "more replies to a post" }),
};
export const api = defineApi(site, operations);
export const { ask, input } = caller(api, operations);
