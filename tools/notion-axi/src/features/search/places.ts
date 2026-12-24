import { dict, str, type Dict } from "axi-site-kit";
import { short } from "../../ids.ts";
import { record, titleOf, type Table } from "../../records.ts";

/** What opens a row of the lists of pages. The one place that names it, for all of these groups. */
export const OPEN_PAGE = "notion-axi page <id>";

/** Where things are, from the records an answer brought along: no request of its own. */

export const databaseType = (type: string): boolean => /^collection_view/.test(type);

/** What stands in the sidebar and in a path; every other block is a part of one of these. */
export const isPlace = (type: string): boolean => type === "page" || type === "folder" || type === "meeting_note_page" || databaseType(type);

/** What a person calls a block record: a page, a database, a folder, a meeting note. */
export const kindOf = (block: Dict | undefined): string => (databaseType(str(block?.type)) ? "database" : str(block?.type, "page").replace("meeting_note_page", "meeting note").replace(/_/g, " "));

/** The title of a block; that of a database stands in its data source. */
export function nameOf(map: unknown, block: Dict | undefined): string {
  const collection = block?.collection_id ? record(map, "collection", str(block.collection_id)) : undefined;
  return titleOf(collection && !titleOf(block).replace("Untitled", "") ? collection : databaseType(str(block?.type)) ? (collection ?? block) : block);
}

export interface Above {
  id: string;
  title: string;
}

/** Every page, database and teamspace above a block, the nearest first, as far as the answer has their records. */
export function above(map: unknown, block: Dict | undefined): Above[] {
  const found: Above[] = [];
  const seen = new Set<string>();
  let table = str(block?.parent_table) as Table;
  let id = str(block?.parent_id);
  while (id && !seen.has(id) && table !== "space") {
    seen.add(id);
    const one = record(map, table, id);
    if (!one) break;
    // A data source and the database that shows it are one place for a person, and a column or a toggle is none.
    if (table === "team") found.push({ id, title: titleOf(one) });
    else if (table === "block" && isPlace(str(one.type))) found.push({ id, title: nameOf(map, one) });
    table = str(one.parent_table) as Table;
    id = str(one.parent_id);
  }
  return found;
}

/** `PARA / Projects / SWE`, the top first; empty for a page at the top. */
export const pathOf = (map: unknown, block: Dict | undefined): string => above(map, block).reverse().map((one) => one.title).join(" / ");

/** A text in one line, whole. (`oneLine` of the kit cuts at 200 characters.) */
export const flat = (text: string): string => text.replace(/\s+/g, " ").trim();

/** A text cut for a cell of a table; the command that shows the whole one stands in the list's `open`. */
export const clip = (text: string, most: number): string => (text.length > most ? `${text.slice(0, Math.max(0, most - 3)).trimEnd()}...` : text);

/** `2026-09-03 14:28`: the head of every list says that times are UTC. */
export const minute = (ms: unknown): string => (Number(ms) ? new Date(Number(ms)).toISOString().slice(0, 16).replace("T", " ") : "");

/** A page or a database as a row of a list; `kind` only where it is no page. */
export interface Row extends Record<string, unknown> {
  title: string;
  kind: string;
  where: string;
  edited: string;
  id: string;
}

export function rowOf(map: unknown, block: Dict | undefined, id: string): Row {
  return { title: nameOf(map, block), kind: kindOf(block), where: pathOf(map, block), edited: minute(block?.last_edited_time), id: short(id) };
}

/** Columns that say the same for every row, or nothing at all, cost words and tell nothing. */
export function lean<One extends Record<string, unknown>>(rows: One[], dull: Record<string, string>): Array<Record<string, unknown>> {
  const idle = Object.entries(dull).filter(([key, value]) => rows.every((row) => (row[key] ?? "") === value)).map(([key]) => key);
  return idle.length ? rows.map((row) => Object.fromEntries(Object.entries(row).filter(([key]) => !idle.includes(key)))) : rows;
}

/** The records of an answer, wherever it puts them. */
export const mapOf = (answer: unknown): unknown => dict(answer).recordMap;
