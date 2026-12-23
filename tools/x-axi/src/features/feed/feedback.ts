import { cachePath, dict, dicts, fail, flagBool, isDict, readJson, readSession, str, writeJsonAtomic, type Command, type Dict } from "axi-site-kit";
import { defineChange, wayBack } from "../../change.ts";
import { api as shared } from "../../api.ts";
import { repostedIn } from "../../format.ts";
import { postId } from "../../names.ts";
import { readPost } from "../../one-post.ts";
import { naming } from "../../post.ts";
import { site } from "../../site.ts";
import { unwrapPost } from "../../timeline.ts";
import { api } from "./api.ts";

/**
 * "Not interested in this post". X takes it only with a text that it sends beside the post in a page of Home, and every page
 * is another choice of posts. So each read of Home keeps these texts here for a day, by the id of the post.
 */
const BACK = (command: string): string => wayBack(command, "right after it, 'Undo' in the place where the post stood");
const BIN = "x-axi";
const DAY = 86_400_000;
const MOST = 2000;
interface Kept {
  /** When the page came, in milliseconds. */
  at: number;
  account: string;
  /** X's text for exactly this post and this reader. */
  token: string;
  /** What X sends beside the entry, when it does. */
  metadata?: string;
}
const file = (): string => cachePath(site, "feedback.json");
const account = (): string => readSession(site)?.user?.name ?? "";
function kept(): Record<string, Kept> {
  const held = Object.entries(dict(readJson(file()))).filter(([, one]) => isDict(one) && Date.now() - Number(one.at) < DAY);
  return Object.fromEntries(held) as unknown as Record<string, Kept>;
}

const TYPE = "DontLike";
/** Takes the texts out of a page of Home. The posts themselves are not kept. */
export function keepFeedback(answer: unknown): void {
  const urt = dict(dict(dict(answer).home).home_timeline_urt);
  const tokens = new Map<string, string>();
  for (const action of dicts(dict(urt.response_objects).feedback_actions)) {
    const value = dict(action.value);
    // Its address is a path with a query: the base only makes it readable.
    const token = value.feedback_type === TYPE && str(value.feedback_url) ? new URL(str(value.feedback_url), "https://x.com").searchParams.get("action_metadata") : null;
    if (token) tokens.set(str(action.key), token);
  }
  if (!tokens.size) return;
  const found: Record<string, Kept> = {};
  const note = (holder: Dict, itemContent: Dict): void => {
    const info = dict(holder.feedback_info);
    const token = (Array.isArray(info.feedback_keys) ? info.feedback_keys : []).map((key) => tokens.get(String(key))).find(Boolean);
    const post = unwrapPost(dict(itemContent.tweet_results).result);
    if (!token || !post) return;
    const one: Kept = { at: Date.now(), account: account(), token, ...(str(info.feedback_metadata) ? { metadata: str(info.feedback_metadata) } : {}) };
    // The lists print a repost under the id of the post it shares.
    for (const id of [str(post.rest_id), str(repostedIn(post)?.rest_id)]) if (id) found[id] = one;
  };
  for (const entry of dicts(urt.instructions).flatMap((instruction) => dicts(instruction.entries))) {
    const content = dict(entry.content);
    note(content, dict(content.itemContent));
    for (const { item } of dicts(content.items)) note(dict(dict(item).feedback_info).feedback_keys ? dict(item) : content, dict(dict(item).itemContent));
  }
  const all = Object.entries({ ...kept(), ...found }).sort(([, a], [, b]) => b.at - a.at).slice(0, MOST);
  writeJsonAtomic(file(), Object.fromEntries(all), 0o600);
}

export const notInterested: Command = defineChange(api, {
  spec: {
    path: "feed not-interested",
    summary: "Tell X that you are not interested in a post of Home, or take that back",
    positionals: [{ name: "post", desc: "The id or link of a post that `feed` printed within the last day", required: true }],
    flags: [{ name: "undo", type: "boolean", desc: "Take it back" }],
    notes: ["It changes what X picks for you. Nobody is told", "X says nothing that could be read back: `outcome: accepted` means that it took the request", `Undo: ${BACK(`${BIN} feed not-interested <post> --undo`)}`],
    examples: [`${BIN} feed not-interested 1000000000000000001`, `${BIN} feed not-interested 1000000000000000001 --undo`],
  },
  noDiff: "X shows nowhere which posts you turned down",
  plan: async (parsed) => {
    const id = postId(parsed.positionals[0] ?? "");
    const undo = flagBool(parsed, "undo");
    const held = kept()[id];
    if (!held || held.account !== account()) fail("NOT_FOUND", `post ${id} was not in a page of Home that this tool read within the last day, or X offers no "Not interested" for it`, [`X takes this for posts of Home only: run \`${BIN} feed\` and use an id from there`, `To see less of a person: \`${BIN} people mute @name\``]);
    const { post } = await readPost((input) => shared.call("posts-one", input), id);
    return {
      target: naming(id, post),
      effect: undo ? "take back that you are not interested in it" : "tell X that you are not interested in it",
      operation: "home-feedback",
      input: { query: { feedback_type: TYPE, action_metadata: held.token }, body: { ...(held.metadata ? { feedback_metadata: held.metadata } : {}), feedback_type: TYPE, undo: String(undo) } },
      done: undo ? "took it back" : "told X that you are not interested in it",
      check: `${BIN} feed`,
      ...(undo ? { help: [`Say it again: \`${BIN} feed not-interested ${id}\``] } : { undo: BACK(`${BIN} feed not-interested ${id} --undo`) }),
    };
  },
});
