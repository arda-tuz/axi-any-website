import { dict, dicts, fail, flagList, flagString, num, str, usage, type Dict, type FlagSpec, type Parsed, type State } from "axi-site-kit";
import { authorOf, flat, handle } from "../../format.ts";
import { variables } from "../../graphql.ts";
import { postId } from "../../names.ts";
import { apart, counted, fromFile, readRights } from "../../post-text.ts";
import { unwrapPost } from "../../timeline.ts";
import { api } from "./api.ts";

/** A text that X keeps and has not posted: a draft, or a scheduled post. Both have the same form (`PostTweetRequest`). */
const BIN = "x-axi";
export type Where = "draft" | "scheduled post";
export interface Kept {
  id: string;
  /** What X would post, as it was given to X. */
  request: Dict;
  /** The name of the account it answers; empty when X no longer shows that post. */
  answersName: string;
  /** Of a scheduled post: when, in milliseconds, and X's word for how it stands. */
  at?: number;
  state?: string;
}

const read = (row: Dict): Kept => {
  const answered = unwrapPost(dict(row.replied_tweet_results).result);
  return { id: str(row.rest_id), request: dict(row.tweet_create_request), answersName: answered ? handle(authorOf(answered)) : "" };
};
/** What the page leaves out of the scheduled posts: X will not publish these any more. */
const DONE_WITH = new Set(["Canceled", "Completed", "Dismissed", "Draft"]);
/** X sends all of them in one answer. */
export async function drafts(): Promise<Kept[]> {
  const answer = dict(await api.call("drafts-list", { body: variables("draftPostsQuery") }));
  return dicts(dict(dict(answer.viewer_v2).draft_list).response_data).map(read);
}
export async function scheduled(): Promise<Kept[]> {
  const answer = dict(await api.call("drafts-scheduled", { body: variables("scheduledPostsQuery") }));
  return dicts(dict(answer.viewer_v2).scheduled_tweet_list).flatMap((row) => {
    const info = dict(row.scheduling_info);
    // Milliseconds in the answer, seconds in a request.
    return DONE_WITH.has(str(info.state)) ? [] : [{ ...read(row), at: num(info.execute_at), state: str(info.state) }];
  });
}
export const all = (where: Where): Promise<Kept[]> => (where === "draft" ? drafts() : scheduled());
export const listCommand = (where: Where): string => (where === "draft" ? `${BIN} drafts` : `${BIN} drafts scheduled`);

export const ID = { name: "id", desc: "Its id, from the list", required: true };
export async function find(where: Where, given: string): Promise<Kept> {
  const id = given.trim();
  if (!/^\d{5,25}$/.test(id)) usage(`'${given}' is not the id of a ${where}`, [`Run \`${listCommand(where)}\` for the ids`]);
  return (await all(where)).find((kept) => kept.id === id) ?? fail("NOT_FOUND", `there is no ${where} ${id}`, [`Run \`${listCommand(where)}\` for those there are`]);
}

export const quoted = (request: Dict): string => /\/status\/(\d+)/.exec(str(request.attachment_url))?.[1] ?? "";
export const posts = (request: Dict): number => 1 + dicts(request.thread_tweets).length;
export const files = (request: Dict): number => (Array.isArray(request.media_ids) ? request.media_ids.length : 0);
/** What a read can prove of it. X names no text of a thread but the first. */
export const stateOf = (kept: Kept | undefined): State =>
  kept
    ? {
        text: str(kept.request.status) || "(no text)",
        posts: String(posts(kept.request)),
        answers: str(kept.request.in_reply_to_status_id) || "-",
        quotes: quoted(kept.request) || "-",
        files: String(files(kept.request)),
        ...(kept.at === undefined ? {} : { at: localTime(kept.at) }),
      }
    : {};
export const naming = (where: Where, kept: Kept, max = 80): string => `${where} ${kept.id}${kept.at === undefined ? "" : ` for ${localTime(kept.at)}`}: ${flat(str(kept.request.status), max) || "(no text)"}${posts(kept.request) > 1 ? `, a thread of ${posts(kept.request)}` : ""}`;

// The text a command is given

export const TEXTS: FlagSpec[] = [
  { name: "text", type: "string", value: "<text>", desc: "The text of a single post, exactly as the user wants it" },
  { name: "post", type: "repeat", value: "<text>", desc: "For a thread: the text of one post; repeat the flag, in order" },
  { name: "text-file", type: "string", value: "<path>", desc: "The text from a file; a line of three dashes (---) between the posts of a thread" },
];
export const ABOUT: FlagSpec[] = [
  { name: "answers", type: "string", value: "<post>", desc: "The post it answers: id or link" },
  { name: "quotes", type: "string", value: "<post>", desc: "The post it quotes: id or link" },
];
/** The posts in order, checked against X's length; undefined when no text is given. */
export async function textsOf(parsed: Parsed): Promise<string[] | undefined> {
  const [single, thread, path] = [flagString(parsed, "text"), flagList(parsed, "post"), flagString(parsed, "text-file")];
  const ways = [single !== undefined, thread.length > 0, path !== undefined].filter(Boolean).length;
  if (ways === 0) return undefined;
  if (ways > 1) usage("give the text in one way: --text, --post for each post of a thread, or --text-file");
  const texts = (single !== undefined ? [single] : path !== undefined ? apart(fromFile(path)) : thread).map((text) => text.trim());
  const empty = texts.indexOf("");
  if (empty >= 0) usage(texts.length > 1 ? `post ${empty + 1} of the thread is empty` : "the text is empty");
  const rights = await readRights();
  texts.forEach((text, at) => counted(text, rights, texts.length > 1 ? `post ${at + 1}` : "the text"));
  return texts;
}
export const aboutOf = (parsed: Parsed): { answers?: string; quotes?: string } => {
  const [answers, quotes] = [flagString(parsed, "answers"), flagString(parsed, "quotes")];
  return { ...(answers === undefined ? {} : { answers: postId(answers) }), ...(quotes === undefined ? {} : { quotes: postId(quotes) }) };
};

