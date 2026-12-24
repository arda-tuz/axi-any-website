import { dict, fail, list, str, usage, type Dict, type Parsed } from "axi-site-kit";
import { parseRef, short, type Ref } from "../../ids.ts";
import { record, readRecords, type Change } from "../../records.ts";
import { resolve } from "../../target.ts";
import { currentUser, currentWorkspace } from "../../workspace.ts";
import { api } from "./api.ts";
import { kindOf, textOf } from "./inline.ts";

/** One block at its place in a page. */
export interface Node {
  id: string;
  /** 1 for what stands right in the page or block that was asked for. */
  depth: number;
  block: Dict;
  parent: Dict;
  children: Dict[];
}

export interface Tree {
  root: Dict;
  nodes: Node[];
  /** Every record that came along: discussions, comments, reactions, people. */
  map: Dict;
}

/** The columns of the table a row stands in, in their order. */
export const columnsOf = (table: Dict | undefined): string[] => list(dict(table?.format).table_block_column_order).map((one) => str(one));

export const wordsOf = (node: Pick<Node, "block" | "parent">, read?: (rich: unknown) => string): string => textOf(node.block, columnsOf(node.parent), read);

/** A page or a block with everything in it, in one request; what lies in a page inside it stays out. */
export async function treeOf(id: string): Promise<Tree> {
  const { id: spaceId } = await currentWorkspace();
  const map = dict(dict(await api.call("block-subtree", { body: { block: { id, spaceId }, shallow: true } })).subtreeRecordMap);
  const root = record(map, "block", id) ?? fail("NOT_FOUND", `no page or block with the id ${short(id)}, or this account cannot open it`, ["Run `notion-axi search \"<words>\"` to find a page by its words"]);
  const known = new Map<string, Dict>();
  const get = (one: unknown): Dict | undefined => known.get(str(one)) ?? record(map, "block", str(one));
  const walk = (parent: Dict, depth: number, nodes: Node[], missing: string[]): void => {
    for (const child of list(parent.content)) {
      const block = get(child);
      if (!block) missing.push(str(child));
      else if (block.alive !== false) {
        nodes.push({ id: str(block.id), depth, block, parent, children: list(block.content).map(get).filter((one): one is Dict => one !== undefined && one.alive !== false) });
        if (!/^(page|collection_view.*)$/.test(str(block.type))) walk(block, depth + 1, nodes, missing);
      }
    }
  };
  for (;;) {
    const nodes: Node[] = [];
    const missing: string[] = [];
    walk(root, 1, nodes, missing);
    const ask = missing.filter((one) => !known.has(one)).slice(0, 500);
    // A block this account may not see stays absent: it is asked for once.
    if (!ask.length) return { root, nodes, map };
    (await readRecords(ask.map((one) => ({ table: "block" as const, id: one })))).forEach((one, i) => known.set(ask[i] as string, one ?? { alive: false }));
  }
}

/** The block a link points at (`#...`), else the page itself. */
export const spot = (ref: Ref): string => ref.block ?? ref.id;

/** The positional at `index`: a page or a block, by id, link or the title of a page. */
export const spotOf = async (parsed: Parsed, index = 0): Promise<string> => spot(await resolve(parsed.positionals[index] as string, "page or database"));

/** Blocks have no titles: only an id or a link names one. */
export function blockId(text: string): string {
  const ref = parseRef(text);
  return ref ? spot(ref) : usage(`'${text}' is not the id or link of a block`, ["Run `notion-axi block <page>` for the ids"]);
}

export async function needBlocks(ids: string[]): Promise<Dict[]> {
  const found = await readRecords(ids.map((id) => ({ table: "block" as const, id })));
  return found.map((one, i) => one ?? fail("NOT_FOUND", `no block with the id ${short(ids[i] as string)}, or this account cannot open it`, ["Run `notion-axi block <page>` for the ids"]));
}

