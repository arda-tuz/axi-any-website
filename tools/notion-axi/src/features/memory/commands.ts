import { cursorFlags, cursorPaging, cursorView, defineWrite, dict, dicts, fail, flagBool, flagString, head, list as listOf, listView, moves, plural, str, truncate, usage, view, fullHint, type Command, type Dict, type Group, type Output, type State, type WriteStep } from "axi-site-kit";
import { link, parseRef, short } from "../../ids.ts";
import { needRecord, plain, readRecords, time, titleOf } from "../../records.ts";
import { contentOf } from "../../target.ts";
import { callTool, section, toolAnswer } from "../../tools.ts";
import { treeOf, wordsOf } from "../block/tree.ts";
import { toMarkdown } from "../block/inline.ts";
import { api } from "./api.ts";

const BIN = "notion-axi";
const TYPES = ["Profile", "Preference", "Work", "People", "Notes"];
const MEMORY = { name: "memory", desc: "Its id or link, as `memory` prints it", required: true } as const;

const memoryId = (text: string): string => (parseRef(text) ?? usage(`'${text}' is not the id of a memory`, [`Run \`${BIN} memory\` or \`${BIN} memory search "<words>"\` for the ids`])).id;
const typeOf = (given: string | undefined): string | undefined => given && (TYPES.find((one) => one.toLowerCase() === given.toLowerCase()) ?? usage(`'${given}' is no type of a memory`, [`They are: ${TYPES.join(", ")}`]));
const TEXT = [
  { name: "text", type: "string" as const, value: "<markdown>", desc: "More about it, as Markdown" },
  { name: "file", type: "string" as const, value: "<path|->", desc: "The same in a file, or stdin" },
];

/** Where the memories are: the About page and the database. An account that never saved one has neither. */
async function home(): Promise<{ about: string; source: string; url: string; text: string } | undefined> {
  const said = await callTool("mcp-fetch", { id: "memory" });
  const text = str(said.text);
  const source = /collection:\/\/([0-9a-f-]{36})/.exec(text)?.[1];
  const about = /<page url="([^"]+)"/.exec(text)?.[1];
  return source && about ? { about: (parseRef(about) as { id: string }).id, source, url: str(said.url), text } : undefined;
}

/** What each page says below its title, in one request for all of them. */
async function textsOf(pages: Array<Dict | undefined>): Promise<string[]> {
  const ids = pages.map((page) => listOf(page?.content).map((id) => str(id)));
  const all = ids.flat();
  const blocks = all.length ? await readRecords(all.map((id) => ({ table: "block" as const, id }))) : [];
  const text = new Map(all.map((id, i) => [id, toMarkdown(dict(blocks[i]?.properties).title)]));
  return ids.map((mine) => mine.map((id) => text.get(id)).filter(Boolean).join("\n"));
}

const list: Command = {
  spec: {
    path: "memory list",
    summary: "What Notion remembers about you for your agents, last changed first",
    flags: [{ name: "type", type: "string", value: TYPES.join("|"), desc: "Only memories of this type" }, { name: "full", type: "boolean", desc: "Whole texts" }, ...cursorFlags(30)],
    examples: [`${BIN} memory`, `${BIN} memory list --type Preference`],
    screen: "list",
  },
  run: async (parsed) => {
    const { limit, after } = cursorPaging(parsed, 100);
    const type = typeOf(flagString(parsed, "type"));
    const full = flagBool(parsed, "full");
    const where = await home();
    if (!where) return listView({ name: "memories", noun: "memory", nouns: "memories", view: view("memories", "last changed first"), page: "https://app.notion.com", open: `${BIN} memory show <id>`, rows: [], total: 0, offset: 0, emptyScope: "yet", help: [`Save one: \`${BIN} memory add "<what to remember>"\``] });
    const answer = dict(await api.call("rest-memories", { path: { id: where.source }, body: { page_size: limit, ...(after ? { start_cursor: after } : {}), sorts: [{ timestamp: "last_edited_time", direction: "descending" }], ...(type ? { filter: { property: "Type", select: { equals: type } } } : {}) } }));
    const ids = dicts(answer.results).map((one) => str(one.id));
    const pages = ids.length ? await readRecords(ids.map((id) => ({ table: "block" as const, id }))) : [];
    const texts = await textsOf(pages);
    let longest = 0;
    const rows = pages.map((page, i) => {
      const text = truncate(texts[i] ?? "", full ? Infinity : 300);
      if (text.truncated) longest = Math.max(longest, text.total);
      return { id: short(ids[i] as string), type: plain(dict(page?.properties).type), memory: titleOf(page), text: text.text, changed: time(page?.last_edited_time) };
    });
    return cursorView({ name: "memories", noun: "memory", nouns: "memories", view: view(`memories${type ? ` of the type ${type}` : ""}`, "last changed first"), page: where.url, open: `${BIN} memory show <id>`, rows, after, next: answer.has_more ? str(answer.next_cursor) : undefined, moreCommand: `${BIN} memory list${type ? ` --type ${type}` : ""}${limit !== 30 ? ` --limit ${limit}` : ""}`, help: longest ? [fullHint(`${BIN} memory list --full`, "text", longest)] : [] });
  },
};