/** The form X's composer sends; what is empty is left out. */
export function requestOf(texts: string[], { answers, quotes }: { answers?: string; quotes?: string }): Dict {
  const [first, ...rest] = texts;
  return {
    status: first,
    ...(quotes ? { attachment_url: `https://x.com/i/status/${quotes}` } : {}),
    ...(answers ? { auto_populate_reply_metadata: true, in_reply_to_status_id: answers, exclude_reply_user_ids: [] } : {}),
    ...(rest.length ? { thread_tweets: rest.map((status) => ({ status })) } : {}),
  };
}

/**
 * The same with another text. X replaces the whole object, so everything that stays is sent again. What X does not
 * tell completely (the further posts of a thread, formatting, a paid-partnership mark) would be lost: then this refuses.
 */
export function changed(where: Where, kept: Kept, texts: string[] | undefined): Dict {
  const old = kept.request;
  const [disclosed, inline, rich] = [dict(old.content_disclosure_options), dicts(dict(old.media_options).inline_media), dicts(dict(old.richtext_options).richtext_tags)];
  const lost = [
    ...(posts(old) > 1 && !texts ? ["the further posts of the thread"] : []),
    ...(posts(old) > 1 && files(old) > 0 ? ["the files of a thread"] : []),
    ...(rich.length || inline.length ? ["formatting"] : []),
    ...(dicts(old.cashtag_attachment_options).length ? ["a stock card"] : []),
    ...(Object.values(disclosed).some((mark) => Object.values(dict(mark)).includes(true)) || old.intimate_media_attestation_options ? ["a mark on its content"] : []),
  ];
  if (lost.length) usage(`X does not give ${lost.join(" and ")} of this ${where}, so a change from here would lose that`, [posts(old) > 1 && lost.length === 1 && !texts ? "Give all texts of the thread again: --post for each, or --text-file" : "Change it in X's app: X's page cannot open every such text either"]);
  if (texts && posts(old) > 1 && texts.length === 1) usage(`this ${where} is a thread of ${posts(old)} posts: give all of them, or its other posts are lost`, [`For a single post instead: \`${BIN} drafts ${where === "draft" ? "delete" : "unschedule"} ${kept.id}\` and make a new one`]);
  const answers = str(old.in_reply_to_status_id);
  const [first, ...rest] = texts ?? [str(old.status)];
  return {
    status: first,
    ...(str(old.attachment_url) ? { attachment_url: old.attachment_url } : {}),
    ...(files(old) ? { media_ids: old.media_ids, possibly_sensitive: old.possibly_sensitive === true } : {}),
    ...(answers ? { auto_populate_reply_metadata: true, in_reply_to_status_id: answers, exclude_reply_user_ids: Array.isArray(old.exclude_reply_user_ids) ? old.exclude_reply_user_ids : [] } : {}),
    ...(rest.length ? { thread_tweets: rest.map((status) => ({ status })) } : {}),
  };
}

// The time

const two = (n: number): string => String(n).padStart(2, "0");
const written = (date: Date): string => `${date.getFullYear()}-${two(date.getMonth() + 1)}-${two(date.getDate())} ${two(date.getHours())}:${two(date.getMinutes())}`;
export const ZONE = Intl.DateTimeFormat().resolvedOptions().timeZone;
/** `2027-01-05 09:30 (Europe/Istanbul)`: the clock of this computer, as `--at` takes it. */
export const localTime = (ms: number): string => `${written(new Date(ms))} (${ZONE})`;
const MONTHS = 18;
export const AT: FlagSpec = { name: "at", type: "string", value: "<YYYY-MM-DD HH:MM>", desc: `When X posts it, by the clock of this computer; at most ${MONTHS} months ahead` };
/** The page's own rules: not in the past, not more than 18 months ahead. */
export function timeOf(given: string): number {
  const text = given.trim().replace("T", " ");
  const parts = /^(\d{4})-(\d\d)-(\d\d) (\d\d):(\d\d)$/.exec(text)?.slice(1).map(Number) as [number, number, number, number, number] | undefined;
  if (!parts) return usage(`'${given}' is no time`, ["Write it like this: --at '2027-01-05 09:30'"]);
  const [year, month, day, hour, minute] = parts;
  const date = new Date(year, month - 1, day, hour, minute);
  if (written(date) !== text) usage(`${text} does not exist (${ZONE})`);
  const last = new Date();
  last.setMonth(last.getMonth() + MONTHS);
  if (date.getTime() <= Date.now()) usage(`${localTime(date.getTime())} is past; it is ${localTime(Date.now())} now`);
  if (date > last) usage(`X takes a scheduled post at most ${MONTHS} months ahead: until ${localTime(last.getTime())}`);
  return date.getTime();
}
