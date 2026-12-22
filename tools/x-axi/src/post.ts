import { dict, dicts, isDict, num, str, type Dict, type Output } from "axi-site-kit";
import { answersTo, articleIn, authorOf, called, decode, flat, handle, postUrl, repostedIn, spelled, tally, when, writtenAt } from "./format.ts";
import { unwrapPost } from "./timeline.ts";
import { whoCanReply } from "./repliers.ts";

/**
 * The one way every command prints a post. `wholePost`: one post on its own, nothing left out. `wholeRow`: the same as
 * one row of a table. `shortRow`: a row that is cut, for long lists; `post-list.ts` chooses between the two.
 */

const noteOf = (post: Dict): Dict => dict(dict(dict(post.note_tweet).note_tweet_results).result);
const everyLink = (post: Dict): Dict[] => [...dicts(dict(noteOf(post).entity_set).urls), ...dicts(post.url_entities)].filter((link) => str(link.url) && str(link.expanded_url));
/** The links of the text that is printed: a long post carries the links of its cut form too, under other short addresses. */
const linksOf = (post: Dict): Dict[] => {
  const long = str(noteOf(post).text);
  return everyLink(post).filter((link) => !long || long.includes(str(link.url)));
};

/** Every word of the post, line breaks kept, short links written out. Only the link that stands for the post's own media is left out, as on the page. */
export function wholeText(post: Dict): string {
  const long = str(noteOf(post).text);
  const cut = str(dict(post.details).full_text);
  const links = linksOf(post);
  let text = long || cut;
  // The place of the media link is counted in characters, not in UTF-16 units.
  const characters = [...cut];
  for (const media of dicts(post.media_entities2)) {
    const [from, to] = Array.isArray(media.indices) ? media.indices.map(Number) : [];
    const own = characters.slice(from ?? 0, to ?? 0).join("");
    if (/^https:\/\/t\.co\/\w+$/.test(own) && !links.some((link) => link.url === own)) text = text.replace(own, "");
  }
  // Some lists do not say where the media link stands: it is the last word.
  const last = /https:\/\/t\.co\/\w+\s*$/.exec(text)?.[0].trim();
  if (last && !long && dicts(post.media_entities2).some((media) => !Array.isArray(media.indices)) && !links.some((link) => link.url === last)) text = text.slice(0, text.lastIndexOf(last));
  text = spelled(text, links);
  // X writes & < > as entities in the short form only; in the long form `&lt;` is what the author typed.
  // The long form of an answer leaves out the names it answers; the short form begins with them.
  const names = long ? (/^(?:@\w+\s+)+/.exec(cut)?.[0].trim() ?? "") : "";
  return `${names && !long.startsWith(names) ? `${names} ` : ""}${long ? text : decode(text)}`.trim();
}

/** X cuts at about 280 of its own characters, at the end of a word: a Chinese text of 123 signs was cut. A text shorter than this was never seen cut. */
const CUT_FROM = 100;
/**
 * X may have cut the text of this post without saying so. A post in its full form carries `note_tweet` when it is long;
 * the small form, which X uses deep inside other posts, carries neither that nor the members around it.
 */
export function maybeCut(post: Dict): boolean {
  if (!isDict(post.details) || !str(post.rest_id) || "note_tweet" in post || "grok_annotations" in post) return false;
  return [...str(post.details.full_text).replace(/\s*https:\/\/t\.co\/\w+\s*$/, "")].length >= CUT_FROM;
}
/** The text as a view prints it: whole, or with a mark that says where the rest is. */
export function textOf(post: Dict): string {
  const text = wholeText(post);
  return maybeCut(post) ? `${text} [X cuts long texts here, this one after ${[...text].length} characters: run \`x-axi post ${str(post.rest_id)}\` for all of it]` : text;
}
/** The text on one line, cut at `max` characters. */
export const brief = (post: Dict, max: number): string => flat(wholeText(post), max, maybeCut(post)) || "(no text)";

export interface File {
  /** The post the file belongs to: this one, or one that it quotes. */
  post: string;
  n: number;
  kind: "photo" | "video" | "gif";
  size: string;
  seconds: number | "-";
  /** The best file; "-" when X left the files out of this answer. */
  url: string;
  alt: string;
  ext: string;
}

