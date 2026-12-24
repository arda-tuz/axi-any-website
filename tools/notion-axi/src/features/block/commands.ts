import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { defineWrite, dict, dicts, fail, flagBool, flagInt, flagList, flagString, fullHint, head, isDict, list as listOf, listView, moves, pagingFlags, paging, place, plural, readStdinText, str, truncate, usage, view, type CallInput, type Command, type Dict, type Group, type Output, type Parsed, type State, type WritePlan, type WriteStep } from "axi-site-kit";
import { link, parseRef, short } from "../../ids.ts";
import { plain, readRecords, record, recordsOf, time, titleOf, transaction, type Change } from "../../records.ts";
import { plain as same } from "../../names.ts";
import { site } from "../../site.ts";
import { contentOf, resolve } from "../../target.ts";
import { currentWorkspace } from "../../workspace.ts";
import { api } from "./api.ts";
import { COLOR_HELP, colorIn, colorOut, kindOf, noteOf, simpleBlocks, textOf, toMarkdown, toOfficial, toRich, typeOf } from "./inline.ts";
import { blockId, columnsOf, insertAt, needBlocks, newBlock, pageOf, setProperties, PLACE_FLAGS, placeOf, spot, spotOf, takeOut, treeOf, wordsOf, type Node, type Tree } from "./tree.ts";

const BIN = "notion-axi";
const BLOCKS = { name: "block", desc: "Ids or links of blocks", required: true, variadic: true } as const;
// Turkish lower case turns the I of an English word into ı, so both count as i.
const yes = (parsed: Parsed, name: string): boolean | undefined => {
  const given = flagString(parsed, name);
  if (given === undefined) return undefined;
  if (/^(yes|true|on|1)$/i.test(given)) return true;
  return /^(no|false|off|0)$/i.test(given) ? false : usage(`--${name} is yes or no, not '${given}'`);
};
const quoted = (text: string): string => `'${text.length > 60 ? `${text.slice(0, 60)}...` : text}'`;
const what = (block: Dict, order?: string[]): string => `${kindOf(block.type)} ${short(str(block.id))}${textOf(block, order) ? ` ${quoted(textOf(block, order))}` : ""}`;
const alive = (one: Dict | undefined): boolean => one !== undefined && one.alive !== false;

/** `--blocks`: JSON as the official API takes it, from the word itself, a file or stdin. */
async function jsonOf(given: string, flag: string): Promise<unknown> {
  const text = given === "-" ? await readStdinText() : given.startsWith("@") ? await readFile(given.slice(1), "utf8").catch(() => fail("IO_ERROR", `could not read ${given.slice(1)}`)) : given;
  try {
    return JSON.parse(text);
  } catch (error) {
    return usage(`--${flag} is not JSON: ${(error as Error).message}`);
  }
}

const list: Command = {
  spec: {
    path: "block list",
    summary: "The blocks of a page, or those inside a block, with id, kind, depth and text (`block <page>` does the same)",
    positionals: [{ name: "page or block", desc: "Id, link or exact title of a page; id or link of a block", required: true }],
    flags: [
      { name: "type", type: "list", value: "<kind,...>", desc: "Only these kinds: to_do, heading_2, image, code, table, ..." },
      { name: "find", type: "string", value: "<text>", desc: "Only blocks that hold this text; capitals do not count" },
      { name: "depth", type: "int", value: "<n>", desc: "How deep to go: 1 is what stands right in the page" },
      { name: "full", type: "boolean", desc: "Whole texts, with their bold, links and so on as Markdown" },
      { name: "raw", type: "boolean", desc: "The first 100 blocks as the official API writes them" },
      ...pagingFlags(100),
    ],
    examples: [`${BIN} block <page>`, `${BIN} block <page> --type to_do`, `${BIN} block <page> --find "budget"`],
    screen: "list",
  },
  run: async (parsed) => {
    const id = await spotOf(parsed);
    if (flagBool(parsed, "raw")) return { ...head(view(`blocks right in ${short(id)}, as the official API writes them`), { page: link(id), open: "nothing: raw JSON" }), answer: await api.call("rest-block-children", { path: { id }, query: { page_size: 100 } }) } as Output;
    const { limit, offset } = paging(parsed);
    const tree = await treeOf(id);
    const kinds = flagList(parsed, "type").map(typeOf);
    const find = flagString(parsed, "find");
    const depth = flagInt(parsed, "depth") ?? Infinity;
    const full = flagBool(parsed, "full");
    const hits = tree.nodes.filter((node) => node.depth <= depth && (!kinds.length || kinds.includes(str(node.block.type))) && (!find || same(wordsOf(node)).includes(same(find))));
    const cut: number[] = [];
    const rows = hits.slice(offset, offset + limit).map((node) => {
      const text = truncate(wordsOf(node, full ? toMarkdown : undefined), full ? Infinity : 160);
      if (text.truncated) cut.push(text.total);
      return { id: short(node.id), depth: node.depth, type: kindOf(node.block.type), text: text.text, note: noteOf(node.block, node.children) };
    });
    const flags = [kinds.length ? `--type ${kinds.map(kindOf).join(",")}` : "", find ? `--find ${JSON.stringify(find)}` : "", depth < Infinity ? `--depth ${depth}` : ""].filter(Boolean).join(" ");
    const name = titleOf(tree.root) === "Untitled" ? `${kindOf(tree.root.type)} ${short(id)}` : `'${titleOf(tree.root)}'`;
    return listView({
      name: "blocks",
      noun: "block",
      view: view(`blocks of ${name}${flags ? ` (${flags})` : ""}`, "in the order of the page"),
      page: tree.root.type === "page" ? link(id) : link(pageOf(tree.root), id),
      open: `${BIN} block get <id>`,
      rows,
      total: hits.length,
      offset,
      limit,
      emptyScope: flags ? `with ${flags} among the ${tree.nodes.length} of ${name}` : `in ${name}`,
      moreCommand: `${BIN} block ${short(id)}${flags ? ` ${flags}` : ""}${limit !== 100 ? ` --limit ${limit}` : ""}`,
      help: cut.length ? [fullHint(`${BIN} block ${short(id)}${flags ? ` ${flags}` : ""} --full`, "text", Math.max(...cut))] : [],
    });
  },
};

