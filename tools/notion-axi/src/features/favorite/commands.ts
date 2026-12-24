import { defineWrite, flagBool, flagString, list, str, usage, type Command, type Dict, type Group, type Parsed } from "axi-site-kit";
import { link, short } from "../../ids.ts";
import { resolve } from "../../target.ts";
import { toolAnswer } from "../../tools.ts";
import listGroup from "../list/commands.ts";
import { api } from "./api.ts";

const BIN = "notion-axi";
const NO_DIFF = `the favorites are a list of their own: \`${BIN} list favorites\` shows it`;

type Page = { id: string; title?: string };
const PAGES = { name: "page", desc: "Pages or databases: ids, links or exact titles", required: true, variadic: true } as const;
const all = (parsed: Parsed): Promise<Page[]> => Promise.all(parsed.positionals.map((one) => resolve(one)));
const said = (pages: Page[]): string => pages.map((page) => (page.title ? `'${page.title}' ${short(page.id)}` : short(page.id))).join(", ");
const urls = (pages: Page[]): string[] => pages.map((page) => link(page.id));

const PLACE = [
  { name: "first", type: "boolean", desc: "On top" },
  { name: "last", type: "boolean", desc: "At the end" },
  { name: "after", type: "string", value: "<page>", desc: "Right below this favorite" },
] as const;

async function place(parsed: Parsed): Promise<{ position?: Dict; words: string }> {
  const after = flagString(parsed, "after");
  if (Number(flagBool(parsed, "first")) + Number(flagBool(parsed, "last")) + Number(after !== undefined) > 1) usage("--first, --last and --after: one of them");
  if (after) {
    const page = await resolve(after);
    return { position: { type: "after_page", page_url: link(page.id) }, words: `below ${said([page])}` };
  }
  if (flagBool(parsed, "last")) return { position: { type: "end" }, words: "at the end" };
  if (flagBool(parsed, "first")) return { position: { type: "start" }, words: "on top" };
  return { words: "" };
}

/** The answer repeats what is so now; a page it does not name was not taken. */
const after = (answer: unknown): Record<string, string> => {
  const held = toolAnswer(answer);
  const pages = list(held.page_urls).map((url) => /[0-9a-f]{32}/.exec(str(url))?.[0] ?? str(url)).join(", ");
  return held.favorited === undefined ? {} : { [held.favorited ? "favorite" : "no_favorite"]: pages };
};

const put = (path: string, summary: string, needsPlace: boolean): Command =>
  defineWrite(api, {
    noDiff: NO_DIFF,
    spec: {
      path,
      summary,
      positionals: [PAGES],
      flags: [...PLACE],
      examples: needsPlace ? [`${BIN} favorite move <id> --first`, `${BIN} favorite move <id> <id> --after <id>`] : [`${BIN} favorite add "Projects"`, `${BIN} favorite add <id> <id> --last`],
    },
    plan: async (parsed) => {
      const [pages, { position, words }] = await Promise.all([all(parsed), place(parsed)]);
      if (needsPlace && !position) usage("say where to: --first, --last or --after <page>");
      return {
        target: "the favorites of this account",
        effect: `${said(pages)} ${needsPlace ? "to be moved" : "to be among the favorites"} ${words || "on top; what is one already stays where it is"}`,
        operation: "mcp-favorites",
        input: { body: { page_urls: urls(pages), favorited: true, ...(position ? { position } : {}) } },
        done: `${needsPlace ? "moved" : "added"} ${said(pages)}${words ? ` ${words}` : ""}`,
        sets: { favorite: pages.map((page) => short(page.id)).join(", ") },
        after,
        check: `${BIN} list favorites`,
      };
    },
  });

const remove = defineWrite(api, {
  noDiff: NO_DIFF,
  spec: { path: "favorite remove", summary: "Take pages out of the favorites", positionals: [PAGES], examples: [`${BIN} favorite remove "Projects"`] },
  plan: async (parsed) => {
    const pages = await all(parsed);
    return {
      target: "the favorites of this account",
      effect: `${said(pages)} to be taken out of the favorites`,
      operation: "mcp-favorites",
      input: { body: { page_urls: urls(pages), favorited: false } },
      done: `took out ${said(pages)}`,
      sets: { no_favorite: pages.map((page) => short(page.id)).join(", ") },
      after,
      check: `${BIN} list favorites`,
    };
  },
});

const favorites = (listGroup.subcommands.favorites as Command);

const favorite: Group = {
  name: "favorite",
  summary: "Put pages among the favorites, take them out, order them",
  kind: "write",
  fallback: "list",
  subcommands: {
    list: { spec: { ...favorites.spec, path: "favorite list", kind: "read", examples: [`${BIN} favorite`] }, run: favorites.run },
    add: put("favorite add", "Make pages favorites, on top of the list or where you say", false),
    move: put("favorite move", "Move favorites, in the order you name them", true),
    remove,
  },
};

export default favorite;
