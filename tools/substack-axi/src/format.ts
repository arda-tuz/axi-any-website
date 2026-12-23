import { dict, dicts, htmlText, isDict, num, oneLine, str, truncate, type Dict } from "axi-site-kit";
import { bodyText } from "./rich.ts";
import { site } from "./site.ts";

/** How a person, a post, a note and a publication of Substack look as a row and as words. One place, so that every group says the same. */

export const HOME = site.origin;
export const BIN = site.bin;
export type Row = Record<string, unknown>;

/** Substack's times as `2026-12-23 05:37`, always UTC. */
export function when(value: unknown): string {
  const time = typeof value === "string" ? Date.parse(value) : typeof value === "number" ? value : Number.NaN;
  return Number.isNaN(time) ? "-" : new Date(time).toISOString().slice(0, 16).replace("T", " ");
}
/** The line about the language of a text, and what became of a wish to have it translated. */
export const languageOf = (thing: Dict, asked: boolean, into: string | undefined): { language?: string } => {
  const own = str(thing.language);
  if (into) return { language: `${own || "?"}, translated by Substack into ${into}` };
  if (asked) return { language: `${own || "?"}, not translated: Substack gives no translation of it, as for a text that is in your language already` };
  return own ? { language: own } : {};
};
/** Text on one line of a table; `full` keeps all of it. */
export const short = (text: unknown, full = false, max = 220): string => (full ? oneLine(str(text), Number.MAX_SAFE_INTEGER) : oneLine(str(text), max)) || "-";
const known = (value: unknown): number | "-" => (typeof value === "number" ? value : "-");

export const handleOf = (person: Dict): string => (str(person.handle) ? `@${str(person.handle)}` : "");
/** Substack's own form of a name in an address: `Robot Taylor :: @KUOW` is `robot-taylor-kuow`. */
export const slugOf = (name: string): string => name.normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
/** Some lists carry no handle, only a number and a name; together they open the profile as well. */
export const personKey = (person: Dict): string => handleOf(person) || (person.id ? `${str(person.id)}-${slugOf(str(person.name)) || "x"}` : "");
/** `@ada (Ada Reed)`; some lists of Substack leave the handle out, then it is `123456789-adareed (Ada Reed)`. */
export const who = (person: Dict): string => [personKey(person), str(person.name) && (personKey(person) ? `(${str(person.name)})` : str(person.name))].filter(Boolean).join(" ") || "(deleted)";
export const authorOf = (comment: Dict): Dict => (isDict(comment.user) ? comment.user : { id: comment.user_id, name: comment.name, handle: comment.handle });

/** What names a publication here: its name below substack.com, which every publication has, also one with a domain of its own. */
export const pubKey = (publication: Dict): string => str(publication.subdomain) || str(publication.id) || "-";
export const pubUrl = (publication: Dict): string => (str(publication.custom_domain) ? `https://${str(publication.custom_domain)}` : `https://${str(publication.subdomain)}.substack.com`);
/** The host of a publication: its name below substack.com, or its own domain. */
export const hostOf = (space: string): string => (space.includes(".") ? space : `${space}.substack.com`);
export const bylines = (post: Dict): string => dicts(post.publishedBylines).map((person) => handleOf(person) || str(person.name)).join(", ") || "-";
const reactions = (thing: Dict): number | "-" => (typeof thing.reaction_count === "number" ? thing.reaction_count : isDict(thing.reactions) ? Object.values(thing.reactions).reduce<number>((sum, n) => sum + num(n), 0) : "-");

const ACCESS: Record<string, string> = { everyone: "everyone", only_paid: "paid", founding: "founding members", only_free: "free subscribers" };
/** Who can read a post. */
export const access = (post: Dict): string => ACCESS[str(post.audience)] ?? (str(post.audience) || "-");

/** What the account did with it. */
export const mine = (thing: Dict): string => [thing.reaction ? "liked" : "", thing.restacked ? "restacked" : "", thing.is_saved || thing.saved_at || thing.savedAt ? "saved" : ""].filter(Boolean).join(", ") || "-";