const get: Command = {
  spec: {
    path: "block get",
    summary: "One block with its whole text, look, place, what is inside it and its open comments",
    positionals: [{ name: "block", desc: "Its id or link", required: true }],
    flags: [{ name: "raw", type: "boolean", desc: "The block as the official API writes it" }],
    examples: [`${BIN} block get <block>`, `${BIN} block get <block> --raw`],
    screen: "item",
  },
  run: async (parsed) => {
    const id = blockId(parsed.positionals[0] as string);
    if (flagBool(parsed, "raw")) return { ...head(view(`block ${short(id)}, as the official API writes it`), { page: link(id) }), block: await api.call("rest-block", { path: { id } }), ...moves([{ action: "change it", command: `${BIN} block set ${short(id)} --raw '<json>'` }]) } as Output;
    const { root, nodes, map } = await treeOf(id);
    const inside = nodes.filter((node) => node.depth === 1);
    const page = pageOf(root);
    const threads = recordsOf(map, "discussion").filter((one) => one.parent_id === id && one.resolved !== true);
    const state = stateOf(root);
    const todo = root.type === "to_do";
    return {
      ...head(view(`${kindOf(root.type)} ${short(id)}`), { page: page === id ? link(id) : link(page, id) }),
      ...place(site, short(id)),
      ...state,
      ...(noteOf(root, inside.map((node) => node.block)) ? { note: noteOf(root, inside.map((node) => node.block)) } : {}),
      inside_of: root.parent_id === page ? `the page ${short(page)}` : `the block ${short(str(root.parent_id))}, on the page ${short(page)}`,
      ...(root.alive === false ? { in_trash: "yes" } : {}),
      made: time(root.created_time),
      edited: time(root.last_edited_time),
      ...(inside.length ? { blocks: inside.map((node) => ({ id: short(node.id), type: kindOf(node.block.type), text: truncate(wordsOf(node), 160).text, note: noteOf(node.block, node.children) })) } : { blocks: "0 blocks inside it" }),
      ...(threads.length ? { open_comments: plural(threads.length, "thread") } : {}),
      ...moves([
        ...(root.alive === false ? [{ action: "bring it back", command: `${BIN} block restore ${short(id)}` }] : []),
        ...(todo ? [{ action: state.checked === "yes" ? "untick it" : "tick it", command: `${BIN} block ${state.checked === "yes" ? "untick" : "tick"} ${short(id)}` }] : []),
        { action: "change its text", command: `${BIN} block set ${short(id)} --text "<markdown>"` },
        { action: "put something after it", command: `${BIN} block add ${short(page)} --after ${short(id)} "<markdown>"` },
        { action: "move it", command: `${BIN} block move ${short(id)} --to <page or block>` },
        { action: "comment on it", command: `${BIN} comment add ${short(id)} "<words>"` },
        { action: "delete it", command: `${BIN} block delete ${short(id)}` },
      ]),
    } as Output;
  },
};

/** Everything of a block that `block set` can change, in the words it takes. */
function stateOf(block: Dict): State {
  const properties = dict(block.properties);
  const format = dict(block.format);
  const type = str(block.type);
  const source = plain(properties.source) || plain(properties.link);
  return {
    type: kindOf(type),
    ...(type === "table_row" ? { cells: textOf(block) } : properties.title || /^(text|to_do|.*list|.*header.*|toggle|quote|callout|code|equation)$/.test(type) ? { text: /^(code|equation)$/.test(type) ? plain(properties.title) : toMarkdown(properties.title) } : {}),
    ...(type === "to_do" ? { checked: plain(properties.checked) === "Yes" ? "yes" : "no" } : {}),
    color: colorOut(format.block_color) || "default",
    ...(type === "code" ? { language: plain(properties.language) } : {}),
    ...(properties.caption || source ? { caption: toMarkdown(properties.caption) } : {}),
    ...(source ? { url: source } : {}),
    ...(type === "callout" || format.page_icon ? { icon: str(format.page_icon) } : {}),
    ...(/header/.test(type) ? { toggle: format.toggleable ? "yes" : "no" } : {}),
  };
}

/** The state of several things in one flat object: the name of each before its fields. */
const joined = (ids: string[], states: State[]): State => (ids.length === 1 ? (states[0] ?? {}) : Object.fromEntries(ids.flatMap((id, i) => Object.entries(states[i] ?? {}).map(([key, value]) => [`${short(id)} ${key}`, value]))));

/** One transaction whose changes are known only after an earlier step. */
async function later(make: (answers: unknown[]) => Change[]): Promise<(answers: unknown[]) => CallInput> {
  const [body, { id: spaceId }] = [await transaction([]), await currentWorkspace()];
  return (answers) => {
    const [one] = dicts(body.transactions);
    (one as Dict).operations = make(answers).map((change) => ({ pointer: { table: change.table, id: change.id, spaceId }, path: change.path ?? [], command: change.command, args: change.args }));
    return { body };
  };
}

const added = (blocks: Array<{ id: string; type: string; text: string }>): State => ({ added: plural(blocks.length, "block"), ids: blocks.map((one) => `${short(one.id)} ${one.type}${one.text ? ` ${quoted(one.text)}` : ""}`).join("; ") });

const add = defineWrite(api, {
  spec: {
    path: "block add",
    summary: "Put Markdown (or blocks as JSON) into a page or a block: at its end, its start, or beside a block",
    positionals: [{ name: "page or block", desc: "What it goes into; not needed with --after or --before" }, { name: "markdown", desc: "What to add (or --text, --file, --blocks)" }],
    flags: [
      { name: "text", type: "string", value: "<markdown>", desc: "What to add" },
      { name: "file", type: "string", value: "<path|->", desc: "The Markdown in a file, or stdin" },
      { name: "blocks", type: "string", value: "<json|@file|->", desc: "An array of blocks as the official API takes them" },
      ...PLACE_FLAGS,
    ],
    examples: [`${BIN} block add <page> "- [ ] Call the bank"`, `${BIN} block add --after <block> --file notes.md`, `${BIN} block add <toggle> --blocks '[{"type":"divider","divider":{}}]'`],
  },
  noDiff: "new blocks have no state before them: `notion-axi block <page>` shows them",
  plan: async (parsed) => {
    const json = flagString(parsed, "blocks");
    const beside = flagString(parsed, "after") ?? flagString(parsed, "before");
    // Beside a block no page is needed, so a single word is the text.
    const alone = beside !== undefined && parsed.positionals.length === 1 && !parseRef(parsed.positionals[0] as string);
    const markdown = json === undefined ? await contentOf(parsed, "text", parsed.positionals[alone ? 0 : 1]) : undefined;
    if (json === undefined && !markdown?.trim()) usage("there is nothing to add", [`${BIN} block add <page> "<markdown>"`, "Or --file <path>, or --blocks <json>"]);
    const into = parsed.positionals[0] && !alone ? await spotOf(parsed) : beside ? undefined : usage("say where: <page or block>, --after <block> or --before <block>");
    const given = json === undefined ? undefined : await jsonOf(json, "blocks");
    const children = given === undefined ? simpleBlocks(markdown as string) : Array.isArray(given) ? given : isDict(given) ? listOf(given.children).length ? listOf(given.children) : [given] : usage("--blocks is an array of blocks");
    const start = flagBool(parsed, "start");
    if (children && !beside) {
      const id = into as string;
      return {
        target: `${link(id)}, at its ${start ? "start" : "end"}`,
        effect: `add ${plural(children.length, "block")}`,
        operation: "rest-block-append",
        input: { path: { id }, body: { children, position: { type: start ? "start" : "end" } } },
        done: `added ${plural(children.length, "block")}`,
        after: madeBy(children.length),
        whole: true,
        check: `${BIN} block ${short(id)}`,
      };
    }
    const where = await placeOf(parsed, into);
    const parent = str(where.parent.id);
    const page = pageOf(where.parent);
    if (children) {
      const siblings = listOf(where.parent.content).map((one) => str(one));
      const above = where.after ?? siblings[siblings.indexOf(where.before as string) - 1];
      return {
        target: `${link(page, parent === page ? undefined : parent)}, ${where.says}`,
        effect: `add ${plural(children.length, "block")}`,
        operation: "rest-block-append",
        input: { path: { id: parent }, body: { children, position: above ? { type: "after_block", after_block: { id: above } } : { type: "start" } } },
        done: `added ${plural(children.length, "block")}`,
        after: madeBy(children.length),
        whole: true,
        check: `${BIN} block ${short(page)}`,
      };
    }
    const insert = (type: "start" | "end"): Pick<WriteStep, "operation" | "input"> => ({ operation: "rest-page-markdown-insert", input: { path: { id: page }, body: { type: "insert_content", insert_content: { content: markdown, position: { type } } } } });
    const common = { target: `${link(page)}, ${where.says}`, effect: `add ${(markdown as string).length} characters of Markdown`, done: "added the Markdown", check: `${BIN} block ${short(page)}` };
    if (parent === page && !beside) return { ...common, ...insert(start ? "start" : "end"), sets: { added: `${(markdown as string).length} characters of Markdown` } };
    // Notion's reader puts Markdown at the start or end of a page only. So it goes to the end first, and from there to its place in one transaction.
    const before = parent === page ? where.parent : ((await needBlocks([page]))[0] as Dict);
    const old = new Set(listOf(before.content).map((one) => str(one)));
    let ids: string[] = [];
    const { id: spaceId } = await currentWorkspace();
    const move = await later((answers) => {
      const now = record(dict(answers[1]).recordMap, "block", page);
      ids = listOf(now?.content).map((one) => str(one)).filter((one) => !old.has(one));
      return [
        ...ids.map((id): Change => ({ table: "block", id: page, path: ["content"], command: "listRemove", args: { id } })),
        ...ids.map((id): Change => ({ table: "block", id, command: "update", args: { parent_id: parent, parent_table: "block" } })),
        ...insertAt(where, ids),
      ];
    });
    return {
      ...common,
      steps: [
        { says: "put the Markdown at the end of the page", ...insert("end") },
        { says: "read which blocks it became", operation: "records", input: { body: { requests: [{ pointer: { table: "block", id: page, spaceId }, version: -1 }] } } },
        { says: `move them ${where.says}`, operation: "transact", input: { body: { operations: "(the moves of the new blocks)" } }, from: move },
      ],
      after: () => ({ added: plural(ids.length, "block"), ids: ids.map(short).join(", ") }),
      whole: true,
    };
  },
});

