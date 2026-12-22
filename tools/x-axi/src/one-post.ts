import { dict, dicts, fail, str, type Dict } from "axi-site-kit";
import { variables } from "./graphql.ts";
import { withheld } from "./post.ts";
import { unwrapPost } from "./timeline.ts";

/** One post by its id (X's TweetResultByRestId). Each group declares the operation for itself and hands its call in. */
export interface Found {
  /** Absent when X does not show the post. */
  post?: Dict | undefined;
  /** X's reason when it gives one, else an empty string. */
  why: string;
  /** What X does not let this account do with it: `Reply`, `QuoteTweet`. */
  limited: string[];
}
type Ask = (input: { body: Dict }) => Promise<unknown>;

export async function findPost(ask: Ask, id: string): Promise<Found> {
  const result = dict(dict(dict(await ask({ body: variables("TweetResultByRestId", { restId: id, withFocalTweet: true }) })).tweet_result_by_rest_id).result);
  const post = unwrapPost(result);
  return { post, why: post ? "" : withheld(result), limited: dicts(dict(result.limited_action_results).limited_actions).map((action) => str(action.limited_action_type)) };
}

/** X answers alike for a post that was deleted, is protected or never existed, unless it gives a reason. */
export const noPost = (id: string, why = ""): never =>
  fail("NOT_FOUND", /: (?!deleted,)/.test(why) ? `post ${id}: ${why}` : `X shows no post ${id}: it was deleted, is protected, or never existed`, ["The id is the number in the post's link: https://x.com/<name>/status/<id>"]);

export async function readPost(ask: Ask, id: string): Promise<Found & { post: Dict }> {
  const found = await findPost(ask, id);
  return { ...found, post: found.post ?? noPost(id, found.why) };
}
