import { at, defineWrite, dict, dicts, flagBool, flagInt, flagString, head, isDict, list, str, truncate, usage, view, type Command, type CommandSpec, type Dict, type Group, type Output, type Parsed, type State } from "axi-site-kit";
import { link, parseRef, short } from "../../ids.ts";
import { wordsGiven, resolve } from "../../target.ts";
import { callTool, toolAnswer } from "../../tools.ts";
import { flat } from "../search/places.ts";
import { api } from "./api.ts";
import { same } from "../../names.ts";

const BIN = "notion-axi";
const PAGE = "https://app.notion.com/";

interface Tab extends Dict {
  id?: string;
  name: string;
  shortcuts: unknown[];
  sections: unknown[];
}

const read = (): Promise<Dict> => callTool("mcp-sidebar");
const tabsOf = (answer: Dict): Tab[] => dicts(at(answer, "config.tabs")).map((tab) => ({ ...tab, name: str(tab.name), shortcuts: list(tab.shortcuts), sections: list(tab.sections) }) as Tab);

/** A shortcut or a section in one word, the way the commands take it, with its settings behind it. */
export function wordOf(item: unknown): string {
  if (!isDict(item)) return str(item);
  const { type, id: _, ...rest } = item;
  const url = str(rest.pageUrl, str(rest.viewUrl, str(rest.teamspaceUrl, str(rest.dataSourceUrl))));
  const main = type === "page_link" ? short(parseRef(url)?.id ?? url) : type === "database_view" ? `view://${/(?:view:\/\/|[?&]v=)([0-9a-f-]+)/i.exec(url)?.[1] ?? url}` : type === "teamspace" ? url : type === "agent" ? `agent:${str(rest.workflowId)}` : type === "chat_thread" ? `chat:${str(rest.threadId)}` : type === "settings" && rest.panel ? `settings:${str(rest.panel)}` : str(type);
  const more = [rest.customName ?? rest.label ?? "", type === "new_page" && url ? `in ${short(parseRef(url)?.id ?? url)}` : "", rest.itemLimit ? `${String(rest.itemLimit)} rows` : "", rest.openIn ?? ""].map(String).filter(Boolean);
  return more.length ? `${main} (${more.join(", ")})` : main;
}

/** The whole sidebar as a state: what a change did is what differs in it. */
const stateOf = (tabs: Tab[]): State =>
  Object.fromEntries([["tabs", tabs.map((tab) => tab.name).join(", ")], ...tabs.map((tab, i) => [`${tab.name}${tabs.findIndex((one) => one.name === tab.name) < i ? ` ${i + 1}` : ""}`, `icon ${str(tab.icon, "-")}${tab.isIconOutlined === false ? " solid" : ""}; shortcuts: ${tab.shortcuts.map(wordOf).join(", ") || "none"}; sections: ${tab.sections.map(wordOf).join(", ") || "none"}`])]);

const show: Command = {
  spec: { path: "sidebar show", summary: "The tabs of the sidebar with their shortcuts and sections", flags: [{ name: "raw", type: "boolean", desc: "As the JSON that `sidebar set --config` takes" }], examples: [`${BIN} sidebar`, `${BIN} sidebar show --raw --json`], screen: { none: "it is a setting" } },
  run: async (parsed) => {
    const tabs = tabsOf(await read());
    if (flagBool(parsed, "raw")) return { tabs } as Output;
    return { ...head(view("tabs of the sidebar", "from left to right"), { page: PAGE }), tabs_of_sidebar: tabs.map((tab, i) => ({ n: i + 1, name: tab.name, icon: `${str(tab.icon)}${tab.isIconOutlined === false ? " solid" : ""}`, shortcuts: tab.shortcuts.map(wordOf).join(", "), sections: tab.sections.map(wordOf).join(", ") })), help: [`What can be added: \`${BIN} sidebar catalog\``, `Change it: \`${BIN} sidebar section add favorites --tab <name>\``] };
  },
};

