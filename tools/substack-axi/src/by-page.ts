import { flagString, str, type Act, type Dict, type FlagSpec, type HandOver, type Parsed } from "axi-site-kit";
import { BIN, HOME } from "./format.ts";
import { bodyText } from "./rich.ts";

/**
 * What Substack takes from its own page only: publishing a note, answering one, and writing in the direct messages. The same
 * request from a program is answered with 403, so these commands hand the last step to a browser. Labels read on 2026-12-23.
 */
export const WINDOW = "[role=dialog]";
export const BY_PAGE = "Substack takes this from its own page only";

/** The end of a text as the page draws it, without the marks for bold and the like: that is what a step can look for. */
export function lastWords(tree: unknown): string {
  const words = (node: Dict): string => (node.type === "text" ? str(node.text) : ((node.content as Dict[]) ?? []).map(words).join(""));
  return ((tree as Dict)?.content as Dict[] | undefined ?? []).map(words).filter((text) => text.trim()).at(-1)?.trim() ?? "";
}

/** The last step of a note that is kept as a draft: the page opens it by its id, whole, and the note keeps that id. */
export function publishing(id: string, draft: Dict, who: string): HandOver {
  const page = `${HOME}/home?action=compose&draftId=${id}`;
  const ends = lastWords(draft.body_json);
  return {
    because: `kept as the draft c-${id}, not published: ${BY_PAGE}`,
    target: `the notes of ${who}, public`,
    about: { draft: { id: `c-${id}`, text: bodyText(draft) || "-" } },
    page,
    steps: [`Open ${page} in a browser that is signed in to Substack. The window 'New note' opens with the draft in it`, "Compare its text with `draft` above, then press 'Post' once. 'Note sent' appears"],
    recipe: [{ open: page }, { press: "Post", within: WINDOW, ...(ends ? { has: ends } : {}), why: "Publishes the note" }, { shows: "Note sent" }],
    readBack: `${BIN} note view c-${id}`,
    help: [`The note keeps the id c-${id}`, `Not wanted after all: \`${BIN} drafts delete c-${id}\``, `Published and not wanted: \`${BIN} note delete c-${id}\``],
  };
}

/** Open an own page, open a menu there, take an entry. */
export const fromMenu = (page: string, why: string, ...entries: string[]): Act[] => [{ open: page }, { press: "Ellipsis", why: "Opens the menu of the conversation" }, ...entries.map((entry) => ({ press: entry, within: "[role=menu]", why }))];

/** How long something stays muted: the four entries below 'Mute', and the hours of each. */
const MUTES: Record<string, [entry: string, hours: number]> = { "1h": ["For 1 hour", 1], "8h": ["For 8 hours", 8], "24h": ["For 24 hours", 24] };
export const forFlag: FlagSpec = { name: "for", type: "string", value: "<time>", desc: "1h, 8h or 24h; without it until it is undone", choices: Object.keys(MUTES) };
export const muteEntry = (parsed: Parsed): string => MUTES[flagString(parsed, "for") ?? ""]?.[0] ?? "Until I change it";
export const muteEnd = (parsed: Parsed): Dict => {
  const hours = MUTES[flagString(parsed, "for") ?? ""]?.[1];
  return hours ? { expires_at: new Date(Date.now() + hours * 3_600_000).toISOString() } : {};
};