/** The answer to an append names the new blocks first, and after them every block below the place. */
const madeBy = (many: number) => (answer: unknown): State | undefined => {
  const made = dicts(dict(answer).results).slice(0, many);
  return made.length ? added(made.map((one) => ({ id: str(one.id), type: str(one.type), text: dicts(dict(one[str(one.type)]).rich_text).map((piece) => str(piece.plain_text)).join("") }))) : undefined;
}

const LANGUAGES = ["ABAP", "BASIC", "C++", "C#", "CoffeeScript", "CSS", "F#", "GLSL", "GraphQL", "HTML", "JavaScript", "JSON", "LaTeX", "LLVM IR", "MATLAB", "MIPS", "OCaml", "PHP", "PowerShell", "SCSS", "SQL", "TypeScript", "VB.Net", "VHDL", "WebAssembly", "XML", "YAML", "TOML"];
const languageOf = (given: string): string => LANGUAGES.find((one) => one.toLowerCase() === given.toLowerCase()) ?? given.toLowerCase().replace(/(^|[\s/])\w/g, (letter) => letter.toUpperCase());

const set = defineWrite(api, {
  spec: {
    path: "block set",
    summary: "Change blocks: text, kind, tick, colour, language of code, caption, address, icon, or anything as JSON",
    positionals: [BLOCKS],
    flags: [
      { name: "text", type: "string", value: "<markdown>", desc: "The whole new text" },
      { name: "file", type: "string", value: "<path|->", desc: "The new text in a file, or stdin" },
      { name: "type", type: "string", value: "<kind>", desc: "Turn it into another kind of text: paragraph, heading_2, to_do, bulleted_list_item, toggle, quote, callout, code, ..." },
      { name: "checked", type: "string", value: "yes|no", desc: "The tick of a to-do" },
      { name: "color", type: "string", value: "<color>", desc: COLOR_HELP },
      { name: "language", type: "string", value: "<name>", desc: "Language of a code block" },
      { name: "caption", type: "string", value: "<markdown>", desc: "Caption of a picture, file, bookmark or code" },
      { name: "url", type: "string", value: "<address>", desc: "Address of a picture, video, file, embed or bookmark" },
      { name: "icon", type: "string", value: "<emoji>", desc: "Icon of a callout" },
      { name: "toggle", type: "string", value: "yes|no", desc: "Whether a heading folds" },
      { name: "raw", type: "string", value: "<json|@file|->", desc: "The body of the official API's update, for anything else" },
    ],
    examples: [`${BIN} block set <block> --text "Done by **Friday**"`, `${BIN} block set <block> <block> --color red_background`, `${BIN} block set <block> --type to_do`],
  },
  plan: async (parsed) => {
    const ids = parsed.positionals.map(blockId);
    const raw = flagString(parsed, "raw");
    if (raw !== undefined) {
      const body = await jsonOf(raw, "raw");
      if (!isDict(body)) return usage("--raw is a JSON object");
      return {
        target: ids.map((id) => link(id)).join(", "),
        effect: `change ${Object.keys(body).join(", ")}`,
        steps: ids.map((id) => ({ says: `change the block ${short(id)}`, operation: "rest-block-update", input: { path: { id }, body } })),
        read: async () => joined(ids, (await needBlocks(ids)).map(stateOf)),
        done: `changed ${plural(ids.length, "block")}`,
        check: `${BIN} block get ${short(ids[0] as string)} --raw`,
      };
    }
    const text = await contentOf(parsed);
    const given = { type: flagString(parsed, "type"), color: flagString(parsed, "color"), language: flagString(parsed, "language"), caption: flagString(parsed, "caption"), url: flagString(parsed, "url"), icon: flagString(parsed, "icon") };
    const [checked, toggle] = [yes(parsed, "checked"), yes(parsed, "toggle")];
    const color = given.color === undefined ? undefined : (colorIn(given.color) ?? usage(`'${given.color}' is no colour`, [`They are ${COLOR_HELP}`]));
    if (text === undefined && checked === undefined && toggle === undefined && Object.values(given).every((one) => one === undefined)) usage("there is nothing to change", ['Give --text "<markdown>", --type, --checked, --color, --language, --caption, --url, --icon, --toggle or --raw']);
    const blocks = await needBlocks(ids);
    const changes: Change[] = [];
    const wanted = blocks.map((block, i): State => {
      const id = ids[i] as string;
      const type = given.type === undefined ? str(block.type) : typeOf(given.type);
      const literal = /^(code|equation)$/.test(type);
      const properties: Dict = {
        ...(text !== undefined ? { title: literal ? [[text]] : toRich(text) } : {}),
        ...(checked !== undefined ? { checked: [[checked ? "Yes" : "No"]] } : {}),
        ...(given.language !== undefined ? { language: [[languageOf(given.language)]] } : {}),
        ...(given.caption !== undefined ? { caption: toRich(given.caption) } : {}),
        ...(given.url !== undefined ? { [type === "bookmark" ? "link" : "source"]: [[given.url]] } : {}),
      };
      const format: Dict = {
        ...(color !== undefined ? { block_color: color === "default" ? null : color } : {}),
        ...(given.icon !== undefined ? { page_icon: given.icon } : {}),
        ...(toggle !== undefined ? { toggleable: toggle } : {}),
        ...(given.url !== undefined && type !== "bookmark" ? { display_source: given.url } : {}),
      };
      if (given.type !== undefined) changes.push({ table: "block", id, command: "update", args: { type } });
      changes.push(...setProperties(id, properties));
      if (Object.keys(format).length) changes.push({ table: "block", id, path: ["format"], command: "update", args: format });
      return {
        ...(given.type !== undefined ? { type: kindOf(type) } : {}),
        ...(text !== undefined ? { text: literal ? text : toMarkdown(toRich(text)) } : {}),
        ...(checked !== undefined ? { checked: checked ? "yes" : "no" } : {}),
        ...(color !== undefined ? { color: colorOut(color) } : {}),
        ...(given.language !== undefined ? { language: languageOf(given.language) } : {}),
        ...(given.caption !== undefined ? { caption: toMarkdown(toRich(given.caption)) } : {}),
        ...(given.url !== undefined ? { url: given.url } : {}),
        ...(given.icon !== undefined ? { icon: given.icon } : {}),
        ...(toggle !== undefined ? { toggle: toggle ? "yes" : "no" } : {}),
      };
    });
    return {
      target: blocks.map((block) => what(block)).join(", "),
      effect: `set ${Object.keys(wanted[0] as State).join(", ")}`,
      operation: "transact",
      input: { body: await transaction(changes, { touch: [...new Set([...ids, ...blocks.map(pageOf)])] }) },
      first: joined(ids, blocks.map(stateOf)),
      sets: joined(ids, wanted),
      read: async () => joined(ids, (await needBlocks(ids)).map(stateOf)),
      noop: (now) => (Object.entries(joined(ids, wanted)).every(([key, value]) => now[key] === value) ? `${plural(ids.length, "block")} already so` : undefined),
      done: `changed ${plural(ids.length, "block")}`,
      check: `${BIN} block get ${short(ids[0] as string)}`,
    };
  },
});

