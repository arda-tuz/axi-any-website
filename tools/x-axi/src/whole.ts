import { dict, dicts, isAxiError, mapLimit, str, type Dict } from "axi-site-kit";
import { api } from "./api.ts";
import { variables } from "./graphql.ts";
import { findPost } from "./one-post.ts";
import { maybeCut } from "./post.ts";

/**
 * X sends a post that stands deep inside another one (what a quoted post quotes) in a small form: its text cut at about 280
 * characters, without a word that it is. `post.ts` marks such a text; this reads what is missing, for the views that promise every word.
 */

/** Many posts per request, and only so many reads of single posts for the targets of their links. */
const AT_ONCE = 100;
const ONE_BY_ONE = 10;

/** Every post inside these values whose text may be cut. */
function cutIn(value: unknown, found = new Set<string>()): Set<string> {
  if (Array.isArray(value)) for (const inner of value) cutIn(inner, found);
  else if (typeof value === "object" && value !== null) {
    if (maybeCut(value as Dict)) found.add(str((value as Dict).rest_id));
    for (const inner of Object.values(value)) cutIn(inner, found);
  }
  return found;
}
/** The same values with the long text in every post that has one; a post that was looked up and has none is whole as it is. */
function filled(value: unknown, known: Map<string, unknown>): unknown {
  if (Array.isArray(value)) return value.map((inner) => filled(inner, known));
  if (typeof value !== "object" || value === null) return value;
  const post = Object.fromEntries(Object.entries(value).map(([key, inner]) => [key, filled(inner, known)]));
  return maybeCut(post) && known.has(str(post.rest_id)) ? { ...post, note_tweet: known.get(str(post.rest_id)) } : post;
}

const textOf = (note: unknown): string => str(dict(dict(dict(note).note_tweet_results).result).text);

/** The rows with every text whole. One request for all of them; when X refuses it, the texts keep their mark. */
export async function whole<T>(rows: T[]): Promise<T[]> {
  const ids = [...cutIn(rows)];
  if (!ids.length) return rows;
  const known = new Map<string, unknown>();
  try {
    for (let at = 0; at < ids.length; at += AT_ONCE) {
      const answer = dict(await api.call("posts-whole", { body: variables("playPostsQuery", { includesEngagement: true, restIds: ids.slice(at, at + AT_ONCE) }) }));
      for (const { rest_id, result } of dicts(answer.tweet_results_by_rest_ids)) {
        const outer = dict(result);
        const post = outer.__typename === "TweetWithVisibilityResults" ? dict(outer.tweet) : outer;
        if (str(post.rest_id)) known.set(str(rest_id), post.note_tweet ?? {});
      }
    }
    // This answer has the words but not where their short links lead; the post itself has both.
    const linked = [...known].filter(([, note]) => textOf(note).includes("https://t.co/")).slice(0, ONE_BY_ONE);
    await mapLimit(linked, 4, async ([id]) => {
      const { post } = await findPost((input) => api.call("posts-one", input), id);
      if (post && textOf(post.note_tweet)) known.set(id, post.note_tweet);
    });
  } catch (error) {
    if (!isAxiError(error) || error.code === "AUTH_REQUIRED") throw error;
  }
  return filled(rows, known) as T[];
}