/** The attachments of one post: pictures in original size, videos as the mp4 with the highest bitrate. */
export function filesOf(post: Dict): File[] {
  return dicts(post.media_entities2).map((media, i) => {
    const info = dict(media.original_info);
    const video = dict(media.video_info);
    const base = str(media.media_url_https);
    const photo = media.type === "photo";
    const ext = photo ? (/\.(\w+)$/.exec(base)?.[1] ?? "jpg") : "mp4";
    const best = dicts(video.variants).filter((v) => v.content_type === "video/mp4").sort((a, b) => num(b.bitrate) - num(a.bitrate))[0];
    return {
      post: str(post.rest_id),
      n: i + 1,
      kind: photo ? "photo" : media.type === "animated_gif" ? "gif" : "video",
      size: `${num(info.width)}x${num(info.height)}`,
      seconds: num(video.duration_millis) ? Math.round(num(video.duration_millis) / 1000) : "-",
      url: photo ? `${base.replace(/\.\w+$/, "")}?format=${ext}&name=orig` : str(best?.url) || "-",
      alt: str(media.ext_alt_text) || "-",
      ext,
    };
  });
}

/** The quoted post, or what is known of one that X does not give. */
export function quoteOf(post: Dict): { id: string; post?: Dict | undefined; by: string; why: string } | undefined {
  // Inside a quote X puts the next quote under a second name.
  const holders = [dict(post.quoted_tweet_results), dict(post.nested_quoted_tweet_results)].filter((holder) => str(holder.rest_id) || isDict(holder.result));
  if (!holders.length) return undefined;
  const id = holders.map((holder) => str(holder.rest_id)).find(Boolean) ?? "";
  const found = holders.map((holder) => unwrapPost(holder.result)).find(Boolean);
  const result = dict(holders[0]?.result);
  const named = str(dict(authorOf(result).core).screen_name) || (/(?:x|twitter)\.com\/(\w+)\/status/.exec(str(dict(dict(post.legacy).quoted_status_permalink).expanded))?.[1] ?? "");
  return { id: found ? str(found.rest_id) : id, post: found, by: named ? `@${named}` : "-", why: withheld(result) };
}

/** Why there is no post in an answer, in X's words when it gives any. An empty string: X only left it out. */
export function withheld(result: Dict): string {
  if (result.__typename === "Tweet") return "";
  const said = str(dict(dict(result.tombstone).text).text) || str(result.message) || str(result.unavailable_reason);
  return `X does not show this post: ${said || "deleted, protected or withheld"}`;
}

const cardValues = (post: Dict): { name: string; value: Map<string, Dict> } => {
  const card = dict(dict(post.card).legacy);
  return { name: str(card.name), value: new Map(dicts(card.binding_values).map((b) => [str(b.key), dict(b.value)])) };
};

export interface Vote {
  choices: Array<{ choice: string; votes: number; picture?: string }>;
  total: number;
  ends: string;
  final: boolean;
}
/** A poll, also one whose choices are pictures. */
export function voteOf(post: Dict): Vote | undefined {
  const { name, value } = cardValues(post);
  if (!/poll/.test(name) || !value.has("choice1_label")) return undefined;
  const choices: Vote["choices"] = [];
  for (let n = 1; value.has(`choice${n}_label`); n++) {
    const picture = str(dict(value.get(`choice${n}_image_original`)?.image_value).url);
    choices.push({ choice: str(value.get(`choice${n}_label`)?.string_value), votes: Number(str(value.get(`choice${n}_count`)?.string_value) || 0), ...(picture ? { picture } : {}) });
  }
  return { choices, total: choices.reduce((sum, c) => sum + c.votes, 0), ends: when(Date.parse(str(value.get("end_datetime_utc")?.string_value))), final: value.get("counts_are_final")?.boolean_value === true };
}