/** The to-dos that some words name: the one with exactly this text, else those that hold it. */
function todosOf(tree: Tree, words: string, open: boolean, all: boolean): Node[] {
  const todos = tree.nodes.filter((node) => node.block.type === "to_do");
  const ref = parseRef(words);
  if (ref) return todos.filter((node) => node.id === spot(ref));
  const wanted = same(words);
  const exact = todos.filter((node) => same(wordsOf(node)) === wanted);
  const near = exact.length ? exact : todos.filter((node) => same(wordsOf(node)).includes(wanted));
  const hits = near.length ? near : todos.filter((node) => wanted.split(" ").every((word) => same(wordsOf(node)).includes(word)));
  const left = hits.filter((node) => (plain(dict(node.block.properties).checked) === "Yes") !== open);
  // Of several with the same words, the only one still to be changed is meant.
  const meant = hits.length > 1 && left.length === 1 && !all ? left : hits;
  const rows = (some: Node[]): string[] => some.slice(0, 12).map((node) => `${short(node.id)}  ${wordsOf(node)} (${noteOf(node.block)})`);
  if (!meant.length) fail("NOT_FOUND", `no to-do holds '${words}'`, todos.length ? ["The to-dos are:", ...rows(todos)] : ["There is no to-do here at all"]);
  if (meant.length > 1 && !all) fail("VALIDATION_ERROR", `${meant.length} to-dos hold '${words}': give more of the words, an id, or --all`, rows(meant));
  return meant;
}

const ticker = (name: "tick" | "untick"): Command => {
  const on = name === "tick";
  return defineWrite(api, {
    spec: {
      path: `block ${name}`,
      summary: `${on ? "Tick" : "Untick"} to-dos of a page by their words`,
      positionals: [
        { name: "page or block", desc: "The page, by id, link or title; or the to-do itself, by id", required: true },
        { name: "words", desc: "Words of the to-do, or its id; more of them for more to-dos", variadic: true },
      ],
      flags: [{ name: "all", type: "boolean", desc: "Every to-do that holds the words (without words: every one)" }],
      examples: [`${BIN} block ${name} <page> "call the bank"`, `${BIN} block ${name} <page> "milk" "bread"`],
    },
    plan: async (parsed) => {
      const id = await spotOf(parsed);
      const all = flagBool(parsed, "all");
      const words = parsed.positionals.slice(1);
      const tree = await treeOf(id);
      const itself = tree.root.type === "to_do" && !words.length;
      if (!itself && !words.length && !all) usage("name the to-do by its words", tree.nodes.filter((node) => node.block.type === "to_do").slice(0, 12).map((node) => `${short(node.id)}  ${wordsOf(node)} (${noteOf(node.block)})`));
      const nodes = itself ? [{ id, block: tree.root }] : [...new Map((words.length ? words.flatMap((one) => todosOf(tree, one, on, all)) : tree.nodes.filter((node) => node.block.type === "to_do")).map((node) => [node.id, node])).values()];
      if (!nodes.length) fail("NOT_FOUND", "there is no such to-do here", [`Run \`${BIN} block ${short(id)} --type to_do\` for all of them`]);
      const texts = nodes.map((node) => plain(dict(node.block.properties).title));
      // Two to-dos with the same words are told apart by their ids.
      const label = (block: Dict): string => {
        const text = plain(dict(block.properties).title);
        return !text ? short(str(block.id)) : texts.filter((one) => one === text).length > 1 ? `${text} (${short(str(block.id))})` : text;
      };
      const now = (blocks: Array<Dict | undefined>): State => Object.fromEntries(blocks.filter(isDict).map((block) => [label(block), plain(dict(block.properties).checked) === "Yes" ? "done" : "open"]));
      const only = nodes.length === 1 ? (nodes[0] as { id: string; block: Dict }) : undefined;
      const wanted = Object.fromEntries(nodes.map((node) => [label(node.block), on ? "done" : "open"]));
      const plan: Omit<WritePlan, "operation" | "input"> = {
        target: `${tree.root.type === "page" ? `'${titleOf(tree.root)}' ` : ""}${link(pageOf(tree.root))}`,
        effect: `${name} ${nodes.map((node) => quoted(label(node.block))).join(", ")}`,
        first: now(nodes.map((node) => node.block)),
        sets: wanted,
        read: async () => now(await readRecords(nodes.map((node) => ({ table: "block", id: node.id })))),
        noop: (before) => (Object.values(before).every((one) => one === (on ? "done" : "open")) ? `${nodes.length === 1 ? "it is" : "they are"} already ${on ? "done" : "open"}: ${nodes.map((node) => quoted(label(node.block))).join(", ")}` : undefined),
        done: `${on ? "ticked" : "unticked"} ${nodes.length === 1 ? quoted(label((nodes[0] as Node).block)) : `${nodes.length} to-dos`}`,
        check: `${BIN} block ${short(id)} --type to_do`,
      };
      // The official API answers with the to-do as it is now, so one of them needs no second look.
      if (only) return { ...plan, operation: "rest-block-update", input: { path: { id: only.id }, body: { to_do: { checked: on } } }, after: (answer) => ({ [label(only.block)]: dict(dict(answer).to_do).checked === true ? "done" : "open" }) };
      return { ...plan, operation: "transact", input: { body: await transaction(nodes.flatMap((node) => setProperties(node.id, { checked: [[on ? "Yes" : "No"]] })), { touch: [pageOf(tree.root)] }) } };
    },
  });
};

