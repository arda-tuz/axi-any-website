import { dict, dicts, isDict, num, oneLine, plural, str, type Dict } from "axi-site-kit";
import { site } from "./site.ts";

/** How a person, a post and what hangs on it look as a row and as words. One place, so that every group says the same. */

export const HOME = site.origin;
export const BIN = site.bin;
export type Row = Record<string, unknown>;

/** Threads' times (seconds, or milliseconds as text) as `2026-12-23 05:37`, always UTC. */
export function when(value: unknown): string {
  const time = Number(value);
  if (!time) return "-";
  return new Date(time > 1e11 ? time : time * 1000).toISOString().slice(0, 16).replace("T", " ");
}
/** Text on one line of a table; `full` keeps all of it. */
export const short = (text: unknown, full = false, max = 240): string => oneLine(str(text), full ? Number.MAX_SAFE_INTEGER : max) || "-";
const known = (value: unknown): number | "-" => (typeof value === "number" ? value : "-");

export const nodes = (connection: unknown): Dict[] => dicts(dict(connection).edges).map((edge) => dict(edge.node));
/** Threads' own cursor of the page below, if there is one. */
export const nextOf = (connection: unknown): string | undefined => {
  const info = dict(dict(connection).page_info);
  return info.has_next_page === true ? str(info.end_cursor) || undefined : undefined;
};

/* People */

export const at = (person: Dict): string => (str(person.username) ? `@${str(person.username)}` : "-");
export const who = (person: Dict): string => [at(person), str(person.full_name) && str(person.full_name) !== str(person.username) ? `(${str(person.full_name)})` : ""].filter(Boolean).join(" ");
/** What stands between the account and a person, in words. */
export function between(person: Dict): string {
  const state = dict(person.friendship_status);
  return [state.following ? "you follow" : state.outgoing_request ? "you asked to follow" : "", state.followed_by ? "follows you" : "", state.incoming_request ? "asked to follow you" : "", state.muting ? "muted" : "", state.blocking ? "blocked" : "", state.is_restricted ? "restricted" : ""].filter(Boolean).join(", ") || "-";
}
export const personRow = (person: Dict, full = false): Row => ({
  id: at(person),
  name: str(person.full_name, "-") || "-",
  bio: short(person.biography ?? "", full, 160),
  followers: known(person.follower_count),
  verified: person.is_verified ? "yes" : "no",
  private: person.text_post_app_is_private ? "yes" : "no",
  you: between(person),
});
export const PERSON_COLUMNS = ["name", "followers", "verified", "private", "you"];
export const OPEN_PERSON = `${BIN} people view <id>`;

/* Posts. A post is known by the short code of its address; the number the requests want is the same thing in another writing. */

const DIGITS = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";
export function codeOf(pk: string): string {
  let rest = BigInt(pk);
  let code = "";
  for (; rest > 0n; rest /= 64n) code = DIGITS[Number(rest % 64n)] + code;
  return code;
}
export const pkOf = (code: string): string => [...code].reduce((sum, digit) => sum * 64n + BigInt(DIGITS.indexOf(digit)), 0n).toString();

export const pk = (post: Dict): string => str(post.pk) || str(post.id).split("_")[0] || "";
/** The eleven signs that are the number. A private account's post has a longer code, which only its address needs. */
export const idOf = (post: Dict): string => str(post.code).slice(0, 11) || (pk(post) ? codeOf(pk(post)) : "-");
export const info = (post: Dict): Dict => dict(post.text_post_app_info);
export const postPage = (post: Dict): string => `${HOME}/${at(dict(post.user))}/post/${str(post.code) || idOf(post)}`;
export const OPEN_POST = `${BIN} post view <id>`;

/** Every word of a post, as written (Threads sends it bare: an `&amp;` in it was typed by its author); a long text that the page keeps behind "read more" follows it. */
export function textOf(post: Dict): string {
  const own = str(dict(post.caption).text) || dicts(dict(info(post).text_fragments).fragments).map((piece) => str(piece.plaintext)).join("");
  const more = longText(post);
  return [own, more ? `[attached text] ${more}` : ""].filter(Boolean).join("\n\n");
}
const longText = (post: Dict): string => {
  const attached = dict(info(post).snippet_attachment_info);
  return str(attached.text) || str(dict(attached.text_with_entities).text) || dicts(dict(attached.text_fragments).fragments).map((piece) => str(piece.plaintext)).join("");
};