/** The box X draws for a link: title, description, where it leads. */
export function previewOf(post: Dict): Record<string, string> | undefined {
  const { name, value } = cardValues(post);
  if (!name || voteOf(post)) return undefined;
  const text = (key: string): string => str(value.get(key)?.string_value).trim();
  const target = (short: string): string => str(everyLink(post).find((link) => link.url === short)?.expanded_url) || short;
  const clean = (fields: Record<string, string>): Record<string, string> => Object.fromEntries(Object.entries(fields).filter(([, v]) => v !== ""));
  if (name === "unified_card") {
    // A button or a row of cards: JSON inside a string.
    let card: Dict = {};
    try {
      card = dict(JSON.parse(text("unified_card")));
    } catch {
      return { kind: name };
    }
    const said = Object.values(dict(card.component_objects)).flatMap((part) => ["title", "subtitle", "name", "text", "label"].map((key) => str(dict(dict(dict(part).data)[key]).content) || str(dict(dict(part).data)[key])));
    const urls = Object.values(dict(card.destination_objects)).map((part) => str(dict(dict(dict(part).data).url_data).url));
    return clean({ kind: str(card.type) || name, title: [...new Set(said.map((s) => s.replace(/\u200b/g, "").trim()).filter(Boolean))].join(" | "), url: [...new Set(urls.filter(Boolean))].join(" ") });
  }
  if (name.endsWith(":broadcast")) return clean({ kind: "live video", title: text("broadcast_title"), by: text("broadcaster_username") && `@${text("broadcaster_username")}`, state: text("broadcast_state").toLowerCase(), url: text("broadcast_url") });
  if (text("title")) return clean({ kind: name === "player" ? "video of another site" : "link", title: text("title"), description: text("description"), site: text("vanity_url") || text("domain"), picture: text("photo_image_full_size_alt_text") !== text("title") ? text("photo_image_full_size_alt_text") : "", url: text("player_url") || target(text("card_url")) });
  // A kind of card nobody described yet: everything it says.
  return clean({ kind: name, ...Object.fromEntries([...value].map(([key, v]) => [key, str(v.string_value)])) });
}

/** The community note below a post. */
export function noteBelow(post: Dict): string {
  const pivot = dict(post.birdwatch_pivot);
  const rich = str(dict(dict(pivot.note).summary).text) ? dict(dict(pivot.note).summary) : dict(pivot.subtitle);
  return str(rich.text) || (str(pivot.destination_url) ? `there is one: ${str(pivot.destination_url)}` : "");
}

const you = (post: Dict): string => {
  const mine = dict(post.perspective);
  return [mine.favorited === true ? "liked" : "", mine.retweeted === true ? "reposted" : "", mine.bookmarked === true ? "bookmarked" : "", post.conversation_muted === true ? "conversation muted" : ""].filter(Boolean).join(", ") || "-";
};
/** What X counts, in the words of the page. A repost with words of its own is a quote: X counts the two apart. */
const tallies = (post: Dict): Record<"replies" | "reposts" | "quotes" | "likes" | "views", number | string> => {
  const counts = dict(post.counts);
  return { replies: tally(counts.reply_count), reposts: tally(counts.retweet_count), quotes: tally(counts.quote_count), likes: tally(counts.favorite_count), views: tally(dict(post.views).count) };
};
export const editsOf = (post: Dict): string[] => {
  const control = dict(post.edit_control);
  const ids = dict(isDict(control.edit_control_initial) ? control.edit_control_initial : control).edit_tweet_ids;
  return Array.isArray(ids) ? ids.map(String) : [];
};
/** The title and description a publisher gave its videos. */
const videoTitles = (post: Dict): string => dicts(post.media_entities2).map((m) => [str(dict(m.additional_media_info).title), str(dict(m.additional_media_info).description)].filter(Boolean).join(": ")).filter(Boolean).join(" | ");

/** X's own translation, which it sends for posts in another language than the owner's. */
export function translationOf(post: Dict): { from: string; text: string } | undefined {
  const data = dict(dict(post.grok_translated_post_with_availability).data);
  return str(data.translation) ? { from: str(data.source_language), text: spelled(str(data.translation), linksOf(post)) } : undefined;
}

/** The accounts tagged in the pictures. */
const taggedIn = (post: Dict): string => [...new Set(dicts(post.media_entities2).flatMap((m) => dicts(dict(dict(m.features).all).tags)).map((t) => `@${str(t.screen_name)}${str(t.name) ? ` (${str(t.name)})` : ""}`))].join(", ");

