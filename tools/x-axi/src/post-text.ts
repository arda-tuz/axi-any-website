import { readFileSync } from "node:fs";
import { dict, dicts, flagList, flagString, isDict, str, usage, type FlagSpec, type Parsed } from "axi-site-kit";
import { api } from "./api.ts";
import { variables } from "./graphql.ts";

/** The text of a post that is to be written: how a command takes it, and the rules of X's composer for it. */

/**
 * How long X counts a text. The same rule as in the page's composer (its module `parse-tweet-text`):
 * a link counts 23, an emoji 2, most letters 1, and Chinese, Japanese, Korean and other wide signs 2.
 */
const LINK = 23;
const EMOJI = /\u{1F3F4}\u{E0067}\u{E0062}(?:\u{E0065}\u{E006E}\u{E0067}|\u{E0073}\u{E0063}\u{E0074}|\u{E0077}\u{E006C}\u{E0073})\u{E007F}|\p{Regional_Indicator}{2}|\p{Extended_Pictographic}(?:\uFE0F|\p{EMod})?(?:\u200D\p{Extended_Pictographic}(?:\uFE0F|\p{EMod})?)*|[#*0-9]\uFE0F?\u20E3/gu;
// The page knows every top-level domain; for an address without https:// this knows the frequent ones.
const ADDRESS = /https?:\/\/[^\s<>"']+|(?<![\w@.-])(?:[a-z0-9-]+\.)+(?:com|org|net|edu|gov|info|biz|io|ai|dev|app|co|me|tv|gg|ly|xyz|tr|uk|de|fr|eu|us|es|it|nl|jp|in|ru|br|ca|au|ch|se|pl)(?![\w-])(?:\/[^\s<>"']*)?/giu;
const LIGHT: Array<[number, number]> = [[0, 4351], [8192, 8205], [8208, 8223], [8242, 8247]];

export function lengthOnX(given: string): number {
  const text = given.normalize();
  const spans = new Map<number, { size: number; weight: number }>();
  for (const found of text.matchAll(EMOJI)) if (found[0] !== "©" && found[0] !== "®") spans.set(found.index, { size: found[0].length, weight: 2 });
  for (const found of text.matchAll(ADDRESS)) spans.set(found.index, { size: found[0].length, weight: LINK });
  let total = 0;
  for (let at = 0; at < text.length; ) {
    const span = spans.get(at);
    const code = text.codePointAt(at) as number;
    total += span ? span.weight : LIGHT.some(([from, to]) => code >= from && code <= to) ? 1 : 2;
    at += span ? span.size : code > 0xffff ? 2 : 1;
  }
  return total;
}

/** Signs that X takes out of no post: it refuses the whole text. */
export const forbiddenSign = (text: string): boolean => /[\uFFFE\uFEFF\uFFFF]/.test(text);

// What the account may write

export interface Rights {
  longPosts: boolean;
  longVideo: boolean;
}
export async function readRights(): Promise<Rights> {
  const viewer = dict(dict(await api.call("account-rights", { body: variables("ViewerClaimsQuery") })).viewer);
  const held = new Set(dicts(viewer.claims).filter(isDict).flatMap((claim) => dicts(claim.resources).map((right) => str(right.rest_id))));
  // The switch that X's composer itself asks for the 25,000 characters.
  return { longPosts: held.has("client_feature_switch/subscriptions_feature_1014/true"), longVideo: held.has("client_feature_switch/subscriptions_long_video_upload/true") };
}

const SHORT = 280;
const LONG = 25_000;
export const COUNTING = `X counts a link as 23, an emoji and a wide sign (Chinese, Japanese) as 2. The limit is ${SHORT}, or ${LONG} with a Premium account; the command asks X which one holds`;
/** The count of X, or a refusal when the account may not write so much. */
export function counted(text: string, rights: Rights, which = "the text"): { length: number; limit: number } {
  const limit = rights.longPosts ? LONG : SHORT;
  const length = lengthOnX(text);
  if (length > limit) usage(`${which} counts ${length} on X; this account can write ${limit}`, [COUNTING]);
  if (forbiddenSign(text)) usage(`${which} holds an invisible sign that X refuses (a byte order mark or a non-character)`);
  return { length, limit };
}

// The flags

export const TEXT: FlagSpec[] = [
  { name: "text", type: "string", value: "<text>", desc: "The text, taken exactly as given" },
  { name: "text-file", type: "string", value: "<path>", desc: "The text from a file, for line breaks and quotes" },
];
export const THREAD: FlagSpec[] = [
  { name: "post", type: "repeat", value: "<text>", desc: "The text of one post; repeat the flag, in order" },
  { name: "text-file", type: "string", value: "<path>", desc: "All texts in one file, with a line of three dashes (---) between two posts" },
];

export function fromFile(path: string): string {
  try {
    return readFileSync(path, "utf8").replace(/^\uFEFF/, "").replace(/\r\n/g, "\n").trim();
  } catch {
    return usage(`the file ${path} cannot be read`);
  }
}
export function textOf(parsed: Parsed, needed: boolean): string {
  const [given, path] = [flagString(parsed, "text"), flagString(parsed, "text-file")];
  if (given !== undefined && path !== undefined) usage("give the text with --text or with --text-file, not with both");
  const text = path === undefined ? (given ?? "").trim() : fromFile(path);
  if (!text && needed) usage("the text is empty: give it with --text or --text-file");
  return text;
}
export const apart = (text: string): string[] => text.split(/^---[ \t]*$/m).map((part) => part.trim());
/** The posts of a thread, in order. */
export function threadFrom(parsed: Parsed): string[] {
  const [given, path] = [flagList(parsed, "post"), flagString(parsed, "text-file")];
  if (given.length > 0 === (path !== undefined)) usage("give the posts with --post, once for each, or all in one --text-file");
  return path === undefined ? given.map((text) => text.trim()) : apart(fromFile(path));
}