const catalog: Command = {
  spec: { path: "sidebar catalog", summary: "The shortcuts and sections a tab can have", examples: [`${BIN} sidebar catalog`], screen: { none: "it describes a setting" } },
  run: async () => {
    const answer = await read();
    const rows = (key: string): Dict[] => dicts(answer[key]).map((one) => ({ id: str(one.id), what: truncate(flat(str(one.description)).split(/\. /)[0] as string, 80).text.replace(/\.$/, "") }));
    return { ...head(view("what a tab of the sidebar can have"), { page: PAGE }), shortcuts: rows("shortcutCatalog"), sections: rows("sectionCatalog"), help: ["A page, a view (view://<id>), teamspace://<id>, agent:<id>, chat:<id> and settings:<panel> are taken as they are"] } as Output;
  },
};

/** One tab by its name, number or id. */
function tabAt(tabs: Tab[], text: string | undefined): number {
  if (text === undefined) return 0;
  const named = tabs.flatMap((tab, i) => (tab.id === text || same(tab.name, text) ? [i] : []));
  if (named.length === 1) return named[0] as number;
  const n = /^\d+$/.test(text.trim()) ? Number(text) - 1 : -1;
  if (!named.length && n >= 0 && n < tabs.length) return n;
  return usage(named.length ? `${named.length} tabs are called '${text}'` : `no tab is called '${text}'`, tabs.map((tab, i) => `${i + 1}  ${tab.name}`));
}

const json = (text: string): unknown => {
  try {
    return JSON.parse(text);
  } catch (error) {
    return usage(`this is no JSON: ${(error as Error).message}`);
  }
};

const options = (parsed: Parsed, names: Record<string, string>): Dict =>
  Object.fromEntries(Object.entries(names).flatMap(([flag, key]) => {
    const value = parsed.flags[flag];
    return value === undefined || value === false ? [] : [[key, value]];
  }));

const OPEN_IN = { name: "open-in", type: "string", value: "<way>", choices: ["side_peek", "center_peek", "full_page"], desc: "How its pages open" } as const;
const TEMPLATE = { name: "template", type: "string", value: "<page|empty>", desc: "The template its New button uses" } as const;

async function template(parsed: Parsed): Promise<Dict> {
  const given = flagString(parsed, "template");
  return given ? { templateUrl: given === "empty" ? given : link((await resolve(given)).id) } : {};
}

