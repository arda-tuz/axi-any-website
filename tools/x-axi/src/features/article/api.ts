import { defineApi, dict, str, type Dict } from "axi-site-kit";
import { query, variables } from "../../graphql.ts";
import { findPost, type Found } from "../../one-post.ts";
import { site } from "../../site.ts";

/** Articles. None of these requests changes what the owner sees. */
export const operations = {
  "article-body": query("ArticleByTweetId", { requires: ["tweet_result_by_rest_id:object"], summary: "the article of a post" }),
  "article-post": query("TweetResultByRestId", { requires: ["tweet_result_by_rest_id:object"], summary: "a post inside an article" }),
};

export const api = defineApi(site, operations);

/** The article of a post, and its author. `found` is false when X does not show the post at all. */
export async function readArticle(id: string): Promise<{ found: boolean; author: Dict; title: string; article?: Dict | undefined }> {
  const result = dict(dict(dict(await api.call("article-body", { body: variables("ArticleByTweetId", { restId: id }) })).tweet_result_by_rest_id).result);
  const post = result.__typename === "TweetWithVisibilityResults" ? dict(result.tweet) : result;
  const article = dict(dict(dict(post.article).article_results).result);
  // The title is there without a text when X does not give the article to this account.
  return { title: str(article.title), found: str(post.id) !== "" || str(post.rest_id) !== "", author: dict(dict(dict(post.core).user_results).result), article: Object.keys(dict(article.content_state)).length ? article : undefined };
}

/** A post that stands inside the article. */
export const embedded = (id: string): Promise<Found> => findPost((input) => api.call("article-post", input), id);
