import { defineApi } from "axi-site-kit";
import { mutation, query } from "../../graphql.ts";
import { site } from "../../site.ts";

/** Like, repost and their undo. There is no operation for a repost: X takes it from its own page only (needs-browser.md). */
export const operations = {
  "react-post": query("TweetResultByRestId", { summary: "one post: is it liked, is it reposted" }),
  "react-likes": query("likesQuery", { requires: ["user_result_by_rest_id.result.favorites_by_time_timeline_v2:object"], summary: "the posts this account likes" }),
  "react-like": mutation("FavoriteTweet", { requires: ["favorite_tweet:string"], summary: "like a post" }),
  "react-unlike": mutation("likeButtonControlUnfavoriteMutation", { requires: ["unfavorite_tweet:string"], summary: "take a like back" }),
  "react-unrepost": mutation("retweetButtonUnretweetMutation", { requires: ["unretweet.source_tweet_results.rest_id:string"], summary: "undo a repost" }),
};

export const api = defineApi(site, operations);