/** Where blocks stand, for the state after a move. */
async function standing(ids: string[]): Promise<State> {
  const blocks = await needBlocks(ids);
  const parents = await needBlocks([...new Set(blocks.map((one) => str(one.parent_id)))]);
  return joined(ids, blocks.map((block): State => {
    const parent = parents.find((one) => one.id === block.parent_id);
    const at = listOf(parent?.content).indexOf(block.id);
    return { inside: `${kindOf(parent?.type)} ${short(str(block.parent_id))}`, stands: at < 0 ? "not in it" : `${at + 1} of ${listOf(parent?.content).length}` };
  }));
}

const move = defineWrite(api, {
  spec: {
    path: "block move",
    summary: "Move blocks, with what is in them, to another place or page",
    positionals: [BLOCKS],
    flags: [{ name: "to", type: "string", value: "<page or block>", desc: "Into this page or block, at its end" }, ...PLACE_FLAGS],
    examples: [`${BIN} block move <block> --after <block>`, `${BIN} block move <block> <block> --to <page> --start`],
  },
  plan: async (parsed) => {
    const ids = parsed.positionals.map(blockId);
    const to = flagString(parsed, "to");
    const [blocks, where] = await Promise.all([needBlocks(ids), into(to).then((id) => placeOf(parsed, id))]);
    const parent = str(where.parent.id);
    if (ids.includes(parent)) usage("a block cannot go into itself");
    return {
      target: blocks.map((block) => what(block)).join(", "),
      effect: `move ${ids.length === 1 ? "it" : "them"} ${where.says}`,
      operation: "transact",
      input: { body: await transaction([...takeOut(blocks), ...ids.map((id): Change => ({ table: "block", id, command: "update", args: { parent_id: parent, parent_table: "block" } })), ...insertAt(where, ids)], { touch: [...new Set([...blocks.map(pageOf), pageOf(where.parent)])] }) },
      read: () => standing(ids),
      sets: joined(ids, ids.map(() => ({ inside: `${kindOf(where.parent.type)} ${short(parent)}` }))),
      whole: true,
      done: `moved ${plural(ids.length, "block")}`,
      check: `${BIN} block ${short(parent)}`,
    };
  },
});

async function into(text: string | undefined): Promise<string | undefined> {
  return text === undefined ? undefined : spot(await resolve(text, "page or database"));
}

const LOST = new Set(["m", "sa", "sua", "si", "sr"]);
/** A text without its comments and suggestions: they belong to the original. */
const bare = (rich: unknown): unknown =>
  listOf(rich)
    .filter((piece) => !listOf(listOf(piece)[1]).some((mark) => listOf(mark)[0] === "si"))
    .map((piece) => {
      const [text, marks] = listOf(piece);
      const kept = listOf(marks).filter((mark) => !LOST.has(str(listOf(mark)[0])));
      return kept.length ? [text, kept] : [text];
    });

/** The records of a copy of a block and all that is in it. */
async function copyOf(tree: Tree, parent: string): Promise<{ id: string; changes: Change[] }> {
  const fresh = new Map([tree.root, ...tree.nodes.map((node) => node.block)].map((block) => [str(block.id), randomUUID() as string]));
  if (tree.nodes.some((node) => /^(page|collection_view.*)$/.test(str(node.block.type))) || /^(page|collection_view.*)$/.test(str(tree.root.type))) usage("a page or a database is copied with its own command", [`Run \`${BIN} page duplicate <page>\``]);
  const make = (block: Dict, inside: string): Promise<Change> => {
    const { suggestions: _, ...format } = dict(block.format);
    return newBlock(fresh.get(str(block.id)) as string, str(block.type), inside, {
      ...(block.properties ? { properties: Object.fromEntries(Object.entries(dict(block.properties)).map(([name, rich]) => [name, bare(rich)])) } : {}),
      ...(Object.keys(format).length ? { format } : {}),
      ...(block.content ? { content: listOf(block.content).map((one) => fresh.get(str(one))).filter(Boolean) } : {}),
      ...(block.file_ids ? { file_ids: block.file_ids } : {}),
    });
  };
  const changes = await Promise.all([make(tree.root, parent), ...tree.nodes.map((node) => make(node.block, fresh.get(str(node.parent.id)) as string))]);
  return { id: fresh.get(str(tree.root.id)) as string, changes };
}

const duplicate = defineWrite(api, {
  spec: {
    path: "block duplicate",
    summary: "Copy blocks with what is in them: right below the original, or to another place",
    positionals: [BLOCKS],
    flags: [{ name: "to", type: "string", value: "<page or block>", desc: "Into this page or block, at its end" }, ...PLACE_FLAGS],
    examples: [`${BIN} block duplicate <block>`, `${BIN} block duplicate <block> --to <page>`],
  },
  plan: async (parsed) => {
    const ids = parsed.positionals.map(blockId);
    const to = flagString(parsed, "to");
    const elsewhere = to !== undefined || parsed.flags.after !== undefined || parsed.flags.before !== undefined;
    const [trees, given] = await Promise.all([Promise.all(ids.map(treeOf)), elsewhere ? into(to).then((id) => placeOf(parsed, id)) : undefined]);
    const last = (trees.at(-1) as Tree).root;
    const where = given ?? { parent: { id: last.parent_id, type: "", nav_parent_table: "block", nav_parent_id: pageOf(last) }, after: str(last.id), says: `right below ${short(str(last.id))}` };
    const copies = await Promise.all(trees.map((tree) => copyOf(tree, str(where.parent.id))));
    const made = copies.map((one) => one.id);
    return {
      target: trees.map((tree) => what(tree.root)).join(", "),
      effect: `copy ${ids.length === 1 ? "it" : "them"} ${where.says}`,
      operation: "transact",
      input: { body: await transaction([...copies.flatMap((one) => one.changes), ...insertAt(where, made)], { touch: [pageOf(where.parent)] }) },
      read: async () => added((await needBlocks(made)).map((one) => ({ id: str(one.id), type: kindOf(one.type), text: textOf(one) }))),
      whole: true,
      done: `copied ${plural(ids.length, "block")}`,
      check: `${BIN} block ${short(pageOf(where.parent))}`,
    };
  },
});

const states = async (ids: string[]): Promise<State> => Object.fromEntries((await readRecords(ids.map((id) => ({ table: "block" as const, id })))).map((one, i) => [short(ids[i] as string), one === undefined ? "gone for good" : alive(one) ? "on the page" : "in the trash"]));