const search: Command = {
  spec: { path: "memory search", summary: "The memories that fit some words", positionals: [{ name: "words", desc: "What to look for", required: true, variadic: true }], flags: [{ name: "limit", type: "int", value: "<1-50>", desc: "At most this many; default 10" }], examples: [`${BIN} memory search "favourite tea"`], screen: "list" },
  run: async (parsed) => {
    const query = parsed.positionals.join(" ");
    const limit = Math.min(Math.max(Number(parsed.flags.limit ?? 10), 1), 50);
    const rows = dicts((await callTool("mcp-memory-search", { query, limit })).results).map((one) => ({ id: short(str(one.id)), memory: str(one.title), text: str(one.snippet).replace(/\*\*/g, "") }));
    return listView({ name: "memories", noun: "memory", nouns: "memories", view: view(`memories for '${query}'`, "best first"), page: "https://app.notion.com", open: `${BIN} memory show <id>`, rows, total: rows.length, offset: 0, emptyScope: `for '${query}'`, help: rows.length ? [] : ["A memory is found about a minute after it was saved", `All of them: \`${BIN} memory\``] });
  },
};

const show: Command = {
  spec: { path: "memory show", summary: "One memory whole", positionals: [MEMORY], examples: [`${BIN} memory show <memory>`], screen: "item" },
  run: async (parsed) => {
    const id = memoryId(parsed.positionals[0] as string);
    const tree = await treeOf(id);
    return {
      ...head(view(`the memory '${titleOf(tree.root)}'`), { page: link(id) }),
      memory: { id: short(id), memory: titleOf(tree.root), type: plain(dict(tree.root.properties).type), changed: time(tree.root.last_edited_time) },
      text: tree.nodes.map((node) => wordsOf(node, toMarkdown)).join("\n"),
      ...moves([{ action: "change it", command: `${BIN} memory set ${short(id)} --text "<markdown>"` }, { action: "forget it", command: `${BIN} memory forget ${short(id)}` }]),
    } as Output;
  },
};

const add = defineWrite(api, {
  spec: { path: "memory add", summary: "Save a memory, which every agent that works with your Notion can read", positionals: [{ name: "memory", desc: "The memory in one line", required: true }], flags: [...TEXT, { name: "type", type: "string", value: TYPES.join("|"), desc: "What it is about; default Notes" }], examples: [`${BIN} memory add "Prefers short mails" --type Preference`] },
  noDiff: "a new memory has no state before it: `notion-axi memory` lists it",
  plan: async (parsed) => {
    const memory = parsed.positionals[0] as string;
    const text = await contentOf(parsed);
    const type = typeOf(flagString(parsed, "type")) ?? "Notes";
    return {
      target: "your memories",
      effect: `remember (${type}): ${truncate(memory, 200).text}`,
      operation: "mcp-memory-add",
      input: { body: { parent: "memory", pages: [{ properties: { title: memory, Type: type }, ...(text ? { content: text } : {}) }] } },
      after: (answer) => {
        const id = str(dicts(toolAnswer(answer).pages)[0]?.id);
        return id ? { id: short(id), memory, type, page: link(id) } : undefined;
      },
      whole: true,
      done: "saved the memory",
    };
  },
});

const stateOf = async (id: string): Promise<State> => {
  const page = await needRecord("block", id, "memory");
  return { memory: titleOf(page), type: plain(dict(page.properties).type), text: (await textsOf([page]))[0] ?? "" };
};