export function postRow(post: Dict, publication: Dict = {}, full = false): Row {
  const title = str(post.title) || str(post.social_title);
  return {
    id: `p-${str(post.id)}`,
    by: bylines(post),
    in: pubKey(publication),
    at: when(post.post_date),
    title: short(title, full),
    subtitle: short(post.subtitle ?? post.description, full, 140),
    kind: str(post.type, "-"),
    for: access(post),
    words: known(post.wordcount),
    likes: reactions(post),
    comments: known(post.comment_count),
    restacks: known(post.restacks),
    you: mine(post),
  };
}

/** One thing that hangs on a note: `image 40x40 <address>`, `post p-1 "Title" in importai`, `poll: evet 3, hayir 1 (4 votes, until ...)`. */
export function attachment(a: Dict): string {
  const link = dict(a.linkMetadata ?? a.link);
  switch (a.type) {
    case "image":
      return `image ${num(a.imageWidth)}x${num(a.imageHeight)} ${str(a.imageUrl)}`;
    case "post": {
      const post = dict(a.post);
      const chosen = str(dict(a.postSelection).text);
      return `post p-${str(post.id)} "${short(post.title)}" in ${pubKey(dict(a.publication))}${chosen ? `, the passage: "${chosen}"` : ""}`;
    }
    case "comment": {
      const comment = dict(a.comment);
      return `note c-${str(comment.id)} by ${who(authorOf(comment))}: ${short(bodyText(comment))}`;
    }
    case "link":
      return `link ${str(link.url) || str(a.url)}${str(link.title) ? ` "${str(link.title)}"` : ""}`;
    case "video": {
      const upload = dict(a.mediaUpload);
      return `video ${Math.round(num(upload.duration))} s${str(upload.name) ? ` ${str(upload.name)}` : ""}`;
    }
    case "poll": {
      const options = dicts(a.options);
      const votes = num(a.totalVotes);
      return `poll ${str(a.id)}: ${options.map((option) => `${str(option.label)} ${num(option.votes)}${option.id === a.myVoteOptionId && a.myVoteOptionId ? " (your vote)" : ""}`).join(", ")}; ${votes} ${votes === 1 ? "vote" : "votes"}${a.endsAt ? `, until ${when(a.endsAt)}` : ""}`;
    }
    case "publication":
      return `publication ${pubKey(dict(a.publication))} "${str(dict(a.publication).name)}"`;
    case "publication_recommendation": {
      const one = dict(a.publicationRecommendation);
      const what = dict(one.recommendedPublication);
      const words = str(one.description);
      return `recommendation: ${str(dict(one.recommendingPublication).name) || pubKey(dict(one.recommendingPublication))} recommends the publication ${pubKey(what)} "${str(what.name)}"${str(what.author_name) ? ` by ${str(what.author_name)}` : ""}${words ? `: "${short(words)}"` : ""}`;
    }
    default:
      return [str(a.type, "attachment"), str(a.url), str(a.id)].filter(Boolean).join(" ");
  }
}

export function noteRow(comment: Dict, full = false): Row {
  return {
    id: `c-${str(comment.id)}`,
    by: who(authorOf(comment)),
    at: when(comment.date),
    text: comment.deleted || comment.status === "deleted" ? "(deleted)" : short(bodyText(comment), full),
    has: dicts(comment.attachments).map((a) => (full || ["post", "comment", "publication", "publication_recommendation", "poll"].includes(str(a.type)) ? attachment(a) : str(a.type))).join(full ? "; " : ", ") || "-",
    likes: reactions(comment),
    replies: known(comment.children_count),
    restacks: known(comment.restacks),
    you: mine(comment),
  };
}

const WHY: Record<string, string> = { comment_restack: "restacked by", post_restack: "restacked by", restack: "restacked by", comment_like: "liked by", post_like: "liked by", like: "liked by", comment_reply: "replied to by", subscribed_to: "read by" };
/** The same where no person is the reason. */
const PLACED: Record<string, string> = { latest_post: "their latest post, on top of the profile whatever its date", from_archives: "from the archives" };
/** Why a row stands in a feed, in the words above it on the page. */
function because(item: Dict): string {
  const context = dict(item.context);
  const placed = PLACED[str(context.type)];
  if (placed) return placed;
  const people = dicts(context.users).map((user) => handleOf(user) || str(user.name)).filter(Boolean);
  const words = WHY[str(context.type)];
  return words && people.length ? `${words} ${people.slice(0, 3).join(", ")}${people.length > 3 ? ` and ${people.length - 3} more` : ""}` : "-";
}