const del = defineWrite(api, {
  spec: {
    path: "block delete",
    summary: "Move blocks to the trash",
    positionals: [BLOCKS],
    examples: [`${BIN} block delete <block>`, `${BIN} block delete <block> <block>`],
  },
  plan: async (parsed) => {
    const ids = parsed.positionals.map(blockId);
    const wanted = Object.fromEntries(ids.map((id) => [short(id), "in the trash"]));
    const plan = { effect: "move to the trash", sets: wanted, read: () => states(ids), done: `deleted ${plural(ids.length, "block")}`, help: [`Undo: \`${BIN} block restore ${ids.map(short).join(" ")}\``] };
    if (ids.length === 1) {
      const id = ids[0] as string;
      return { ...plan, target: link(id), operation: "rest-block-delete", input: { path: { id } }, after: (answer) => ({ [short(id)]: dict(answer).in_trash === true ? "in the trash" : "on the page" }) };
    }
    const blocks = await needBlocks(ids);
    return { ...plan, target: blocks.map((block) => what(block)).join(", "), operation: "transact", input: { body: await transaction([...ids.map((id): Change => ({ table: "block", id, command: "update", args: { alive: false } })), ...takeOut(blocks)], { touch: [...new Set(blocks.map(pageOf))] }) } };
  },
});

const each = (path: "restore" | "purge", operation: "block-restore" | "block-purge", summary: string, wanted: string, done: string): Command =>
  defineWrite(api, {
    spec: { path: `block ${path}`, summary, positionals: [BLOCKS], examples: [`${BIN} block ${path} <block>`], ...(path === "purge" ? { notes: ["Notion allows this on some plans only; on the others it answers so and the block stays where it is"] } : {}) },
    plan: async (parsed) => {
      const ids = parsed.positionals.map(blockId);
      const { id: spaceId } = await currentWorkspace();
      return {
        target: ids.map((id) => link(id)).join(", "),
        effect: summary.toLowerCase(),
        steps: ids.map((id) => ({ says: `${path} ${short(id)}`, operation, input: { body: { pointer: { table: "block", id, spaceId } } } })),
        sets: Object.fromEntries(ids.map((id) => [short(id), wanted])),
        read: () => states(ids),
        done: `${done} ${plural(ids.length, "block")}`,
        ...(path === "restore" ? { help: [`They stand at the end of what they were in; \`${BIN} block move <block> --after <block>\` puts one elsewhere`] } : {}),
      };
    },
  });

/** The rows of a simple table with the names of its columns (its first row). */
async function tableOf(text: string): Promise<{ tree: Tree; columns: string[]; names: string[]; rows: Dict[] }> {
  const tree = await treeOf(blockId(text));
  if (tree.root.type !== "table") usage(`${short(str(tree.root.id))} is a ${kindOf(tree.root.type)}, not a simple table`, [`Run \`${BIN} block <page> --type table\` for the tables of a page`]);
  const columns = columnsOf(tree.root);
  const rows = tree.nodes.filter((node) => node.depth === 1).map((node) => node.block);
  return { tree, columns, rows, names: columns.map((column) => plain(dict(rows[0]?.properties)[column])) };
}
type Table = Awaited<ReturnType<typeof tableOf>>;

function columnOf({ columns, names }: Table, given: string): string {
  const at = names.findIndex((name) => same(name) === same(given));
  const number = /^\d+$/.test(given) ? Number(given) - 1 : -1;
  return columns[at >= 0 ? at : number] ?? usage(`the table has no column '${given}'`, [`They are: ${names.map((name, i) => `${i + 1} ${name}`).join(", ")}`]);
}

/** A row by its number from the top (the header row is 1), its id, or the text of its first cell. */
function rowOf({ rows, columns }: Table, given: string): Dict {
  const ref = parseRef(given);
  const hit = ref ? rows.find((row) => row.id === spot(ref)) : (/^\d+$/.test(given) ? rows[Number(given) - 1] : rows.find((row) => same(plain(dict(row.properties)[columns[0] as string])) === same(given)));
  return hit ?? usage(`the table has no row '${given}'`, rows.slice(0, 15).map((row, i) => `${i + 1}  ${textOf(row, columns)}`));
}

/** `--cells "a | b"` and `--set "Column=text"` as the cells of a row. */
function cellsOf(parsed: Parsed, table: Table, cells: string | undefined): Dict {
  const out: Dict = {};
  if (cells !== undefined) {
    const texts = cells.split(/(?<!\\)\|/).map((cell) => cell.trim().replace(/\\\|/g, "|"));
    if (texts.length > table.columns.length) usage(`${texts.length} cells for ${table.columns.length} columns`, [`The columns are: ${table.names.join(" | ")}`]);
    texts.forEach((text, i) => (out[table.columns[i] as string] = toRich(text)));
  }
  for (const pair of flagList(parsed, "set")) {
    const at = pair.indexOf("=");
    if (at < 1) usage(`'${pair}' is not <column>=<text>`);
    out[columnOf(table, pair.slice(0, at).trim())] = toRich(pair.slice(at + 1).trim());
  }
  return out;
}

const TABLE = { name: "table", desc: "Id or link of a simple table", required: true } as const;
const ROW = "its number from the top (the header row is 1), its id, or the text of its first cell";
const SET = { name: "set", type: "repeat", value: "<column=text>", desc: "One cell, by the name or number of its column; repeat for more" } as const;

const rowAdd = defineWrite(api, {
  spec: {
    path: "block row-add",
    summary: "Add rows to a simple table",
    positionals: [TABLE],
    flags: [
      { name: "cells", type: "repeat", value: "<a | b | c>", desc: "The cells of a row with | between; repeat for more rows" },
      SET,
      { name: "after", type: "string", value: "<row>", desc: `Below this row: ${ROW}; without it at the end` },
    ],
    needs: ["cells"],
    examples: [`${BIN} block row-add <table> --cells "Milk | 2 | open"`, `${BIN} block row-add <table> --set "Item=Milk" --after 1`],
  },
  noDiff: "new rows have no state before them: `notion-axi block <table>` shows them",
  plan: async (parsed) => {
    const table = await tableOf(parsed.positionals[0] as string);
    const lines = flagList(parsed, "cells");
    if (!lines.length && !flagList(parsed, "set").length) usage("a row needs its cells", [`Give --cells "${table.names.map(() => "<text>").join(" | ")}"`]);
    const id = str(table.tree.root.id);
    const made = (lines.length ? lines : [undefined]).map((line) => cellsOf(parsed, table, line));
    const after = flagString(parsed, "after");
    const above = after === undefined ? undefined : str(rowOf(table, after).id);
    const children = made.map((cells) => ({ type: "table_row", table_row: { cells: table.columns.map((column) => toOfficial(toMarkdown(cells[column]))) } }));
    return {
      target: `the table ${short(id)} (${table.names.join(" | ")})`,
      effect: `add ${plural(children.length, "row")}${after ? ` below row ${after}` : " at the end"}`,
      operation: "rest-block-append",
      input: { path: { id }, body: { children, position: above ? { type: "after_block", after_block: { id: above } } : { type: "end" } } },
      after: (answer) => ({ added: plural(children.length, "row"), rows: dicts(dict(answer).results).slice(0, children.length).map((row) => `${short(str(row.id))} ${listOf(dict(row.table_row).cells).map((cell) => dicts(cell).map((piece) => str(piece.plain_text)).join("")).join(" | ")}`).join("; ") }),
      whole: true,
      done: `added ${plural(children.length, "row")}`,
      check: `${BIN} block ${short(id)}`,
    };
  },
});