/** The page a block is on; a page is its own. */
export const pageOf = (block: Dict): string => (block.type === "page" || block.nav_parent_table !== "block" ? str(block.id) : str(block.nav_parent_id));

export const PLACE_FLAGS = [
  { name: "start", type: "boolean" as const, desc: "At the start, not at the end" },
  { name: "after", type: "string" as const, value: "<block>", desc: "Right after this block" },
  { name: "before", type: "string" as const, value: "<block>", desc: "Right before this block" },
];

/** A place in a page: inside `parent`, at its end unless one of the three says otherwise. */
export interface Place {
  parent: Dict;
  after?: string;
  before?: string;
  start?: boolean;
  says: string;
}

/** `--after`, `--before`, `--start` and the page or block that holds the place; `into` may be absent when a neighbour names it. */
export async function placeOf(parsed: Parsed, into?: string): Promise<Place> {
  const after = parsed.flags.after ? blockId(str(parsed.flags.after)) : undefined;
  const before = parsed.flags.before ? blockId(str(parsed.flags.before)) : undefined;
  if (after && before) usage("--after and --before name one place each: give one of them");
  const beside = after ?? before;
  if (!beside) {
    if (!into) usage("say where: --to <page or block>, --after <block> or --before <block>");
    const [parent] = await needBlocks([into]);
    const start = parsed.flags.start === true;
    return { parent: parent as Dict, ...(start ? { start } : {}), says: `at the ${start ? "start" : "end"} of ${kindOf(parent?.type) === "child_page" ? "the page" : `the ${kindOf(parent?.type)}`} ${short(into)}` };
  }
  const [block] = await needBlocks([beside]);
  const [parent] = await needBlocks([str(block?.parent_id)]);
  return { parent: parent as Dict, ...(after ? { after } : { before: before as string }), says: `${after ? "after" : "before"} the block ${short(beside)}` };
}

/** The changes that put blocks, in this order, into the content of the place. */
export function insertAt(place: Place, ids: string[]): Change[] {
  const parent = str(place.parent.id);
  const change = (command: "listAfter" | "listBefore", args: Dict): Change => ({ table: "block", id: parent, path: ["content"], command, args });
  if (place.before) return ids.map((id) => change("listBefore", { id, before: place.before }));
  let last = place.after;
  return ids.map((id, i) => {
    const made = i === 0 && place.start ? change("listBefore", { id }) : change("listAfter", { id, ...(last ? { after: last } : {}) });
    last = id;
    return made;
  });
}

/** Take blocks out of the content of where they stand. */
export const takeOut = (blocks: Dict[]): Change[] => blocks.map((block) => ({ table: "block", id: str(block.parent_id), path: ["content"], command: "listRemove", args: { id: str(block.id) } }));

/** A new record of a block, as the page makes one. */
export async function newBlock(id: string, type: string, parent: string, more: Dict = {}): Promise<Change> {
  const [{ id: spaceId }, user] = await Promise.all([currentWorkspace(), currentUser()]);
  const now = Date.now();
  const who = (word: string): Dict => ({ [`${word}_time`]: now, [`${word}_by_id`]: user.id, [`${word}_by_table`]: "notion_user" });
  return { table: "block", id, command: "set", args: { id, type, version: 1, space_id: spaceId, parent_id: parent, parent_table: "block", alive: true, ...who("created"), ...who("last_edited"), ...more } };
}

/** The text of a block is kept as a history of its own and is `set`; every other property goes through an operation made for them, else Notion refuses the transaction. */
export function setProperties(id: string, values: Dict): Change[] {
  const { title, ...others } = values;
  return [
    ...(title === undefined ? [] : [{ table: "block", id, path: ["properties", "title"], command: "set" as const, args: title }]),
    ...(Object.keys(others).length ? [{ table: "block", id, path: ["properties"], command: "updateBlockPropertyValue", args: { primitiveOp: { command: "update", args: others } } }] : []),
  ];
}
