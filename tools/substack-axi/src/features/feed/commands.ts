import { dict, dicts, flagString, guessing, str, usage, view, type Dict, type Group } from "axi-site-kit";
import { defineSwitch } from "../../change.ts";
import { BIN, feedRow, HOME, OPEN_ITEM } from "../../format.ts";
import { defineList, repeat, tabRow } from "../../listing.ts";
import { loadNote, NOTE, noteName } from "../../refs.ts";
import { site } from "../../site.ts";
import { api } from "./api.ts";

/** The home page: its tabs and what they show. Substack wants the kind of a tab too: without the right one it answers any tab with "For you". */
type Tab = { id: string; type: string; name: string };

/** The two tabs that are always there; the page calls the second one "Following" and Substack `subscribed`. */
const FIXED: Record<string, Tab> = { "for-you": { id: "for-you", type: "base", name: "For you" }, following: { id: "subscribed", type: "secondary", name: "Following" } };
const tabs = async (): Promise<Dict[]> => dicts(dict(await api.call("feed-tabs")).tabs);
const nameOf = (tab: Dict): string => (tab.id === "subscribed" ? "following" : str(tab.slug) || str(tab.id));

async function findTab(given: string): Promise<Tab> {
  const all = await tabs();
  const wanted = given.toLowerCase();
  const found = all.find((tab) => [nameOf(tab), str(tab.id), str(tab.name).toLowerCase()].includes(wanted));
  return found ? { id: str(found.id), type: str(found.type), name: str(found.name) } : usage(`the home page has no tab '${given}'`, [`Tabs: ${all.map(nameOf).join(", ")}`]);
}

const list = defineList(
  {
    path: "feed list",
    summary: "The home feed: posts, notes and chats, as the page orders them",
    name: "items",
    noun: "item",
    per: "about 12 items",
    columns: ["by", "at", "text", "has", "likes", "replies", "restacks", "you", "why"],
    flags: [{ name: "tab", type: "string", value: "<name>", desc: "for-you (default), following, or a topic: `feed tabs` names them" }],
    notes: ["Reading marks nothing as seen", "Substack makes the feed anew on each request; --after goes on in the one that was printed", "Boxes of suggested people between the rows are left out: `people suggested`"],
    examples: [`${BIN} feed`, `${BIN} feed list --tab following`, `${BIN} feed list --tab technology --limit 30`],
  },
  async (parsed, full) => {
    const given = flagString(parsed, "tab") ?? "for-you";
    const fixed = FIXED[given.toLowerCase()];
    const ask = (tab: Tab, cursor: string | null): Promise<unknown> => api.call("feed", { query: { tab: tab.id, type: tab.type, ...(cursor ? { cursor } : {}) } });
    // The number of a topic hardly ever changes: from the second time on it is asked for together with the feed.
    const { key: tab, answer: first } = fixed ? { key: fixed, answer: undefined } : parsed.flags.after ? { key: await findTab(given), answer: undefined } : await guessing(site, `feed tab kind ${given}`, () => findTab(given), (found) => ask(found, null));
    return {
      list: `feed ${tab.id}`,
      view: view(`the home feed, tab ${tab.name}`, tab.id === "subscribed" ? "from the people and publications you follow, as the page orders it" : "as Substack orders it for you, not by time"),
      ask: async (cursor) => (cursor === null && first !== undefined ? first : ask(tab, cursor)),
      rows: (answer) => dicts(answer.items).map((item) => feedRow(item, full)),
      next: (answer) => str(answer.nextCursor),
      page: tab.id === "for-you" ? HOME : `${HOME}/home?tab=${tab.id}`,
      tabs: `${tabRow(tab.name, [["For you", "feed"], ["Following", "feed list --tab following"]])}, topics: \`${BIN} feed tabs\``,
      open: OPEN_ITEM,
      command: `${BIN} feed list${repeat(parsed, ["tab"])}`,
      // A topic begins with a box of its leaderboard, which is a list of its own here.
      extra: (answer) => (dicts(answer.items).some((item) => item.type === "categoryLeaderboard") && tab.type === "category" ? { leaderboard: `\`${BIN} explore leaders --topic ${given.toLowerCase()} --ranking rising\`` } : {}),
    };
  },
);

const showTabs = defineList(
  { path: "feed tabs", summary: "The tabs of the home feed: For you, Following and the topics", name: "tabs", noun: "tab", per: "all of them", columns: ["name", "kind"], examples: [`${BIN} feed tabs`] },
  async () => ({
    list: "feed tabs",
    view: view("the tabs of the home feed", "as the page orders them for you"),
    ask: () => api.call("feed-tabs"),
    rows: (answer) => dicts(answer.tabs).map((tab) => ({ id: nameOf(tab), name: str(tab.name), kind: tab.type === "category" ? "topic" : "feed" })),
    page: HOME,
    open: `${BIN} feed list --tab <id>`,
    command: `${BIN} feed tabs`,
  }),
);

const [hide, unhide] = defineSwitch(api, {
  on: "feed hide",
  off: "feed unhide",
  state: "hidden",
  summaries: ["Hide a note from your feed (the page's 'Hide note')", "Take the hiding of a note back"],
  positional: NOTE,
  example: "c-419520417",
  notes: ["Substack shows nowhere whether a note is hidden, so its answer is all there is to go by"],
  operations: ["feed-hide", "feed-unhide"],
  noDiff: `Substack shows nowhere whether a note is hidden: \`${BIN} feed\` no longer lists it`,
  read: async (given) => {
    const { id, comment } = await loadNote(given);
    return { target: noteName(comment), now: undefined, ref: `c-${id}`, check: `${BIN} note view c-${id}`, input: { path: { id }, body: { tabId: "for-you", surface: "feed" } } };
  },
});

const feed: Group = { name: "feed", summary: "The home feed and its tabs", subcommands: { list, tabs: showTabs, hide, unhide }, fallback: "list" };
export default feed;