export interface Medium {
  n: number;
  kind: "photo" | "video";
  url: string;
  /** The still picture of a video. */
  still: string;
  width: number;
  height: number;
  alt: string;
  seconds: number;
}
const largest = (candidates: Dict[]): Dict => candidates.reduce((best, one) => (num(one.width) > num(best.width) ? one : best), candidates[0] ?? {});
/** The pictures and videos of a post, in their order. */
export function mediaOf(post: Dict): Medium[] {
  const parts = dicts(post.carousel_media);
  return (parts.length ? parts : [post]).flatMap((part) => {
    const picture = largest(dicts(dict(part.image_versions2).candidates));
    const video = dicts(part.video_versions)[0];
    // A post of words alone has a picture made from its text, which the page never shows.
    if (!video && (!picture.url || (!parts.length && post.media_type === 19))) return [];
    const length = /mediaPresentationDuration="PT(?:(\d+)H)?(?:(\d+)M)?([\d.]+)S"/.exec(str(part.video_dash_manifest));
    const seconds = Math.round(num(part.video_duration) || (length ? Number(length[1] ?? 0) * 3600 + Number(length[2] ?? 0) * 60 + Number(length[3]) : 0));
    return [{ n: 0, kind: video ? "video" : "photo", url: str(video?.url) || str(picture.url), still: str(picture.url), width: num(part.original_width) || num(picture.width), height: num(part.original_height) || num(picture.height), alt: str(part.accessibility_caption), seconds } as Medium];
  }).map((one, i) => ({ ...one, n: i + 1 }));
}
export const quoted = (post: Dict): Dict | undefined => {
  const one = dict(info(post).share_info).quoted_post ?? dict(info(post).share_info).quoted_attachment_post;
  return isDict(one) && pk(one) ? one : undefined;
};
/** A repost stands for the post it shares. */
export const reposted = (post: Dict): Dict | undefined => {
  const one = dict(info(post).share_info).reposted_post;
  return isDict(one) && pk(one) ? one : undefined;
};
export const pollOf = (post: Dict): Dict | undefined => {
  const poll = dict(post.caption_add_on).poll;
  return isDict(poll) ? poll : undefined;
};
export function pollWords(poll: Dict): string {
  const mine = poll.viewer_vote;
  const answers = dicts(poll.tallies).map((one, i) => `${i + 1} ${str(one.text)}${poll.viewer_can_vote && !poll.finished ? "" : `: ${num(one.count)}`}${mine === i ? " (your vote)" : ""}`);
  return `poll ${answers.join(", ")}; ${poll.finished ? "ended" : poll.expires_at ? `until ${when(poll.expires_at)}` : "open"}${poll.viewer_can_vote && !poll.finished ? "; the counts show after a vote" : ""}`;
}
const linkOf = (post: Dict): Dict | undefined => {
  const link = info(post).link_preview_attachment;
  return isDict(link) ? link : undefined;
};
/** What hangs on a post, in few words for a table and in many for the post itself. */
export function attached(post: Dict, full = false): string[] {
  const media = mediaOf(post);
  const link = linkOf(post);
  const quote = quoted(post);
  const poll = pollOf(post);
  const count = (kind: Medium["kind"], word: string): string => {
    const n = media.filter((one) => one.kind === kind).length;
    return n > 1 ? `${n} ${word}s` : n ? word : "";
  };
  return [
    ...(full ? media.map((one) => `${one.kind} ${one.n}: ${one.width}x${one.height}${one.kind === "video" && one.seconds ? `, ${one.seconds} s` : ""}${one.alt ? `, "${one.alt}"` : ""}`) : [count("photo", "picture"), count("video", "video")]),
    post.giphy_media_info ? "a GIF" : "",
    poll ? (full ? pollWords(poll) : "poll") : "",
    link ? (full ? `link ${str(link.raw_url) || str(link.url)}${str(link.title) ? ` "${str(link.title)}"` : ""}` : `link ${str(link.display_url)}`) : "",
    dict(info(post).snippet_attachment_info).id || longText(post) ? "long text" : "",
    quote ? `quotes ${idOf(quote)} by ${at(dict(quote.user))}${full ? `: ${short(textOf(quote), true)}` : ""}` : "",
  ].filter(Boolean);
}