const rowSet = defineWrite(api, {
  spec: {
    path: "block row-set",
    summary: "Change a row or single cells of a simple table",
    positionals: [TABLE, { name: "row", desc: ROW, required: true }],
    flags: [SET, { name: "cells", type: "string", value: "<a | b | c>", desc: "All cells of the row, with | between" }],
    needs: ["set"],
    examples: [`${BIN} block row-set <table> 3 --set "Status=done"`, `${BIN} block row-set <table> "Milk" --cells "Milk | 3 | open"`],
  },
  plan: async (parsed) => {
    const table = await tableOf(parsed.positionals[0] as string);
    const row = rowOf(table, parsed.positionals[1] as string);
    const cells = cellsOf(parsed, table, flagString(parsed, "cells"));
    if (!Object.keys(cells).length) usage("there is nothing to change", ['Give --set "<column>=<text>" or --cells']);
    const id = str(row.id);
    const name = (column: string): string => table.names[table.columns.indexOf(column)] || `column ${table.columns.indexOf(column) + 1}`;
    const now = (one: Dict | undefined): State => Object.fromEntries(table.columns.map((column) => [name(column), toMarkdown(dict(one?.properties)[column])]));
    return {
      target: `row ${table.rows.indexOf(row) + 1} of the table ${short(str(table.tree.root.id))}: ${textOf(row, table.columns)}`,
      effect: `set ${Object.keys(cells).map(name).join(", ")}`,
      operation: "transact",
      input: { body: await transaction(setProperties(id, cells), { touch: [id, pageOf(table.tree.root)] }) },
      first: now(row),
      sets: Object.fromEntries(Object.entries(cells).map(([column, rich]) => [name(column), toMarkdown(rich)])),
      read: async () => now((await needBlocks([id]))[0]),
      done: "changed the row",
      check: `${BIN} block ${short(str(table.tree.root.id))}`,
    };
  },
});

const rowDelete = defineWrite(api, {
  spec: {
    path: "block row-delete",
    summary: "Delete rows of a simple table",
    positionals: [TABLE, { name: "row", desc: ROW, required: true, variadic: true }],
    examples: [`${BIN} block row-delete <table> 3`, `${BIN} block row-delete <table> "Milk" "Bread"`],
  },
  plan: async (parsed) => {
    const table = await tableOf(parsed.positionals[0] as string);
    const rows = parsed.positionals.slice(1).map((one) => rowOf(table, one));
    const ids = rows.map((row) => str(row.id));
    return {
      target: rows.map((row) => `row ${table.rows.indexOf(row) + 1}: ${textOf(row, table.columns)}`).join("; "),
      effect: "move to the trash",
      operation: "transact",
      input: { body: await transaction([...ids.map((id): Change => ({ table: "block", id, command: "update", args: { alive: false } })), ...takeOut(rows)], { touch: [pageOf(table.tree.root)] }) },
      sets: Object.fromEntries(ids.map((id) => [short(id), "in the trash"])),
      read: () => states(ids),
      done: `deleted ${plural(ids.length, "row")}`,
      help: [`Undo: \`${BIN} block restore ${ids.map(short).join(" ")}\``],
    };
  },
});

const tableSet = defineWrite(api, {
  spec: {
    path: "block table-set",
    summary: "Change a simple table itself: header row, header column, a column more or less",
    positionals: [TABLE],
    flags: [
      { name: "header-row", type: "string", value: "yes|no", desc: "Whether the first row is a header" },
      { name: "header-column", type: "string", value: "yes|no", desc: "Whether the first column is a header" },
      { name: "add-column", type: "repeat", value: "<name>", desc: "A new column at the right, with this text in its first row" },
      { name: "delete-column", type: "repeat", value: "<column>", desc: "A column by its name or number; its cells go for good" },
    ],
    examples: [`${BIN} block table-set <table> --add-column "Price"`, `${BIN} block table-set <table> --header-row yes`],
  },
  plan: async (parsed) => {
    const table = await tableOf(parsed.positionals[0] as string);
    const id = str(table.tree.root.id);
    const [row, column] = [yes(parsed, "header-row"), yes(parsed, "header-column")];
    const more = flagList(parsed, "add-column").map((name) => ({ name, id: randomUUID().slice(0, 4) }));
    const less = flagList(parsed, "delete-column").map((one) => columnOf(table, one));
    if (row === undefined && column === undefined && !more.length && !less.length) usage("there is nothing to change", ["Give --header-row, --header-column, --add-column or --delete-column"]);
    const order = [...table.columns.filter((one) => !less.includes(one)), ...more.map((one) => one.id)];
    const top = table.rows[0];
    const now = async (): Promise<State> => {
      const after = await treeOf(id);
      const first = after.nodes[0]?.block;
      return look(after.root, first);
    };
    const look = (root: Dict, first: Dict | undefined): State => ({ columns: textOf(first ?? { type: "table_row" }, columnsOf(root)), "header row": dict(root.format).table_block_column_header ? "yes" : "no", "header column": dict(root.format).table_block_row_header ? "yes" : "no" });
    return {
      target: `the table ${short(id)} (${table.names.join(" | ")})`,
      effect: [more.length ? `add ${more.map((one) => quoted(one.name)).join(", ")}` : "", less.length ? `delete ${plural(less.length, "column")}` : "", row !== undefined ? `header row ${row ? "on" : "off"}` : "", column !== undefined ? `header column ${column ? "on" : "off"}` : ""].filter(Boolean).join(", "),
      operation: "transact",
      input: {
        body: await transaction([
          { table: "block", id, path: ["format"], command: "update", args: { ...(more.length || less.length ? { table_block_column_order: order } : {}), ...(row !== undefined ? { table_block_column_header: row } : {}), ...(column !== undefined ? { table_block_row_header: column } : {}) } },
          ...(top ? setProperties(str(top.id), Object.fromEntries(more.map((one) => [one.id, toRich(one.name)]))) : []),
        ], { touch: [pageOf(table.tree.root)] }),
      },
      first: look(table.tree.root, top),
      sets: { ...(row !== undefined ? { "header row": row ? "yes" : "no" } : {}), ...(column !== undefined ? { "header column": column ? "yes" : "no" } : {}), ...(more.length || less.length ? { columns: [...table.names.filter((_, i) => !less.includes(table.columns[i] as string)), ...more.map((one) => one.name)].join(" | ") } : {}) },
      read: now,
      done: "changed the table",
      check: `${BIN} block ${short(id)}`,
    };
  },
});

