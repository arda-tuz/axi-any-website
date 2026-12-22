import { isAxiError, str, type Dict, type Output } from "axi-site-kit";
import { authorOf, called, repostedIn, writtenAt } from "../../format.ts";
import { brief, contextOf } from "../../post.ts";
import { postsIn, timeline } from "../../timeline.ts";
import { readFollowing } from "./commands.ts";

/** The part of `x-axi` without arguments: the newest posts of Following. For you would be another choice of X on every look. */
const POSTS = 5;
function row(given: Dict): Output {
  const post = repostedIn(given) ?? given;
  return { id: str(post.rest_id), by: called(authorOf(post)), at: writtenAt(post), text: brief(post, 140), context: contextOf(given) };
}
export default async function home(): Promise<Output> {
  try {
    const rows = postsIn(timeline(await readFollowing(null, false))).flatMap(({ post }) => (post ? [row(post)] : [])).slice(0, POSTS);
    return { newest_in_following: rows.length ? rows : "0 posts in the tab Following", help: ["Run `x-axi feed` for the tab For you, `x-axi feed --tab Following` for more of these"] };
  } catch (error) {
    if (!isAxiError(error) || error.code === "AUTH_REQUIRED") throw error;
    return { newest_in_following: `not read: ${error.message}` };
  }
}