const set = defineWrite(api, {
  spec: { path: "memory set", summary: "Change a memory: its line, its text, its type", positionals: [MEMORY], flags: [{ name: "memory", type: "string", value: "<words>", desc: "The memory in one line" }, ...TEXT, { name: "type", type: "string", value: TYPES.join("|"), desc: "What it is about" }], examples: [`${BIN} memory set <memory> --memory "Prefers long mails"`] },
  plan: async (parsed) => {
    const id = memoryId(parsed.positionals[0] as string);
    const [memory, type, text] = [flagString(parsed, "memory"), typeOf(flagString(parsed, "type")), await contentOf(parsed)];
    if (!memory && !type && text === undefined) usage("say what to change", ["--memory <words>, --text <markdown>, --file <path>, --type <type>"]);
    const steps: WriteStep[] = [];
    if (memory || type) steps.push({ says: "change its line or type", operation: "mcp-memory-change", input: { body: { page_id: id, command: "update_properties", properties: { ...(memory ? { Title: memory } : {}), ...(type ? { Type: type } : {}) } } } });
    if (text !== undefined) steps.push({ says: "write its text", operation: "mcp-memory-change", input: { body: { page_id: id, command: "replace_content", new_str: text } } });
    return {
      target: `the memory ${link(id)}`,
      effect: [memory && `becomes '${truncate(memory, 200).text}'`, type && `type ${type}`, text !== undefined && `text: ${truncate(text, 200).text}`].filter(Boolean).join("; "),
      steps,
      read: () => stateOf(id),
      done: "changed the memory",
    };
  },
});

const forget = defineWrite(api, {
  spec: { path: "memory forget", summary: "Forget memories: they go to the trash, and agents no longer find them", positionals: [{ ...MEMORY, variadic: true }], examples: [`${BIN} memory forget <memory>`] },
  plan: async (parsed) => {
    const ids = parsed.positionals.map(memoryId);
    return {
      target: ids.map((id) => `the memory ${link(id)}`).join(", "),
      effect: "forget (to the trash)",
      steps: ids.map((id) => ({ says: `forget ${short(id)}`, operation: "rest-page-update", input: { path: { id }, body: { in_trash: true } } })),
      sets: Object.fromEntries(ids.map((id) => [short(id), "in the trash"])),
      read: async () => Object.fromEntries((await readRecords(ids.map((id) => ({ table: "block" as const, id })))).map((page, i) => [short(ids[i] as string), page === undefined || page.alive === false ? "in the trash" : "there"])),
      done: `forgot ${plural(ids.length, "memory", "memories")}`,
    };
  },
});

const about: Command = {
  spec: { path: "memory about", summary: "The About page: the summary of you that agents read first", examples: [`${BIN} memory about`], screen: "item" },
  run: async () => {
    const where = (await home()) ?? fail("NOT_FOUND", "there is no About page yet: Notion makes it with the first memory", [`Save one: \`${BIN} memory add "<what to remember>"\``]);
    return { ...head(view("the About page of your memories"), { page: link(where.about) }), text: section(where.text, "content"), ...moves([{ action: "write it anew", command: `${BIN} memory about-set --text "<markdown>"` }]) } as Output;
  },
};

const aboutSet = defineWrite(api, {
  spec: { path: "memory about-set", summary: "Write the About page anew", flags: TEXT, needs: ["text"], examples: [`${BIN} memory about-set --file about.md`] },
  plan: async (parsed) => {
    const text = (await contentOf(parsed)) ?? usage("the About page needs its text", ["Give --text <markdown> or --file <path>"]);
    const where = (await home()) ?? fail("NOT_FOUND", "there is no About page yet: Notion makes it with the first memory", [`Save one: \`${BIN} memory add "<what to remember>"\``]);
    return {
      target: `the About page ${link(where.about)}`,
      effect: `its text becomes: ${truncate(text, 200).text}`,
      operation: "mcp-memory-change",
      input: { body: { page_id: where.about, command: "replace_content", new_str: text } },
      read: async () => ({ text: section((await home())?.text ?? "", "content") }),
      first: { text: section(where.text, "content") },
      done: "wrote the About page",
    };
  },
});

const memory: Group = {
  name: "memory",
  summary: "Notion's memory of you: list, search, save, change and forget memories, and the About page",
  subcommands: { list, search, show, add, set, forget, about, "about-set": aboutSet },
  fallback: "list",
};

export default memory;
