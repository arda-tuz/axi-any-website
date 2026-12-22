import { dict, dicts, num, str, type Dict, type Output } from "axi-site-kit";
import { unwrapPost } from "./timeline.ts";

/** The one way every command prints a time, a link, a person and a line of text. Posts are printed by `post.ts`. */

const ENTITIES: Record<string, string> = { "&amp;": "&", "&lt;": "<", "&gt;": ">", "&quot;": '"', "&#39;": "'" };
export const decode = (text: string): string => text.replace(/&(?:amp|lt|gt|quot|#39);/g, (entity) => ENTITIES[entity] as string);

/** `2026-12-22 05:20`, in UTC like the `as_of` line of every answer; "-" when X gives no time. */
export function when(ms: unknown): string {
  const value = Number(typeof ms === "string" && ms !== "" ? ms : num(ms));
  return value ? new Date(value).toISOString().slice(0, 16).replace("T", " ") : "-";
}

/**
 * When a post was written. The later pages of a grid of pictures leave the time out; then it is read from the id, which
 * counts the milliseconds since X's own zero hour above its lowest 22 bits (compared with 634 posts: never a second off).
 */
export function writtenAt(post: Dict): string {
  const id = str(post.rest_id);
  return when(dict(post.details).created_at_ms ?? (/^\d{15,}$/.test(id) ? Number((BigInt(id) >> 22n) + 1288834974657n) : undefined));
}

/** Text for one cell of a table: on one line, each line break as " / ". Cut at `max` characters, then with the length of the whole; `longer`: X itself gave only a part. */
export function flat(text: string, max = Number.POSITIVE_INFINITY, longer = false): string {
  const line = text.replace(/\s*\n\s*/g, " / ").trim();
  // In characters, not in UTF-16 units: a cut never leaves half an emoji.
  const characters = [...line];
  if (characters.length <= max && !longer) return line;
  return `${characters.slice(0, max).join("").trimEnd()}... (${longer ? "more than " : ""}${characters.length} characters in all)`;
}

/** One word for a shell, whatever is in it. A text that begins with a dash gets a space in front, or it would be read as a flag. */
export const shell = (text: string): string => `'${text.replace(/^-/, " -").replaceAll("'", "'\\''")}'`;

/** A number X counts, or "-" where it gives none: a missing number is not 0. */
export const tally = (value: unknown): number | string => {
  const found = typeof value === "string" && value !== "" ? Number(value) : value;
  return typeof found === "number" && Number.isFinite(found) ? found : "-";
};

export const postUrl = (id: string, name = "i"): string => `https://x.com/${name}/status/${id}`;

// People

export const userOf = (holder: unknown): Dict => dict(dict(holder).result);
export const handle = (user: Dict): string => (str(dict(user.core).screen_name) ? `@${str(dict(user.core).screen_name)}` : "(unavailable account)");
/** `@handle (Display name)`. */
export const called = (user: Dict): string => `${handle(user)}${str(dict(user.core).name) ? ` (${str(dict(user.core).name)})` : ""}`;

/** A text of X with its short links written out. */
export const spelled = (text: string, links: Dict[]): string => links.reduce((said, link) => (str(link.url) && str(link.expanded_url) ? said.split(str(link.url)).join(str(link.expanded_url)) : said), text);
/** The words a person wrote about themselves. */
export function bioOf(user: Dict): string {
  const bio = dict(user.profile_bio);
  return spelled(decode(str(bio.description)), dicts(dict(dict(bio.entities).description).urls));
}

/** One row of a list of people. Some lists of X do not say how many followers they have: then there is no such column. */
export function userRow(user: Dict): Output {
  const relation = dict(user.relationship_perspectives);
  const mark = dict(user.verification);
  const followers = tally(dict(user.relationship_counts).followers);
  return {
    user: handle(user),
    name: str(dict(user.core).name),
    bio: flat(bioOf(user), 160) || "-",
    ...(followers === "-" ? {} : { followers }),
    verified: str(mark.verified_type).toLowerCase() || (mark.is_blue_verified === true ? "blue" : "no"),
    you: [relation.following === true || user.is_following === true ? "following" : "", relation.followed_by === true ? "follows you" : "", relation.muting === true ? "muted" : "", relation.blocking === true ? "blocked" : ""].filter(Boolean).join(", ") || "-",
  };
}

// The parts of a post that name another thing

export const authorOf = (post: Dict): Dict => userOf(dict(post.core).user_results);
export const repostedIn = (post: Dict): Dict | undefined => unwrapPost(dict(dict(post.legacy).retweeted_status_results).result);
export const articleIn = (post: Dict): Dict | undefined => {
  const article = dict(dict(dict(post.article).article_results).result);
  return str(article.title) ? article : undefined;
};
/** Which post this one answers, and whose: `name` is empty when that account is gone. */
export function answersTo(post: Dict): { id: string; name: string } | undefined {
  const [id, name] = [str(dict(post.reply_to_results).rest_id), str(dict(dict(dict(post.reply_to_user_results).result).core).screen_name)];
  return id || name ? { id, name } : undefined;
}
