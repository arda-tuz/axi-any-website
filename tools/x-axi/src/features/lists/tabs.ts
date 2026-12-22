import { dict, dicts, fail, str, usage, type Command, type State } from "axi-site-kit";
import { defineChange, wayBack } from "../../change.ts";
import { variables } from "../../graphql.ts";
import { pick } from "../../names.ts";
import { site } from "../../site.ts";
import { tabOf, type Tab } from "../../tabs.ts";
import { api } from "./api.ts";
import { allMine, findList, noList } from "./one.ts";

/** The pinned tabs of Home: lists, topics of X and communities. For you and Following are fixed and never named here. */
const BIN = "x-axi";
const TYPES = { topic: "Tag", list: "List", community: "Community" } as const;

async function readTabs(): Promise<{ pinned: Tab[]; others: Tab[] }> {
  const answer = dict(await api.call("lists-tabs", { body: variables("pinnedTimelinesManagementSheetQuery") }));
  return { pinned: dicts(dict(answer.pinned_timelines).pinned_timelines).map(tabOf), others: dicts(dict(answer.pinnable_timelines).pinnable_timelines).map(tabOf) };
}
const named = (tab: Tab): string => `${tab.name}${tab.kind === "topic" ? (tab.topic && tab.topic !== tab.name ? ` (${tab.topic})` : "") : ` (${tab.topic}, id ${tab.id})`}`;
const same = (a: Tab, b: Tab): boolean => a.kind === b.kind && a.id === b.id;
const place = (pinned: Tab[], tab: Tab): State => {
  const at = pinned.findIndex((one) => same(one, tab));
  return { pinned: at < 0 ? "no" : "yes", place: at < 0 ? "-" : String(at + 1) };
};
/** X answers a refusal with status 200. */
function check(answer: unknown, member: string): undefined {
  const { reason, message } = dict(dict(answer)[member]);
  if (str(reason) || str(message)) fail(site.errorCode, `X changed nothing: ${reason === "MaxPinCapacityExceeded" ? "no more tabs fit on Home, unpin one first" : str(message) || str(reason)}`, [`Run \`${BIN} feed tabs\` for the pinned ones`]);
  return undefined;
}

const TAB = { name: "tab", desc: "The name or id of a list, a topic or a community. A list also by its link", required: true };
/** What may be pinned: a tab X offers, an own or followed list, or any list by its id. */
async function wantedTab(given: string, known: Tab[]): Promise<Tab> {
  const text = given.trim();
  const id = /^(?:.*\/lists\/)?(\d{5,25})(?:$|[/?#])/.exec(text)?.[1];
  const seen = known.find((tab) => tab.id === (id ?? text));
  if (seen) return seen;
  if (id) {
    const list = await findList(id);
    return list ? { kind: "list", id, name: list.name, topic: "a list" } : noList(id);
  }
  const lists: Tab[] = (await allMine()).filter((list) => !known.some((tab) => tab.kind === "list" && tab.id === list.id)).map((list) => ({ kind: "list", id: list.id, name: list.name, topic: "a list" }));
  return pick([...known, ...lists], text, "tab", `${BIN} lists pin --help`);
}

const SHEET = "Home, the button at the end of the row of tabs that opens the list of them";
const pinBack = (on: boolean, tab: string): string => wayBack(`${BIN} lists ${on ? "unpin" : "pin"} ${tab}`, SHEET);
const pinning = (on: boolean): Command =>
  defineChange(api, {
    spec: { path: on ? "lists pin" : "lists unpin", summary: on ? "Pin a list, a topic of X or a community to Home, as a tab" : "Take a pinned tab off Home", positionals: [TAB], notes: ["Only you see your tabs. For you and Following are fixed", ...(on ? ["Topics are X's own: AI, Science, Technology and about 70 more, by their English names"] : []), `Undo: ${pinBack(on, "<tab>")}`], examples: [`${BIN} lists ${on ? "pin" : "unpin"} "Space people"`, `${BIN} lists ${on ? "pin" : "unpin"} Science`] },
    plan: async (parsed) => {
      const { pinned, others } = await readTabs();
      const given = parsed.positionals[0] ?? "";
      const tab = on ? await wantedTab(given, [...pinned, ...others]) : pick(pinned, given, "pinned tab", `${BIN} feed tabs`);
      const is = pinned.some((one) => same(one, tab));
      return {
        target: `the tabs of Home (${pinned.length} pinned)`,
        effect: on ? `pin ${named(tab)}` : `unpin ${named(tab)}`,
        operation: on ? "lists-pin" : "lists-unpin",
        input: { body: variables(on ? "pinButtonMutation" : "unpinButtonMutation", { id: tab.kind === "topic" ? "0" : tab.id, type: TYPES[tab.kind], strId: tab.kind === "topic" ? tab.id : null }) },
        done: `${on ? "pinned" : "unpinned"} ${named(tab)}`,
        first: place(pinned, tab),
        noop: () => (is === on ? `${named(tab)} is ${on ? "pinned already" : "not pinned"}` : undefined),
        after: (answer) => check(answer, on ? "pin_timeline" : "unpin_timeline"),
        read: async () => place((await readTabs()).pinned, tab),
        settle: true,
        check: `${BIN} feed tabs`,
        undo: pinBack(on, JSON.stringify(tab.kind === "topic" ? tab.name : tab.id)),
        help: on ? [] : ["Pinned again it stands last; `lists order` moves it"],
      };
    },
  });
export const pin = pinning(true);
export const unpin = pinning(false);

export const order = defineChange(api, {
  spec: {
    path: "lists order",
    summary: "Change the order of the pinned tabs of Home",
    positionals: [{ name: "tabs", desc: "Names or ids of pinned tabs, the first one first. Those you do not name follow in their order of now", required: true, variadic: true }],
    notes: ["For you and Following always stand first", "X replaces the whole row of tabs, so the command sends every one of them", `Undo: the same command with the order of before, which the output prints; not proven over HTTP. In the page: ${SHEET}`],
    examples: [`${BIN} lists order Science "Space people"`],
  },
  plan: async (parsed) => {
    const { pinned } = await readTabs();
    const first = parsed.positionals.map((given) => pick(pinned, given, "pinned tab", `${BIN} feed tabs`));
    if (new Set(first).size < first.length) usage("a tab is named twice");
    const wanted = [...first, ...pinned.filter((tab) => !first.includes(tab))];
    const row = (tabs: Tab[]): string => tabs.map((tab) => tab.name).join(", ");
    return {
      target: `the tabs of Home (${pinned.length} pinned)`,
      effect: `put them in the order ${row(wanted)}`,
      operation: "lists-order",
      input: { body: variables("pinnedTimelinesManagementSheetUpdateMutation", { pinnedTimelineItems: wanted.map((tab) => ({ id: tab.kind === "topic" ? "0" : tab.id, pinned_timeline_type: TYPES[tab.kind], str_id: tab.kind === "topic" ? tab.id : null })) }) },
      done: "changed the order of the tabs",
      first: { tabs: row(pinned) },
      sets: { tabs: row(wanted) },
      noop: () => (row(pinned) === row(wanted) ? "the tabs stand in this order already" : undefined),
      read: async () => ({ tabs: row((await readTabs()).pinned) }),
      settle: true,
      check: `${BIN} feed tabs`,
      undo: wayBack(`${BIN} lists order ${pinned.map((tab) => JSON.stringify(tab.name)).join(" ")}`, SHEET),
    };
  },
});