/** What X or the author says about the kind of the post. */
const marksOf = (post: Dict): string => {
  const disclosed = dict(post.content_disclosure);
  return [dict(disclosed.advertising_disclosure).is_paid_promotion === true ? "paid partnership" : "", dict(disclosed.ai_generated_disclosure).has_ai_generated_media === true ? "made with AI" : "", dict(post.legacy).possibly_sensitive === true ? "possibly sensitive" : ""].filter(Boolean).join(", ");
};

/** Everything a post holds, for one post on its own; a quoted post is printed the same way inside it. */
export function wholePost(given: Dict, inside = false): Output {
  const shared = repostedIn(given);
  if (shared) return { reposted_by: handle(authorOf(given)), reposted_at: writtenAt(given), ...wholePost(shared, inside) };
  const post = given;
  const id = str(post.rest_id);
  const author = authorOf(post);
  const files = filesOf(post);
  const links = [...new Set(linksOf(post).map((link) => str(link.expanded_url)))];
  const votes = voteOf(post);
  const preview = previewOf(post);
  const article = articleIn(post);
  const quote = quoteOf(post);
  const note = noteBelow(post);
  const tagged = taggedIn(post);
  const titles = videoTitles(post);
  const marks = marksOf(post);
  const translated = translationOf(post);
  const repliers = whoCanReply(post);
  const community = str(dict(post.community_results).rest_id);
  const edits = editsOf(post);
  const answers = answersTo(post);
  const { views, ...counted } = tallies(post);
  return {
    id,
    url: postUrl(id, str(dict(author.core).screen_name) || "i"),
    by: called(author),
    at: writtenAt(post),
    ...(edits.length > 1 ? { edited: `${edits.length - 1} ${edits.length === 2 ? "time" : "times"}${edits.at(-1) === id ? "" : `, this is an earlier version of ${edits.at(-1)}`}` } : {}),
    ...(answers ? { answers: whom(answers) } : {}),
    text: textOf(post) || "(no text)",
    ...(translated ? { translation_by_x: translated } : {}),
    ...(links.length ? { links } : {}),
    ...(files.length ? { attachments: files.map(({ n, kind, size, seconds, alt, url }) => ({ n, kind, size, seconds, alt, url })) } : {}),
    ...(titles ? { video_title: titles } : {}),
    ...(tagged ? { tagged } : {}),
    ...(votes ? { poll: { total_votes: votes.total, [votes.final ? "ended" : "ends"]: votes.ends, final: votes.final, choices: votes.choices.map((c) => ({ choice: c.choice, votes: c.votes, percent: votes.total ? Math.round((c.votes / votes.total) * 1000) / 10 : 0, ...(c.picture ? { picture: c.picture } : {}) })) } } : {}),
    ...(preview ? { link_preview: preview } : {}),
    ...(article ? { article: { title: str(article.title), preview: str(article.preview_text), read: `x-axi article ${id}` } } : {}),
    ...(quote ? { quoted: quote.post ? wholePost(quote.post, true) : { id: quote.id, by: quote.by, text: quote.why ? `(${quote.why})` : `(not in this answer: run \`x-axi post ${quote.id}\`)` } } : {}),
    ...(note ? { community_note: note } : {}),
    ...(marks ? { marked: marks } : {}),
    ...(repliers ? { who_can_reply: repliers } : {}),
    ...(community ? { in_community: `${community} (\`x-axi communities view ${community}\` names it)` } : {}),
    counts: { ...counted, ...(inside ? {} : { bookmarks: tally(dict(post.counts).bookmark_count) }), views },
    ...(inside ? {} : { you: you(post) }),
  };
}

