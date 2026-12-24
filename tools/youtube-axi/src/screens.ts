import { fail, reportDrift, view, type Command, type Dict, type Output, type Parsed } from "axi-site-kit";
import { BIN, itemRow, OPEN_ANY, type Row } from "./format.ts";
import { formsIn, itemsIn, messagesIn, type Found, type Item } from "./items.ts";
import { keep } from "./kept.ts";
import { defineList, tabRow, type Listed, type ListSpec } from "./listing.ts";
import { site } from "./site.ts";

/** Every column a list of things can have. A list prints those that say something in it. */
export const COLUMNS = ["kind", "title", "by", "channel", "length", "views", "when", "watched", "note", "section", "text"];

/** The things of an answer. An answer without any has to say why, else YouTube has a form that this tool does not know. */
export function readItems(answer: Dict, what: string, begin = true): Found {
  const found = itemsIn(answer);
  if (found.items.length || !begin) return found;
  const { error, says } = messagesIn(answer);
  if (error) fail("NOT_FOUND", `YouTube says: ${error}`, [`Look for it: \`${BIN} search all "<words>"\``]);
  const forms = [...formsIn(answer)].filter((name) => !/^(tab|sectionList|itemSection|twoColumn\w*|continuationItem|richGrid|richSection|chip\w*|feedFilterChipBar|expandableTab|playlistVideoList|button\w*|singleColumn\w*|message|browseFeedActions|grid|pageHeader|sheet|listItem|list)(Renderer|ViewModel)$/.test(name));
  if (!says && forms.length) reportDrift(site, `items of ${what}`, { where: what, expected: "videos, playlists, channels or posts, or a message that there are none", httpStatus: 200, observed: answer, violations: [{ path: "contents", problem: "kind", expected: "a known form", observed: forms.slice(0, 12).join(", ") }] });
  return found;
}

export interface Screen extends Omit<Listed, "rows" | "next" | "ask" | "keep"> {
  ask: (cursor: string | null) => Promise<Dict>;
  /** Only these things are printed. */
  only?: (item: Item) => boolean;
  /** The shelf where the menus of the rows are kept for a later command. */
  shelf?: string;
  /** Changes to the thing before it is printed. */
  shape?: (item: Item) => Item;
}
/** A list of things as the page draws them: videos, Shorts, playlists, channels, posts. */
export const defineScreen = (spec: Omit<ListSpec, "noun" | "name"> & Partial<Pick<ListSpec, "noun" | "name">>, plan: (parsed: Parsed, full: boolean) => Promise<Screen>): Command =>
  defineList({ name: "videos", noun: "video", ...spec }, async (parsed, full) => {
    const { only, shelf, shape, ...screen } = await plan(parsed, full);
    const read = new WeakMap<Dict, Found>();
    let begun = false;
    const parts = (answer: Dict): Found => {
      let found = read.get(answer);
      if (!found) read.set(answer, (found = readItems(answer, spec.path, !begun)));
      begun = true;
      return found;
    };
    return {
      ...screen,
      rows: (answer): Row[] => {
        const items = parts(answer).items.filter((item) => only?.(item) ?? true);
        if (shelf) keep(shelf, items);
        return items.map((item) => itemRow(shape ? shape(item) : item, full));
      },
      next: (answer) => parts(answer).next,
      extra: (answer, rows): Output => {
        const { says } = rows.length ? { says: "" } : messagesIn(answer);
        return { ...(says ? { youtube_says: says } : {}), ...(parts(answer).ads ? { ads_left_out: parts(answer).ads } : {}), ...screen.extra?.(answer, rows) };
      },
    };
  });

/** The bar at the side of the page: what is there beside this screen. */
export const bar = (current: string): string =>
  tabRow(current, [
    ["Home", "feed home"],
    ["Subscriptions", "feed subscriptions"],
    ["History", "history list"],
    ["Playlists", "playlist list"],
    ["Watch later", "playlist view watch-later"],
    ["Liked", "playlist view liked"],
    ["Channels you follow", "channel subscribed"],
    ["Notifications", "notifications list"],
    ["Search", 'search all "<words>"'],
  ]);
export { OPEN_ANY, view };
