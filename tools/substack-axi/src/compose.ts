import { existsSync, readFileSync, statSync } from "node:fs";
import { basename, extname, resolve } from "node:path";
import { dict, flagInt, flagList, flagString, formatBytes, str, usage, type Dict, type FlagSpec, type Parsed, type WriteStep } from "axi-site-kit";
import { treeOf } from "./rich.ts";
import { textOf } from "./text.ts";

/** What a note can hold and how it gets there: every picture, link and poll is made first, and the note names their ids. */

const TYPES: Record<string, string> = { ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".gif": "image/gif", ".webp": "image/webp" };
const HOURS = [1, 24, 72, 168];
const WHO: Record<string, string> = { everyone: "everyone", subscribers: "free_subscriber", paid: "paid_subscriber", me: "only_me" };

export const whoFlag: FlagSpec = { name: "who", type: "string", value: "<who>", desc: "Who can reply: everyone (default), subscribers, paid, or me", choices: Object.keys(WHO) };
export const attachFlags: FlagSpec[] = [
  { name: "image", type: "repeat", value: "<path>", desc: "A picture (png, jpg, gif, webp); repeat the flag for more" },
  { name: "link", type: "repeat", value: "<url>", desc: "A link shown as a card below the text; the address of a post or a note makes it a restack with your words" },
  { name: "poll", type: "repeat", value: "<answer>", desc: "An answer of a poll; give the flag 2 to 5 times. A note with a poll has no picture and no link" },
  { name: "poll-hours", type: "int", value: "<n>", desc: `How long the poll runs: ${HOURS.join(", ")} (default 24)` },
];
export const roleOf = (parsed: Parsed): string => WHO[flagString(parsed, "who") ?? "everyone"] as string;
export const whoCan = (role: string): string => Object.entries(WHO).find(([, value]) => value === role)?.[0] ?? role;

/** A picture that a person attaches in the page: its absolute path, once it is sure that Substack takes it. */
export const pictureFile = (path: string): string => (picture(path), resolve(path));

function picture(path: string): { says: string; data: () => string } {
  const type = TYPES[extname(path).toLowerCase()] ?? usage(`${path} is no picture Substack takes`, [`Kinds: ${Object.keys(TYPES).join(", ")}`]);
  if (!existsSync(path)) usage(`no such file: ${path}`);
  return { says: `${basename(path)}, ${formatBytes(statSync(path).size)}`, data: () => `data:${type};base64,${readFileSync(path).toString("base64")}` };
}

/** The steps that make what hangs on a note, and where in their answers the ids stand. */
function attachments(parsed: Parsed): { steps: WriteStep[]; ids: (answers: unknown[]) => string[]; says: string[] } {
  const steps: WriteStep[] = [];
  const at: number[] = [];
  const says: string[] = [];
  const answer = (answers: unknown[], n: number, key: string): string => str(dict(answers[n])[key]);
  for (const path of flagList(parsed, "image")) {
    const file = picture(path);
    const n = steps.length;
    steps.push({ says: `upload ${file.says}`, operation: "note-image", input: { body: { image: `(${file.says})` } }, from: () => ({ body: { image: file.data() } }) });
    steps.push({ says: "make it a picture of the note", operation: "note-attach", input: { body: { url: "(the address of the upload)", type: "image" } }, from: (answers) => ({ body: { url: answer(answers, n, "url"), type: "image" } }) });
    at.push(n + 1);
    says.push(`the picture ${file.says}`);
  }
  for (const link of flagList(parsed, "link")) {
    if (!/^https?:\/\/\S+$/.test(link)) usage(`'${link}' is no address`, ["Give the whole address, with https://"]);
    at.push(steps.length);
    steps.push({ says: `make a card of ${link}`, operation: "note-attach", input: { body: { type: "link", url: link } } });
    says.push(`the link ${link}`);
  }
  const answers = flagList(parsed, "poll").map((text) => text.trim());
  const hours = flagInt(parsed, "poll-hours");
  if (hours !== undefined && !HOURS.includes(hours)) usage(`a poll runs ${HOURS.join(", ")} hours`);
  if (hours !== undefined && !answers.length) usage("--poll-hours needs the answers of a poll", ['Give --poll "<answer>" 2 to 5 times']);
  if (answers.length) {
    // Substack keeps a poll beside a picture or a link in a draft, and its page then publishes the note without the poll.
    if (steps.length) usage("a poll stands alone in a note: Substack drops it beside a picture or a link", ["Give --poll without --image and --link, or make two notes"]);
    if (answers.length < 2 || answers.length > 5 || answers.some((text) => !text)) usage("a poll has 2 to 5 answers", ['Give --poll "<answer>" once for each']);
    const n = steps.length;
    const poll = { options: answers, expiry: hours ?? 24 };
    steps.push({ says: "make a poll", operation: "note-attach", input: { body: { type: "poll" } } });
    steps.push({ says: `give it the answers ${answers.join(", ")}`, operation: "note-poll", input: { path: { id: "(the poll's id)" }, body: poll }, from: (all) => ({ path: { id: answer(all, n, "id") }, body: poll }) });
    at.push(n);
    says.push(`a poll: ${answers.join(", ")}, ${poll.expiry} h`);
  }
  return { steps, says, ids: (all) => at.map((n) => answer(all, n, "id")) };
}

/** The last step: what is sent once the attachments have ids. */
function withIds(step: Omit<WriteStep, "from"> & { input: { body: Dict; path?: Record<string, string> } }, made: ReturnType<typeof attachments>): WriteStep {
  if (!made.steps.length) return step;
  return { ...step, input: { ...step.input, body: { ...step.input.body, attachmentIds: made.says.map((what) => `(the id of ${what})`) } }, from: (answers) => ({ ...step.input, body: { ...step.input.body, attachmentIds: made.ids(answers) } }) };
}

/** Every request of a new draft, in their order: what hangs on the note is made first, the draft names it. Published, the note keeps the id of the draft. */
export function draftSteps(parsed: Parsed): { steps: WriteStep[]; text: string; tree: Dict; says: string[] } {
  const { text, tree, made } = composed(parsed);
  return { steps: [...made.steps, withIds({ says: "keep the draft", operation: "note-draft", input: { body: { bodyJson: tree, tabId: "for-you", surface: "feed", replyMinimumRole: roleOf(parsed) } } }, made)], text, tree, says: made.says };
}
/** Text and attachments of a new note: one of the two has to be there. */
function composed(parsed: Parsed): { text: string; tree: Dict; made: ReturnType<typeof attachments> } {
  const text = textOf(parsed) ?? "";
  const made = attachments(parsed);
  if (!text && !made.steps.length) usage("the note is empty", ['Give --text "...", --text-file <path>, --image, --link or --poll']);
  return { text, tree: treeOf(text), made };
}