/** A section from the word on the command line. */
async function sectionOf(word: string, parsed: Parsed): Promise<unknown> {
  if (word.startsWith("{")) return json(word);
  const limit = flagInt(parsed, "rows");
  const ref = parseRef(word);
  if (/^teamspace:\/\//.test(word)) return { type: "teamspace", teamspaceUrl: word };
  if (ref?.scheme === "view" || ref?.view) return { type: "database_view", viewUrl: `view://${ref.view ?? ref.id}`, ...options(parsed, { rows: "itemLimit", name: "customName", "open-in": "openIn", "hide-icons": "hidePageIcon" }), ...(await template(parsed)) };
  if (ref) return usage("a section shows a view of a database, not the database", ["Give the view: view://<id>, or its link with ?v="]);
  return limit === undefined ? word : { type: word, itemLimit: limit };
}

/** A shortcut from the word on the command line. */
async function shortcutOf(word: string, parsed: Parsed): Promise<unknown> {
  if (word.startsWith("{")) return json(word);
  const [, kind, rest = ""] = /^(agent|chat|settings):(.+)$/.exec(word) ?? [];
  if (kind === "agent") return { type: "agent", workflowId: parseRef(rest)?.id ?? rest };
  if (kind === "chat") return { type: "chat_thread", threadId: parseRef(rest)?.id ?? rest };
  if (kind === "settings") return { type: "settings", panel: rest };
  const into = flagString(parsed, "in");
  if (word === "new_page" && (into || ["name", "icon", "open-in", "template", "view"].some((name) => parsed.flags[name] !== undefined))) {
    const ref = into ? await resolve(into) : undefined;
    return { type: "new_page", ...(ref ? (ref.scheme === "collection" ? { dataSourceUrl: `collection://${ref.id}` } : { pageUrl: link(ref.id) }) : {}), ...options(parsed, { name: "label", icon: "icon", "open-in": "openIn" }), ...(flagString(parsed, "view") ? { viewId: parseRef(flagString(parsed, "view") as string)?.id } : {}), ...(await template(parsed)) };
  }
  if (["chat_dashboard", "files", "settings"].includes(word)) return { type: word };
  if (/^[a-z]+(_[a-z]+)*$/.test(word) && !parseRef(word)) return word;
  const ref = await resolve(word);
  return { type: "page_link", pageUrl: link(ref.id), ...(ref.view ?? flagString(parsed, "view") ? { viewId: ref.view ?? parseRef(flagString(parsed, "view") as string)?.id } : {}), ...options(parsed, { "open-in": "openIn" }) };
}

const insert = <One>(items: One[], one: One, n: number | undefined): One[] => {
  const place = n === undefined ? items.length : Math.max(0, Math.min(n - 1, items.length));
  return [...items.slice(0, place), one, ...items.slice(place)];
};

/** The site takes the whole sidebar at once: read it, change one thing, send it all. */
const change = (spec: Omit<CommandSpec, "examples"> & { examples: string[] }, edit: (tabs: Tab[], parsed: Parsed) => Promise<{ tabs: Tab[]; done: string }>): Command =>
  defineWrite(api, {
    spec,
    plan: async (parsed) => {
      const before = tabsOf(await read());
      const { tabs, done } = await edit(structuredClone(before), parsed);
      if (!tabs.length) usage("the sidebar needs one tab at least");
      const [was, will] = [stateOf(before), stateOf(tabs)];
      return {
        target: "the sidebar of this account",
        effect: done,
        operation: "mcp-sidebar-set",
        input: { body: { tabs } },
        done,
        first: was,
        sets: Object.fromEntries(Object.entries(will).filter(([key, value]) => was[key] !== value)),
        after: (answer) => {
          const now = tabsOf(toolAnswer(answer));
          return now.length ? stateOf(now) : undefined;
        },
        read: async () => stateOf(tabsOf(await read())),
        noop: (state) => (Object.keys(will).length === Object.keys(state).length && Object.entries(will).every(([key, value]) => state[key] === value) ? "the sidebar is so already" : undefined),
        check: `${BIN} sidebar`,
      };
    },
  });

const TO = { name: "to", type: "int", value: "<n>", desc: "Its place, counted from 1 (default: the end)" } as const;
const IN_TAB = { name: "tab", type: "string", value: "<name|n>", desc: "The tab (default: the first)" } as const;
const words = (text: string | undefined): string[] => (text ?? "").split(",").map((one) => one.trim()).filter(Boolean);
const oneOf = (action: string, all: string[]): void => void (all.includes(action) || usage(`'${action}' is no action here`, [`They are: ${all.join(", ")}`]));

const tab = change(
  {
    path: "sidebar tab",
    summary: "Add, rename, edit, move or remove a tab of the sidebar",
    positionals: [
      { name: "action", desc: "add, rename, edit, move or remove", required: true },
      { name: "tab", desc: "The tab: its name or number; for `add` the name of the new one", required: true },
      { name: "name", desc: "With `rename`: the new name" },
    ],
    flags: [
      { name: "icon", type: "string", value: "<name>", desc: "home, checkmark-square, calendar, book, briefcase, people, inbox, folder, rocket, chart-line, ..." },
      { name: "solid", type: "boolean", desc: "A filled icon" },
      { name: "outlined", type: "boolean", desc: "An icon of lines" },
      { name: "sections", type: "string", value: "<a,b>", desc: "Its sections, in this order, in place of those it has" },
      { name: "shortcuts", type: "string", value: "<a,b>", desc: "Its shortcuts, in this order, in place of those it has" },
      TO,
    ],
    examples: [`${BIN} sidebar tab add Work --icon briefcase --sections favorites,private --shortcuts new_page,library`, `${BIN} sidebar tab rename Work Job`, `${BIN} sidebar tab move Work --to 1`, `${BIN} sidebar tab remove Work`],
  },
  async (tabs, parsed) => {
    const [action, which, name] = parsed.positionals as [string, string, string | undefined];
    oneOf(action, ["add", "rename", "edit", "move", "remove"]);
    // --icon is the one of the tab, not of a shortcut in its list.
    const plain: Parsed = { ...parsed, flags: {} };
    const set = async (one: Tab): Promise<Tab> => ({
      ...one,
      ...options(parsed, { icon: "icon" }),
      ...(flagBool(parsed, "solid") ? { isIconOutlined: false } : flagBool(parsed, "outlined") ? { isIconOutlined: true } : {}),
      ...(flagString(parsed, "sections") !== undefined ? { sections: await Promise.all(words(flagString(parsed, "sections")).map((word) => one.sections.find((held) => wordOf(held) === word) ?? sectionOf(word, plain))) } : {}),
      ...(flagString(parsed, "shortcuts") !== undefined ? { shortcuts: await Promise.all(words(flagString(parsed, "shortcuts")).map((word) => one.shortcuts.find((held) => wordOf(held) === word) ?? shortcutOf(word, plain))) } : {}),
    });
    const to = flagInt(parsed, "to");
    if (action === "add") return { tabs: insert(tabs, await set({ name: which, shortcuts: [], sections: [] }), to), done: `added the tab '${which}'` };
    const i = tabAt(tabs, which);
    const one = tabs[i] as Tab;
    const others = tabs.filter((_, at) => at !== i);
    if (action === "remove") return { tabs: others, done: `removed the tab '${one.name}'` };
    if (action === "move") return { tabs: insert(others, one, to), done: `moved the tab '${one.name}' to ${to ?? "the end"}` };
    if (action === "rename" && !name) usage("say the new name", [`${BIN} sidebar tab rename '${one.name}' <name>`]);
    const next = await set({ ...one, ...(name ? { name } : {}) });
    return { tabs: to === undefined ? tabs.map((held, at) => (at === i ? next : held)) : insert(others, next, to), done: action === "rename" ? `renamed the tab '${one.name}' to '${name}'` : `changed the tab '${one.name}'` };
  },
);

const part = (what: "section" | "shortcut", spec: { summary: string; word: string; flags: NonNullable<CommandSpec["flags"]>; examples: string[] }): Command =>
  change(
    {
      path: `sidebar ${what}`,
      summary: spec.summary,
      positionals: [
        { name: "action", desc: "add, edit, move or remove", required: true },
        { name: what, desc: spec.word, required: true },
      ],
      flags: [IN_TAB, TO, ...spec.flags],
      examples: spec.examples,
    },
    async (tabs, parsed) => {
      const [action, word] = parsed.positionals as [string, string];
      oneOf(action, ["add", "edit", "move", "remove"]);
      const key = `${what}s` as "sections" | "shortcuts";
      const i = tabAt(tabs, flagString(parsed, "tab"));
      const one = tabs[i] as Tab;
      const make = what === "section" ? sectionOf : shortcutOf;
      const to = flagInt(parsed, "to");
      let items = one[key];
      if (action === "add") {
        const made = await make(word, parsed);
        // A tab shows a thing once: naming it again moves it, or changes nothing.
        const held = items.findIndex((one) => wordOf(one) === wordOf(made));
        items = held < 0 ? insert(items, made, to) : to === undefined ? items : insert(items.filter((_, n) => n !== held), items[held], to);
      }
      else {
        const wanted = parseRef(word)?.view ?? parseRef(word)?.id;
        const low = word.toLowerCase();
        const at = items.findIndex((held) => {
          const said = wordOf(held).toLowerCase();
          return (isDict(held) && str(held.id).toLowerCase() === low) || said === low || said.replace(/ \(.*/, "") === low || said.includes(`(${low}`) || (wanted !== undefined && JSON.stringify(held).replace(/-/g, "").includes(short(wanted)));
        });
        if (at < 0) usage(`the tab '${one.name}' has no ${what} '${word}'`, [`It has: ${items.map(wordOf).join(", ") || "none"}`]);
        const held = items[at];
        const others = items.filter((_, n) => n !== at);
        if (action === "remove") items = others;
        else if (action === "move") items = insert(others, held, to);
        else {
          const made = await make(isDict(held) && str(held.type) !== "new_page" ? wordOf(held).replace(/ \(.*/, "") : isDict(held) ? str(held.type) : str(held), parsed);
          const next = isDict(held) && isDict(made) ? { ...held, ...made } : made;
          items = to === undefined ? items.map((old, n) => (n === at ? next : old)) : insert(others, next, to);
        }
      }
      return { tabs: tabs.map((held, n) => (n === i ? { ...one, [key]: items } : held)), done: `${{ add: "added", edit: "changed", move: "moved", remove: "removed" }[action as "add"]} the ${what} '${word}' in the tab '${one.name}'` };
    },
  );

const section = part("section", {
  summary: "Add, change, move or remove (hide) a section of a tab",
  word: "A name of `sidebar catalog`, a view of a database (view://<id> or its link), teamspace://<id>, or JSON",
  flags: [{ name: "rows", type: "int", value: "<n>", desc: "How many rows it shows" }, { name: "name", type: "string", value: "<text>", desc: "For a view: the name it has here" }, OPEN_IN, TEMPLATE, { name: "hide-icons", type: "boolean", desc: "For a view: without the icons of its pages" }],
  examples: [`${BIN} sidebar section add favorites`, `${BIN} sidebar section add view://<id> --tab Work --rows 10 --name "Open tasks"`, `${BIN} sidebar section move private --to 1`, `${BIN} sidebar section remove shared --tab Home`],
});

const shortcut = part("shortcut", {
  summary: "Add, change, move or remove a shortcut on top of a tab",
  word: "A name of `sidebar catalog`, a page or database, agent:<id>, chat:<id>, settings:<panel>, or JSON",
  flags: [
    { name: "in", type: "string", value: "<page|collection://id>", desc: "For new_page: where the new page goes" },
    { name: "name", type: "string", value: "<text>", desc: "For new_page: its label" },
    { name: "icon", type: "string", value: "<icon>", desc: "For new_page: an icon name or an emoji" },
    { name: "view", type: "string", value: "<id>", desc: "The view of the database it opens or fills" },
    OPEN_IN,
    TEMPLATE,
  ],
  examples: [`${BIN} sidebar shortcut add library`, `${BIN} sidebar shortcut add "Projects" --to 1`, `${BIN} sidebar shortcut add new_page --in collection://<id> --name "New task"`],
});

const set = change(
  {
    path: "sidebar set",
    summary: "Replace the whole sidebar by JSON",
    flags: [
      { name: "config", type: "string", value: "<json>", desc: "The tabs, as `sidebar show --raw --json` prints them; what is missing goes" },
      { name: "file", type: "string", value: "<path|->", desc: "The same from a file or stdin" },
    ],
    needs: ["config"],
    examples: [`${BIN} sidebar set --config '[{"name":"Home","icon":"home","shortcuts":["new_page"],"sections":["favorites","private"]}]'`],
  },
  async (_, parsed) => {
    const given = json((await wordsGiven(parsed, "config")) ?? usage("give the tabs with --config <json> or --file <path>"));
    const tabs = Array.isArray(given) ? given : list(at(given, "config.tabs") ?? dict(given).tabs);
    if (!tabs.length) usage("this JSON has no tabs", [`\`${BIN} sidebar show --raw --json\` prints the form`]);
    return { tabs: dicts(tabs).map((one) => ({ ...one, name: str(one.name), shortcuts: list(one.shortcuts), sections: list(one.sections) }) as Tab), done: "replaced the sidebar" };
  },
);

const sidebar: Group = {
  name: "sidebar",
  summary: "Read and change the tabs, sections and shortcuts of the sidebar",
  kind: "write",
  fallback: "show",
  subcommands: { show: { ...show, spec: { ...show.spec, kind: "read" } }, catalog: { ...catalog, spec: { ...catalog.spec, kind: "read" } }, tab, section, shortcut, set },
};

export default sidebar;
