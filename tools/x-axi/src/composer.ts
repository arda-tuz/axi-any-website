import type { Act } from "axi-site-kit";
/** X's composer in a browser: its address with a text in it, and the first steps there. For everything X takes from its own page only. */

/** A longer address is cut or refused on the way: then the text is pasted instead. */
const ADDRESS_MAX = 2000;

/** The composer with the text in it, or without when the text is too long for an address. */
export function composer(text: string, more: Record<string, string> = {}): { page: string; filled: boolean } {
  const address = (search: Record<string, string>): string => {
    const query = new URLSearchParams(search).toString().replaceAll("+", "%20");
    return `https://x.com/compose/post${query ? `?${query}` : ""}`;
  };
  const full = address({ ...more, ...(text ? { text } : {}) });
  return full.length <= ADDRESS_MAX ? { page: full, filled: text !== "" } : { page: address(more), filled: false };
}

/** X offers to sell something after a post, and with a button on every own post. */
export const COSTS = "Never press 'Boost', and close a window that offers to boost the post or to buy Premium: that costs money";

export const open = (page: string, me: string): string[] => [`Open ${page} in a browser that is signed in to X as ${me}. A window with the composer opens`];
export const compare = (text: string, filled: boolean): string => (!text ? "Leave the text empty" : filled ? "The text is in the composer already: compare it with `text` above, letter by letter" : "Paste `text` above into the composer, unchanged and in one piece");

// The same steps as data, for one call of a browser tool. The names are X's own labels, seen in the page on 2026-12-23

const WINDOW = "[role=dialog]";
const MENU = "[role=menu]";
/** The box of a post, whatever X writes into it while it is empty. */
const BOX = /^(What's happening\?|Post your reply|Add a comment|Ask a question)$/;
/** Press a button of the composer, then an entry of the menu that it opens. */
export const pick = (button: RegExp, entry: string, why: string, says?: string): Act[] => [{ press: button, within: WINDOW, why: `Opens the menu to ${why}` }, { press: entry, within: MENU, why }, says ? { shows: says, within: WINDOW } : { there: new RegExp(`: ${entry.replace(/[.*+?^${}()|[\]\\/]/g, "\\$&")}$`), within: WINDOW }];
export const press = (button: string, why: string): Act => ({ press: button, within: WINDOW, why });
export const type = (box: string | RegExp, text: string): Act => ({ fill: box, text, within: WINDOW });

interface Draft {
  text: string;
  files?: Array<{ path: string }>;
}
export interface Composing {
  page: string;
  filled: boolean;
  drafts: [Draft, ...Draft[]];
  /** What the window has to show before anything is pressed: the @name of the post that is answered or quoted. */
  shows?: string;
  first?: Act[];
  then?: Act[];
}
/** Open the composer and put everything in, up to the last button. */
export function fillIn({ page, filled, drafts, shows, first = [], then = [] }: Composing): Act[] {
  const files = (draft: Draft): Act[] => (draft.files?.length ? [{ upload: draft.files.map((file) => file.path), within: WINDOW }] : []);
  const [one, ...rest] = drafts;
  return [
    { open: page },
    ...(shows ? [{ shows, within: WINDOW }] : []),
    ...first,
    ...(one.text && !filled ? [{ fill: BOX, text: one.text, within: WINDOW }] : []),
    ...files(one),
    ...rest.flatMap((draft): Act[] => [press("Add another post", "Adds one more box to the thread, not sent yet"), ...(draft.text ? [{ fill: BOX, text: draft.text, within: WINDOW, last: true }] : []), ...files(draft)]),
    ...then,
  ];
}
/** What X draws of a text for sure: its first line, not the end of a long one, no link (X writes it shorter) and no emoji (a picture in the page). */
export const start = (text: string): string => [...(text.split("\n").find((line) => line.trim()) ?? "").split(/https?:|\p{Extended_Pictographic}|\p{Regional_Indicator}/u)[0]!].slice(0, 40).join("").trim();
/** The lowest id a post can have that is made from now on: X's ids hold the time in milliseconds above their last 22 bits. */
const idFromNow = (): string => String((BigInt(Date.now()) - 1288834974657n) << 22n);
/** The last button, once the text stands in the window, and the window's end: X closes it when the post is sent, and puts the new post on top of Home at once, long before a read has it. */
export const send = (button: "Post" | "Post all" | "Reply", drafts: Draft[], me: string, why: string): Act[] => {
  const [first, last] = [start(drafts[0]?.text ?? ""), drafts.at(-1)?.text];
  return [{ press: button, within: WINDOW, ...(last ? { has: last } : {}), why }, { gone: WINDOW }, { link: new RegExp(`/${me.replace("@", "")}/status/\\d+$`, "i"), within: "li[data-key]", has: first, after: idFromNow() }];
};