/** One row of a feed, in which posts (`p-...`) and notes (`c-...`) stand mixed: the columns both have. Undefined: a box of suggestions, no item. */
export function feedRow(item: Dict, full = false): Row | undefined {
  const post = dict(item.post);
  if (isDict(item.comment)) {
    const { id, by, at, text, has, likes, replies, restacks, you } = noteRow(item.comment, full);
    // A comment under a post says which one.
    const under = post.id ? `comment on p-${str(post.id)} "${short(post.title, false, 80)}"` : dicts(item.parentComments).length ? `reply to c-${str(dicts(item.parentComments).at(-1)?.id)}` : "";
    return { id, by, at, text, has, likes, replies, restacks, you, why: [because(item), under].filter((words) => words && words !== "-").join("; ") || "-" };
  }
  if (item.type === "chat" || isDict(item.community_post)) {
    const thread = dict(item.community_post);
    return { id: `cp-${str(thread.id)}`, by: who(dict(thread.user)), at: when(thread.created_at), text: short(thread.body, full), has: "chat", likes: known(thread.reaction_count), replies: known(thread.comment_count), restacks: "-", you: "-", why: "a chat of a publication you follow" };
  }
  if (!post.id) return undefined;
  const row = postRow(post, dict(item.publication), full);
  const title = [row.title, row.subtitle].filter((words) => words !== "-").join(": ");
  return { id: row.id, by: row.by === "-" ? str(dict(item.publication).name) : `${row.by} in ${row.in}`, at: row.at, text: title, has: `post, ${row.words} words, for ${row.for}`, likes: row.likes, replies: row.comments, restacks: row.restacks, you: row.you, why: because(item) };
}
/** What opens the rows of a mixed list. */
export const OPEN_ITEM = `\`${BIN} post view <id>\` for p-..., \`${BIN} note view <id>\` for c-..., \`${BIN} chat view <id>\` for cp-...`;

export function personRow(person: Dict): Row {
  const publication = dict(person.primaryPublication ?? person.primary_publication);
  return {
    id: handleOf(person) || str(person.id),
    name: str(person.name, "-"),
    writes: publication.id ? `${pubKey(publication)} "${str(publication.name)}"` : "-",
    bio: short(person.bio, false, 140),
    subscribers: str(person.subscriberCount) || "-",
    you: [person.isFollowing || person.is_following ? "follow" : "", person.isSubscribed || person.is_subscribed ? "subscribe" : ""].filter(Boolean).join(", ") || "-",
  };
}

export function pubRow(publication: Dict, full = false): Row {
  const author = dict(publication.author ?? publication.primaryUser);
  return {
    id: pubKey(publication),
    name: str(publication.name, "-"),
    by: str(author.name) ? who(author) : str(publication.author_name) || str(publication.copyright) || "-",
    about: short(publication.hero_text, full, 160),
    subscribers: str(publication.freeSubscriberCount) || str(publication.rankingDetailFreeIncluded) || str(publication.rankingDetail) || str(publication.subscriberCountString) || "-",
    address: pubUrl(publication),
  };
}

/** The links behind Substack's own Share buttons carry a token of the reader; the address before it is the whole link. */
const SHARE = /(https?:\/\/[^\s"'<>?]+)\?(?=[^\s"'<>]*\baction=share\b)(?=[^\s"'<>]*\btoken=)[^\s"'<>]*/g;
/** The text of a post, as Markdown-like text; `raw` leaves the Share links as the site sends them. */
export const postText = (post: Dict, raw = false): string => htmlText(raw ? str(post.body_html) : str(post.body_html).replace(SHARE, "$1"), { origin: HOME }) || str(post.truncated_body_text) || str(post.description);

export const cutTo = (text: string, full: boolean, max: number): { text: string; cut: boolean; size: number } => {
  if (full) return { text, cut: false, size: text.length };
  const made = truncate(text, max);
  return { text: made.text, cut: made.text !== text, size: text.length };
};
