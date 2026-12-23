import { dict, flagList, flagString, str, usage, type CallInput, type Dict, type FlagSpec, type Parsed, type WriteStep } from "axi-site-kit";
import { idOf } from "./format.ts";
import { givenFile, MOST_FILES, type Given } from "./files.ts";
import { lengthOf, MOST, textOf } from "./text.ts";

/** What a post can hold and how it gets to Threads: the files first, each under a number of our own, then the post that names them. */

/** Who can reply. The value is the word the caller uses, then Threads' number in a new post and its name in a draft. */
const WHO: Record<string, [number: number, name: string]> = { everyone: [0, "everyone"], following: [1, "accounts_you_follow"], mentioned: [2, "mentioned_only"], followers: [4, "followers_only"] };
export const whoFlag: FlagSpec = { name: "who", type: "string", value: "<who>", desc: "Who can reply: everyone (default), followers, following (whom you follow), or mentioned", choices: Object.keys(WHO) };
export const whoOf = (parsed: Parsed): [number: number, name: string] => WHO[flagString(parsed, "who") ?? "everyone"] as [number, string];
export const whoWords = (value: unknown): string => {
  const name = str(value).toLowerCase();
  return Object.entries(WHO).find(([, [, own]]) => own === name)?.[0] ?? (name === "parent_post_author_only" ? "only whom the post answers" : name || "everyone");
};
export const topicFlag: FlagSpec = { name: "topic", type: "string", value: "<topic>", desc: "The topic it stands under; the short name of a community puts it there" };
export const topicOf = (parsed: Parsed): string | undefined => flagString(parsed, "topic")?.trim().replace(/^#/, "") || undefined;
export const attachFlags: FlagSpec[] = [
  { name: "file", type: "repeat", value: "<path>", desc: `A picture (jpg, png, webp) or video (mp4, mov); repeat the flag for more, up to ${MOST_FILES}` },
  { name: "alt", type: "repeat", value: "<words>", desc: "What the picture shows, for those who cannot see it: one for each --file, in their order" },
  { name: "poll", type: "repeat", value: "<answer>", desc: "An answer of a poll; give the flag 2 to 4 times. The poll runs for a day" },
];

export interface Part {
  text: string;
  files: Given[];
  alts: string[];
  poll: string[];
}
/** Text, files and poll of one new post, checked by the rules of the page's composer. */
export function partOf(parsed: Parsed): Part {
  const part: Part = { text: textOf(parsed) ?? "", files: flagList(parsed, "file").map(givenFile), alts: flagList(parsed, "alt"), poll: flagList(parsed, "poll").map((one) => one.trim()) };
  if (!part.text && !part.files.length) usage(part.poll.length ? "a poll needs a text above it" : "the post is empty", ['Give --text "...", --text-file <path> or --file <path>']);
  checkText(part.text);
  if (part.files.length > MOST_FILES) usage(`${part.files.length} files; a post takes ${MOST_FILES} at most`);
  if (part.alts.length > part.files.length) usage("--alt describes a file: there are more of them than of --file");
  if (part.poll.length && part.files.length) usage("a post has a poll or files, not both", ["Give --poll without --file, or make two posts"]);
  if (part.poll.length && (part.poll.length < 2 || part.poll.length > 4 || part.poll.some((one) => !one || lengthOf(one) > 25))) usage("a poll has 2 to 4 answers of at most 25 characters", ['Give --poll "<answer>" once for each']);
  return part;
}
export function checkText(text: string, what = "the text"): void {
  if (lengthOf(text) > MOST) usage(`${what} has ${lengthOf(text)} characters; a post takes ${MOST}`, ["Shorten it, or make several posts of it: `write thread`"]);
}

export interface Around {
  /** The number for who can reply. */
  who?: number;
  /** The post it answers, the post it quotes: their numbers; or from the answers of the steps before. */
  answers?: string | ((answers: unknown[]) => string);
  quotes?: string;
  /** The topic or community it stands under. */
  topic?: string | undefined;
}
let last = 0;
/** Threads wants a number for each upload and each post from its sender: the time, made unique. */
const newNumber = (): string => String((last = Math.max(Date.now(), last + 1)));

function uploadStep(file: Given, number: string, several: boolean): WriteStep {
  const name = `fb_uploader_${number}`;
  const params = {
    is_sidecar: several ? "1" : "0",
    is_threads: "1",
    media_type: file.kind === "video" ? 2 : 1,
    upload_id: number,
    upload_media_height: file.height,
    upload_media_width: file.width,
    ...(file.kind === "video" ? { upload_media_duration_ms: Math.round(file.seconds * 1000), extract_cover_frame: "1", video_format: "video/mp4" } : {}),
  };
  const input = (data = file.data()): CallInput => ({ path: { name }, headers: { offset: "0", "x-entity-length": String(data.length), "x-entity-name": name, "x-entity-type": file.type, "x-instagram-rupload-params": JSON.stringify(params) }, files: { file: { name, data, type: file.type } } });
  return { says: `send ${file.says}`, operation: file.kind === "video" ? "upload-video" : "upload-picture", get input() {
      // Read when it is sent or shown, so that a dry run says the real size and a run holds one file at a time.
      return input();
    } };
}

/** Every request that makes one post, in their order. */
export function postSteps(part: Part, { who = 0, answers, quotes, topic }: Around = {}, says = "publish the post"): WriteStep[] {
  const several = part.files.length > 1;
  const numbers = part.files.map(newNumber);
  const uploads = part.files.map((file, i) => uploadStep(file, numbers[i] as string, several));
  const about = (answered?: string): Dict => ({ reply_control: who, ...(answered ? { reply_id: answered } : {}), ...(quotes ? { quoted_post_id: quotes } : {}), ...(topic ? { tag_header: { display_text: topic } } : {}), text_with_entities: { entities: [], text: part.text } });
  const body = (answered?: string): Dict => {
    const info = about(answered);
    if (several) return { caption: part.text, children_metadata: numbers.map((upload_id, i) => ({ upload_id, scene_type: null, scene_capture_type: "", ...(part.alts[i] ? { custom_accessibility_caption: part.alts[i] } : {}) })), client_sidecar_id: numbers[0], is_threads: true, should_include_permalink: true, text_post_app_info: info };
    if (numbers[0]) return { caption: part.text, is_threads: "true", should_include_permalink: "true", upload_id: numbers[0], text_post_app_info: JSON.stringify(info), ...(part.alts[0] ? { custom_accessibility_caption: part.alts[0] } : {}) };
    return { caption: part.text, publish_mode: "text_post", should_include_permalink: "true", upload_id: newNumber(), text_post_app_info: JSON.stringify(info), ...(part.poll.length ? { caption_add_on: JSON.stringify({ poll: { question: "?", tallies: part.poll.map((text) => ({ text })) } }) } : {}) };
  };
  const operation = several ? "post-files" : numbers[0] ? "post-file" : "post-text";
  const publish: WriteStep = typeof answers === "function" ? { says, operation, input: { body: body("(the number of the post before)") }, from: (all) => ({ body: body(answers(all)) }) } : { says, operation, input: { body: body(answers) } };
  return [...uploads, publish];
}
/** The post that an answer of these requests holds. */
export const madePost = (answer: unknown): Dict => dict(dict(answer).media);
export const madeId = (answer: unknown): string => {
  const post = madePost(answer);
  return idOf({ code: post.code, pk: str(post.pk) || (str(post.id).split("_")[0] ?? "") });
};
export const madeNumber = (answer: unknown): string => str(madePost(answer).pk);
/** In words, what hangs on a new post. */
export const partWords = (part: Part): string => [part.text ? `"${part.text}"` : "", ...part.files.map((file, i) => `${file.kind} ${file.says}${part.alts[i] ? ` ("${part.alts[i]}")` : ""}`), part.poll.length ? `a poll: ${part.poll.join(", ")}` : ""].filter(Boolean).join(" with ");