const columns = defineWrite(api, {
  spec: {
    path: "block columns",
    summary: "Put blocks side by side: each one becomes a column, where the first one stands",
    positionals: [BLOCKS],
    flags: [{ name: "ratio", type: "list", value: "<30,70>", desc: "The widths of the columns; without it all are equal" }],
    examples: [`${BIN} block columns <block> <block>`, `${BIN} block columns <block> <block> --ratio 30,70`],
  },
  plan: async (parsed) => {
    const ids = parsed.positionals.map(blockId);
    if (ids.length < 2) usage("columns need two blocks or more");
    const ratio = flagList(parsed, "ratio").map(Number);
    if (ratio.length && (ratio.length !== ids.length || ratio.some((one) => !(one > 0)))) usage(`--ratio takes one number for each of the ${ids.length} columns`);
    const blocks = await needBlocks(ids);
    const first = blocks[0] as Dict;
    const sum = ratio.reduce((a, b) => a + b, 0);
    const outer = randomUUID();
    const inner = ids.map(() => randomUUID());
    const changes = [
      await newBlock(outer, "column_list", str(first.parent_id), { content: inner }),
      ...(await Promise.all(inner.map((id, i) => newBlock(id, "column", outer, { content: [ids[i]], format: { column_ratio: ratio.length ? (ratio[i] as number) / sum : 1 / ids.length } })))),
      { table: "block", id: str(first.parent_id), path: ["content"], command: "listBefore", args: { id: outer, before: first.id } },
      ...takeOut(blocks),
      ...ids.map((id, i): Change => ({ table: "block", id, command: "update", args: { parent_id: inner[i], parent_table: "block" } })),
    ];
    return {
      target: blocks.map((block) => what(block)).join(", "),
      effect: `put them side by side in ${ids.length} columns`,
      operation: "transact",
      input: { body: await transaction(changes, { touch: [...new Set(blocks.map(pageOf))] }) },
      read: async () => ({ columns: short(outer), ...Object.fromEntries((await needBlocks(inner)).map((one, i) => [`column ${i + 1}`, `${short(str(one.id))}, ${noteOf(one)}, holds ${listOf(one.content).map((id) => short(str(id))).join(", ")}`])) }),
      whole: true,
      done: `made ${ids.length} columns`,
      check: `${BIN} block ${short(outer)}`,
    };
  },
});

const sync = defineWrite(api, {
  spec: {
    path: "block sync",
    summary: "Make blocks a synced block, and put copies of it that stay the same as it",
    positionals: [BLOCKS],
    flags: [{ name: "to", type: "string", value: "<page or block>", desc: "Put a synced copy into this page or block" }, ...PLACE_FLAGS],
    examples: [`${BIN} block sync <block> --to <page>`, `${BIN} block sync <block> <block>`],
  },
  plan: async (parsed) => {
    const ids = parsed.positionals.map(blockId);
    const to = flagString(parsed, "to");
    const copy = to !== undefined || parsed.flags.after !== undefined || parsed.flags.before !== undefined;
    const [blocks, where, { id: spaceId }] = await Promise.all([needBlocks(ids), copy ? into(to).then((id) => placeOf(parsed, id)) : undefined, currentWorkspace()]);
    const first = blocks[0] as Dict;
    const known = ids.length > 1 ? undefined : first.type === "transclusion_container" ? str(first.id) : first.type === "transclusion_reference" ? str(dict(dict(first.format).transclusion_reference_pointer).id) : undefined;
    if (known && !where) usage("it is a synced block already", [`Run \`${BIN} block sync ${short(known)} --to <page>\` to put a copy of it somewhere`]);
    const original = known ?? randomUUID();
    const reference = randomUUID();
    const pointer = { table: "block", id: original, spaceId };
    const changes: Change[] = [
      ...(known ? [] : [await newBlock(original, "transclusion_container", str(first.parent_id), { content: ids }), { table: "block", id: str(first.parent_id), path: ["content"], command: "listBefore", args: { id: original, before: first.id } }, ...takeOut(blocks), ...ids.map((id): Change => ({ table: "block", id, command: "update", args: { parent_id: original, parent_table: "block" } }))]),
      ...(where ? [await newBlock(reference, "transclusion_reference", str(where.parent.id), { format: { copied_from_pointer: pointer, transclusion_reference_pointer: pointer } }), ...insertAt(where, [reference])] : []),
    ];
    const made = [...(known ? [] : [original]), ...(where ? [reference] : [])];
    return {
      target: blocks.map((block) => what(block)).join(", "),
      effect: `${known ? "" : "make it a synced block"}${where ? `${known ? "" : " and "}put a synced copy ${where.says}` : ""}`,
      operation: "transact",
      input: { body: await transaction(changes, { touch: [...new Set([...blocks.map(pageOf), ...(where ? [pageOf(where.parent)] : [])])] }) },
      read: async () => {
        await needBlocks(made);
        return { "synced block": short(original), ...(where ? { copy: short(reference) } : {}) };
      },
      whole: true,
      done: where ? "put a synced copy" : "made a synced block",
      check: `${BIN} block ${short(original)}`,
    };
  },
});

const unsync = defineWrite(api, {
  spec: {
    path: "block unsync",
    summary: "Turn a synced block, or one copy of it, back into plain blocks",
    positionals: [{ name: "block", desc: "Id or link of the synced block or of its copy", required: true }],
    examples: [`${BIN} block unsync <block>`],
  },
  plan: async (parsed) => {
    const id = blockId(parsed.positionals[0] as string);
    const tree = await treeOf(id);
    const { root } = tree;
    const where = { parent: { id: root.parent_id } as Dict, after: id, says: "" };
    const drop: Change[] = [{ table: "block", id, command: "update", args: { alive: false } }, ...takeOut([root])];
    let ids: string[];
    let changes: Change[];
    if (root.type === "transclusion_container") {
      ids = listOf(root.content).map((one) => str(one));
      changes = [...ids.map((one): Change => ({ table: "block", id: one, command: "update", args: { parent_id: root.parent_id, parent_table: "block" } })), ...ids.map((one): Change => ({ table: "block", id, path: ["content"], command: "listRemove", args: { id: one } })), ...insertAt(where, ids), ...drop];
    } else if (root.type === "transclusion_reference") {
      const original = await treeOf(str(dict(dict(root.format).transclusion_reference_pointer).id));
      const copies = await Promise.all(original.nodes.filter((node) => node.depth === 1).map((node) => treeOf(node.id).then((one) => copyOf(one, str(root.parent_id)))));
      ids = copies.map((one) => one.id);
      changes = [...copies.flatMap((one) => one.changes), ...insertAt(where, ids), ...drop];
    } else return usage(`${short(id)} is a ${kindOf(root.type)}, not a synced block`);
    return {
      target: `${kindOf(root.type)} ${short(id)}`,
      effect: `leave ${plural(ids.length, "plain block")} in its place`,
      operation: "transact",
      input: { body: await transaction(changes, { touch: [pageOf(root)] }) },
      read: async () => added((await needBlocks(ids)).map((one) => ({ id: str(one.id), type: kindOf(one.type), text: textOf(one) }))),
      whole: true,
      done: "unsynced it",
      check: `${BIN} block ${short(pageOf(root))}`,
    };
  },
});

const block: Group = {
  name: "block",
  summary: "The blocks of a page: list, tick a to-do by its words, add, change, move, copy, delete; tables, columns, synced blocks",
  subcommands: {
    list,
    get,
    tick: ticker("tick"),
    untick: ticker("untick"),
    add,
    set,
    move,
    duplicate,
    delete: del,
    restore: each("restore", "block-restore", "Bring deleted blocks back", "on the page", "restored"),
    purge: each("purge", "block-purge", "Delete blocks for good", "gone for good", "deleted for good"),
    "row-add": rowAdd,
    "row-set": rowSet,
    "row-delete": rowDelete,
    "table-set": tableSet,
    columns,
    sync,
    unsync,
  },
  fallback: "list",
};

export default block;