export const mine = (post: Dict): string => [post.has_liked ? "liked" : "", dict(info(post).share_info).is_reposted_by_viewer ? "reposted" : "", post.has_viewer_saved ? "saved" : "", info(post).has_viewer_replied ? "replied" : ""].filter(Boolean).join(", ") || "-";
export const communityOf = (post: Dict): string => str(dict(info(post).tag_header).display_name);
/** Numbers that the author hides come as nothing or as 0; the post says so itself. */
const likes = (post: Dict): number | string => (post.like_and_view_counts_disabled ? "hidden" : known(post.like_count));

export function postRow(given: Dict, full = false): Row {
  const post = reposted(given) ?? given;
  const about = info(post);
  const pinned = dict(info(given).pinned_post_info);
  const parts = num(dict(about.self_thread_info).self_thread_length);
  return {
    id: idOf(post),
    by: at(dict(post.user)),
    at: when(post.taken_at),
    text: about.is_post_unavailable ? "(not available)" : short(textOf(post), full),
    has: attached(post, full).join(full ? "; " : ", ") || "-",
    replies: known(about.direct_reply_count),
    reposts: known(about.repost_count),
    quotes: known(about.quote_count),
    likes: likes(post),
    you: mine(post),
    note: [reposted(given) ? `reposted by ${at(dict(given.user))} ${when(given.taken_at)}` : "", pinned.is_pinned_to_profile ? "pinned" : "", communityOf(post) ? `in ${communityOf(post)}` : "", parts > 1 ? `part ${num(dict(about.self_thread_info).post_position_in_self_thread) || 1} of ${parts}` : "", about.is_reply && str(dict(about.reply_to_author).username) ? `answers ${at(dict(about.reply_to_author))}` : "", about.is_ghost_post ? "ghost post" : "", post.caption_is_edited ? "edited" : ""].filter(Boolean).join(", ") || "-",
  };
}
export const POST_COLUMNS = ["by", "at", "text", "has", "replies", "reposts", "quotes", "likes", "you", "note"];

/** The posts of one entry of a list: Threads gives a short conversation, in the order it is read. */
export function threadPosts(node: Dict): Dict[] {
  const thread = isDict(node.text_post_app_thread) ? node.text_post_app_thread : isDict(node.thread) ? node.thread : node;
  const items = dicts(thread.thread_items).map((item) => dict(item.post));
  return (items.length ? items : nodes(thread.posts)).filter((post) => pk(post) !== "");
}
/** The rows of a connection of threads. */
export const threadRows = (connection: unknown, full = false): Row[] => nodes(connection).flatMap((node) => threadPosts(node).map((post) => postRow(post, full)));
/** One post in words, for the target of a change. */
export const postName = (post: Dict): string => `post ${idOf(post)} by ${at(dict(post.user))}: ${textOf(post) ? `"${short(textOf(post), false, 90)}"` : attached(post).join(", ") || "without words"}`;

/** Text cut at a length unless all of it is asked for. */
export const cutTo = (text: string, full: boolean, max: number): { text: string; cut: boolean; size: number } => (full || text.length <= max ? { text, cut: false, size: text.length } : { text: text.slice(0, max), cut: true, size: text.length });
export const some = plural;

/* Communities */

/** `Claude` or `AI Threads (aithreads)`: what the page calls a community, and the word that names it in commands. */
export const communityName = (one: Dict): string => {
  const [title, own] = [str(one.tag_cluster_name), str(one.display_name) || str(one.name)];
  return title && title.toLowerCase() !== own.toLowerCase() ? `${title} (${own})` : title || own;
};
