import { defineApi, dict, str, type Dict } from "axi-site-kit";
import { query, variables } from "../../graphql.ts";
import { findPost, type Found } from "../../one-post.ts";
import { quoteOf } from "../../post.ts";
import { site } from "../../site.ts";

/** One post in every depth. None of these requests changes what the owner sees: X counts a view with a request of its own. */
export const operations = {
  "post-page": query("TweetDetail", { requires: ["threaded_conversation_with_injections_v2.instructions:array"], summary: "a post with the thread it belongs to and its comments" }),
  "post-one": query("TweetResultByRestId", { requires: ["tweet_result_by_rest_id:object"], summary: "one post alone" }),
  "post-quotes": query("SearchByRawQuery", { requires: ["search_by_raw_query.search_timeline.timeline.instructions:array"], summary: "the posts that quote a post" }),
  "post-reposters": query("tweetRetweetersQuery", { requires: ["retweeters_timeline.timeline.instructions:array"], summary: "the people who reposted a post" }),
  "post-history": query("tweetEditHistoryQuery", { requires: ["tweet_result_by_rest_id:object"], summary: "the versions of an edited post" }),
};

export const api = defineApi(site, operations);

export const readPage = (id: string, cursor: string | null = null): Promise<unknown> =>
  api.call("post-page", { body: variables("TweetDetail", { focalTweetId: id, cursor, rankingMode: null, referrer: null, ruxContext: null, withFocalTweet: cursor === null, withRuxInjections: null }) });

export const onePost = (id: string): Promise<Found> => findPost((input) => api.call("post-one", input), id);

/** X sometimes only names the post that a quoted post quotes. Read it, so that the view holds everything the post quotes. */
export async function fillQuotes(post: Dict, depth = 3): Promise<Dict> {
  const quote = quoteOf(post);
  if (!quote || depth === 0) return post;
  const known = quote.post ?? (quote.id && !quote.why ? (await onePost(quote.id)).post : undefined);
  if (!known) return quote.why || !quote.id ? post : { ...post, nested_quoted_tweet_results: undefined, quoted_tweet_results: { rest_id: quote.id, result: { __typename: "TweetUnavailable" } } };
  return { ...post, nested_quoted_tweet_results: undefined, quoted_tweet_results: { rest_id: quote.id, result: await fillQuotes(known, depth - 1) } };
}

export const authorId = (post: Dict): string => str(dict(dict(dict(post.core).user_results).result).rest_id);
