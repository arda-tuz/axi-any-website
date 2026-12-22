import { flagInt, flagList, flagString, usage, type FlagSpec, type Parsed } from "axi-site-kit";
import { handleOf } from "../../person.ts";
import { DAYS, spanOf, spanWords } from "../../search.ts";

/** From flags to the text that X searches for: the same words that the page's own form "Advanced search" writes. */

/** The page cuts a longer text off without a word. */
const MOST = 512;
/** What X calls a language in its own answers. Hebrew, Indonesian and Filipino go by their old names there. */
const LANGUAGES = "am ar bg bn bo ca ckb cs cy da de dv el en es et eu fa fi fr gu hi ht hu hy in is it iw ja ka km kn ko lo lt lv ml mr my ne nl no or pa pl ps pt ro ru sd si sk sl sr sv ta te th tl tr ug uk ur vi zh".split(" ");
const OTHER_NAMES: Record<string, string> = { he: "iw", id: "in", fil: "tl", "zh-cn": "zh", "zh-tw": "zh", nb: "no", nn: "no" };
const WITH: Record<string, string> = { media: "filter:media", photos: "filter:images", videos: "filter:videos", links: "filter:links" };
const ANSWERS: Record<string, string> = { only: "filter:replies", none: "-filter:replies" };

export const WORD_FLAGS: FlagSpec[] = [
  { name: "exact", type: "repeat", value: "<phrase>", desc: "These words in exactly this order; repeat the flag for another phrase" },
  { name: "any", type: "list", value: "<a,b>", desc: "At least one of these words or phrases" },
  { name: "without", type: "list", value: "<a,b>", desc: "None of these words or phrases" },
  { name: "from", type: "list", value: "<a,b>", desc: "Written by one of these people: @name, a profile link, id:<number>, or me" },
  { name: "to", type: "list", value: "<a,b>", desc: "Answers to one of these people" },
  { name: "mentions", type: "list", value: "<a,b>", desc: "Names one of these people" },
  ...DAYS,
  { name: "lang", type: "string", value: "<code>", desc: "Only in this language: en, tr, de, ..." },
  { name: "with", type: "list", value: "<kind>", desc: "Only posts that hold this", choices: Object.keys(WITH) },
  { name: "min-likes", type: "int", value: "<n>", desc: "At least so many likes" },
  { name: "min-reposts", type: "int", value: "<n>", desc: "At least so many reposts" },
  { name: "min-replies", type: "int", value: "<n>", desc: "At least so many replies" },
  { name: "replies", type: "string", value: "<only|none>", desc: "Only answers to other posts, or none of them", choices: Object.keys(ANSWERS) },
];
export const FOLLOWED: FlagSpec = { name: "followed", type: "boolean", desc: "Only accounts you follow" };

function term(given: string): string {
  const text = given.trim().replace(/\s+/g, " ");
  if (text.includes('"')) usage(`'${given}' holds a quotation mark: give the phrase without quotes, the command adds them`);
  return text;
}
const quoted = (text: string): string => `"${term(text)}"`;
const word = (text: string): string => (/\s/.test(text.trim()) ? quoted(text) : term(text));
const oneOf = (parts: string[]): string => (parts.length > 1 ? `(${parts.join(" OR ")})` : (parts[0] ?? ""));

function language(parsed: Parsed): string {
  const given = flagString(parsed, "lang")?.trim().toLowerCase();
  if (given === undefined) return "";
  const code = OTHER_NAMES[given] ?? given;
  if (!LANGUAGES.includes(code)) usage(`X knows no language '${given}'`, [`It knows ${LANGUAGES.join(", ")}`, "Any other search word of X can stand among the words, as it is: lang:und"]);
  return `lang:${code}`;
}
function least(parsed: Parsed, flag: string, name: string): string {
  const n = flagInt(parsed, flag);
  if (n === undefined) return "";
  if (n < 1) usage(`--${flag} must be 1 or more`);
  return `${name}:${n}`;
}

export interface Asked {
  /** The text as X gets it. */
  text: string;
  /** The accounts it names; an unknown one finds nothing, and X does not say why. */
  names: string[];
}

/** The words as given, and what the flags add to them. */
export async function askedFor(parsed: Parsed): Promise<Asked> {
  const [from, to, mentions] = await Promise.all(["from", "to", "mentions"].map((flag) => Promise.all(flagList(parsed, flag).map(handleOf)))) as [string[], string[], string[]];
  const span = "since" in parsed.flags || "until" in parsed.flags ? spanWords(spanOf(parsed)) : [];
  const own = parsed.positionals.join(" ").replace(/[\u200B-\u200D\uFEFF\u2060]/g, "").replace(/\s+/g, " ").trim();
  const parts = [
    own,
    ...flagList(parsed, "exact").map(quoted),
    oneOf(flagList(parsed, "any").map(word)),
    oneOf(from.map((name) => `from:${name}`)),
    oneOf(to.map((name) => `to:${name}`)),
    oneOf(mentions.map((name) => `@${name}`)),
    least(parsed, "min-replies", "min_replies"),
    least(parsed, "min-likes", "min_faves"),
    least(parsed, "min-reposts", "min_retweets"),
    language(parsed),
    ...span,
    ...flagList(parsed, "with").map((kind) => WITH[kind] ?? ""),
    parsed.flags.followed === true ? "filter:follows" : "",
    ANSWERS[flagString(parsed, "replies") ?? ""] ?? "",
    ...flagList(parsed, "without").map((text) => `-${word(text)}`),
  ];
  const text = parts.filter(Boolean).join(" ");
  if (!/[\p{L}\p{N}]|(?!\p{ASCII})\p{S}/u.test(text)) usage("there is nothing to search for: give words, or a flag such as --from");
  if (text.length > MOST) usage(`the search text has ${text.length} characters; X takes ${MOST}`);
  // `from:` and `to:` among the words count as well; one that is left out (`-from:`) does no harm.
  const typed = [...own.matchAll(/(?<![-\w])(?:from|to):@?(\w{1,15})(?!\w)/gi)].map((found) => found[1] as string);
  return { text, names: [...new Set([...typed, ...from, ...to, ...mentions])] };
}
