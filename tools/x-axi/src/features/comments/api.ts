import { defineApi } from "axi-site-kit";
import { query, variables } from "../../graphql.ts";
import { site } from "../../site.ts";

/** The comments of a post. None of these requests changes what the owner sees. */
export const operations = {
  "comments-page": query("TweetDetail", { requires: ["threaded_conversation_with_injections_v2.instructions:array"], summary: "a post with a page of its comments" }),
  "comments-hidden-by-author": query("hiddenRepliesModeratedTimelineQuery", { requires: ["tweet_result_by_rest_id:object"], summary: "the comments the author of the post hid" }),
};

export const api = defineApi(site, operations);

export const SORTS = { relevant: null, recent: "Recency", liked: "Likes" } as const;
export type Sort = keyof typeof SORTS;

export const readPage = (id: string, cursor: string | null, sort: Sort = "relevant"): Promise<unknown> =>
  api.call("comments-page", { body: variables("TweetDetail", { focalTweetId: id, cursor, rankingMode: SORTS[sort], referrer: null, ruxContext: null, withFocalTweet: cursor === null, withRuxInjections: null }) });

export const readHiddenByAuthor = (id: string, cursor: string | null): Promise<unknown> =>
  api.call("comments-hidden-by-author", { body: variables("hiddenRepliesModeratedTimelineQuery", { rootTweetId: id, count: 20, cursor }) });