/** What hangs on a post, complete, in one cell of a table: files with their addresses, the quoted post with its text, a poll, a link preview. */
export function attached(post: Dict): string {
  const parts: string[] = filesOf(post).map((f) => `${f.kind}${f.seconds === "-" ? "" : ` ${f.seconds}s`} ${f.url === "-" ? `(run \`x-axi post ${f.post}\` for its file)` : f.url}${f.alt === "-" ? "" : ` (alt: ${f.alt})`}`);
  if (videoTitles(post)) parts.push(`video title: ${videoTitles(post)}`);
  const votes = voteOf(post);
  if (votes) parts.push(`poll, ${votes.total} votes${votes.final ? "" : " so far"}: ${votes.choices.map((c) => `${c.choice} ${c.votes}`).join(", ")}`);
  const preview = previewOf(post);
  if (preview) parts.push(`${preview.kind}: ${["title", "description", "picture", "site", "url"].map((key) => preview[key]).filter((said) => said && !wholeText(post).includes(said)).join(" - ")}`);
  const article = articleIn(post);
  if (article) parts.push(`article '${str(article.title)}'${str(article.preview_text) ? `: ${str(article.preview_text)}` : ""}`);
  const quote = quoteOf(post);
  if (quote?.post) {
    const inner = attached(quote.post);
    parts.push(`quotes ${called(authorOf(quote.post))} ${quote.id}: "${textOf(quote.post)}"${inner === "-" ? "" : ` [${inner}]`}`);
  } else if (quote) parts.push(`quotes ${quote.by} ${quote.id}${quote.why ? ` (${quote.why})` : ""}`);
  const note = noteBelow(post);
  if (note) parts.push(`community note: ${note}`);
  if (taggedIn(post)) parts.push(`tagged: ${taggedIn(post)}`);
  if (marksOf(post)) parts.push(`marked: ${marksOf(post)}`);
  return parts.join("; ") || "-";
}

/** `@name 123`: a post that another one answers. */
const whom = ({ id, name }: { id: string; name: string }): string => [name ? `@${name}` : "(unavailable account)", id].filter(Boolean).join(" ");

/** One row of a table with the whole text and everything that hangs on the post, never cut. A repost is printed as the post it shares. */
export function wholeRow(given: Dict): Output {
  const post = repostedIn(given) ?? given;
  return { id: str(post.rest_id), by: called(authorOf(post)), at: writtenAt(post), text: textOf(post) || "(no text)", attached: attached(post), ...tallies(post), you: you(post) };
}

/** What hangs on a post, in a few words: `2 photos, video 0:41, quote of @name 123, poll, article 'title'`. */
/** The first words of a quoted post: a post of two words above it says nothing without them. */
const QUOTED = 100;
function start(post: Dict): string {
  const line = [...flat(wholeText(post))];
  return line.length > QUOTED ? `${line.slice(0, QUOTED).join("").trimEnd()}...` : line.join("") || "(no text)";
}
function hints(post: Dict): string {
  const files = filesOf(post);
  const photos = files.filter((file) => file.kind === "photo").length;
  const parts = photos ? [photos === 1 ? "photo" : `${photos} photos`] : [];
  for (const { kind, seconds } of files) if (kind !== "photo") parts.push(kind === "gif" || seconds === "-" ? kind : `video ${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`);
  const quote = quoteOf(post);
  if (quote) parts.push(`quote of ${quote.post ? `${handle(authorOf(quote.post))} ${quote.id}: "${start(quote.post)}"` : `${quote.by} ${quote.id}`}${quote.why ? " (not shown by X)" : ""}`);
  if (voteOf(post)) parts.push("poll");
  const preview = previewOf(post);
  if (preview) parts.push(preview.kind === "link" ? "link preview" : str(preview.kind));
  const article = articleIn(post);
  if (article) parts.push(`article '${str(article.title)}'`);
  // Readers of X see the note at once; without this word a row would pass on what it corrects.
  if (noteBelow(post)) parts.push("community note");
  return parts.join(", ") || "-";
}

const SHORT = 280;
/** One row of a long list: the text cut, the attachments in words. */
export function shortRow(given: Dict): Output {
  const post = repostedIn(given) ?? given;
  return { id: str(post.rest_id), by: called(authorOf(post)), at: writtenAt(post), text: brief(post, SHORT), has: hints(post), ...tallies(post), you: you(post) };
}

/** Why a post stands in a list: who shared it and when (a list sorts a repost by that time, not by the post's own), whom it answers. */
export function contextOf(given: Dict): string {
  const shared = repostedIn(given);
  const answers = answersTo(shared ?? given);
  return [shared ? `reposted by ${handle(authorOf(given))} at ${writtenAt(given)}` : "", answers ? `reply to ${whom(answers)}` : ""].filter(Boolean).join(", ") || "-";
}

/** The post in one line, to recognise it: `post 123 by @name: the first words`. */
export const naming = (id: string, post: Dict, max = 80): string => `post ${id} by ${handle(authorOf(post))}: ${brief(post, max)}`;
