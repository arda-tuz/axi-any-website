import { randomUUID } from "node:crypto";
import { at, dict, dicts, fail, isDict, list, str, type Dict } from "axi-site-kit";
import { api } from "./api.ts";
import { currentUser, currentWorkspace } from "./workspace.ts";

/** The page's database: records in tables, read by id and changed by transactions. */
export type Table = "block" | "collection" | "collection_view" | "space" | "space_view" | "team" | "notion_user" | "user_root" | "user_settings" | "discussion" | "comment" | "activity" | "notification" | "automation" | "automation_action" | "site" | "workflow" | "bot" | "layout" | (string & {});

/** One record of an answer's `recordMap`, without its wrapping; undefined when it is absent or this account may not see it. */
export function record(map: unknown, table: Table, id: string): Dict | undefined {
  const held = at(dict(map)[table], id) ?? dict(dict(map)[table])[id];
  const value = dict(dict(held).value);
  const inner = isDict(value.value) ? value.value : value;
  return typeof inner.id === "string" ? inner : undefined;
}

/** Every record of a table in the answer. */
export const recordsOf = (map: unknown, table: Table): Dict[] => Object.keys(dict(dict(map)[table])).map((id) => record(map, table, id)).filter((one): one is Dict => one !== undefined);

export interface Pointer {
  table: Table;
  id: string;
}

/** Records as they are now. `loadCachedPageChunkV2` can be some versions behind; this is not, so a read-back uses it. */
export async function readRecords(pointers: Pointer[], workspace?: string): Promise<Array<Dict | undefined>> {
  if (!pointers.length) return [];
  const spaceId = workspace ?? (await currentWorkspace()).id;
  const answer = dict(await api.call("records", { body: { requests: pointers.map((pointer) => ({ pointer: { ...pointer, spaceId }, version: -1 })) } }));
  return pointers.map((pointer) => record(answer.recordMap, pointer.table, pointer.id));
}

export async function readRecord(table: Table, id: string, workspace?: string): Promise<Dict | undefined> {
  return (await readRecords([{ table, id }], workspace))[0];
}

/** Like `readRecord`, but an absent record ends the command. */
export async function needRecord(table: Table, id: string, what = "page"): Promise<Dict> {
  return (await readRecord(table, id)) ?? fail("NOT_FOUND", `no ${what} with the id ${id}, or this account cannot open it`, ["Run `notion-axi search \"<words>\"` to find it by its words"]);
}

export interface Change {
  table: Table;
  id: string;
  /** `update` merges, `set` replaces, `listAfter`/`listBefore`/`listRemove` change a list, `setPermissionItem` a permission. */
  command: "set" | "update" | "listAfter" | "listBefore" | "listRemove" | "setPermissionItem" | (string & {});
  path?: string[];
  args: unknown;
}

/**
 * The body of one transaction: all of its changes happen, or none. `touch` names the pages whose "edited" time and person change
 * with it, which the page sends along for every edit of a block's content or look (not for permissions).
 */
export async function transaction(changes: Change[], options: { touch?: string[]; action?: string } = {}): Promise<Dict> {
  const [{ id: spaceId }, user] = await Promise.all([currentWorkspace(), currentUser()]);
  const now = Date.now();
  const operations = [
    ...changes.map((change) => ({ pointer: { table: change.table, id: change.id, spaceId }, path: change.path ?? [], command: change.command, args: change.args })),
    ...(options.touch ?? []).map((id) => ({ pointer: { table: "block", id, spaceId }, path: [], command: "update", args: { last_edited_time: now, last_edited_by_id: user.id, last_edited_by_table: "notion_user" } })),
  ];
  return { requestId: randomUUID(), transactions: [{ id: randomUUID(), spaceId, ...(options.action ? { debug: { userAction: options.action } } : {}), operations }] };
}

/** The plain text of a rich text as the page's database holds it: `[["bold", [["b"]]], [" and more"]]`; a mention is named by what it points at. */
export function plain(value: unknown): string {
  return list(value)
    .map((piece) => {
      const [text, marks] = list(piece);
      if (text === "⁍") return `$${str(list(list(marks).find((mark) => list(mark)[0] === "e"))[1])}$`;
      if (text !== "‣") return str(text);
      const mark = list(list(marks)[0]);
      if (mark[0] === "u") return `@user:${str(mark[1])}`;
      if (mark[0] === "p") return `@page:${str(mark[1])}`;
      if (mark[0] === "d") return [str(at(mark[1], "start_date")), str(at(mark[1], "end_date"))].filter(Boolean).join(" to ");
      return str(at(mark[1], "name"), "@");
    })
    .join("");
}

export const titleOf = (one: Dict | undefined): string => plain(at(one, "properties.title")) || plain(one?.name) || "Untitled";

/** Emoji or picture of a page record. */
export const iconOf = (one: Dict | undefined): string => str(at(one, "format.page_icon"), str(one?.icon));

/** The rows of a `recordMap` answer in the order of a list of ids. */
export const inOrder = (map: unknown, table: Table, ids: unknown): Dict[] => list(ids).map((id) => record(map, table, str(id))).filter((one): one is Dict => one !== undefined);

export const time = (ms: unknown): string => (typeof ms === "number" || (typeof ms === "string" && /^\d+$/.test(ms)) ? `${new Date(Number(ms)).toISOString().slice(0, 16).replace("T", " ")} UTC` : "");

export { dicts };

/** Rows with the same columns: a list prints as a table only when no row lacks one that another has, and a table takes half the words. */
export function sameColumns(rows: Dict[]): Dict[] {
  const names = [...new Set(rows.flatMap((row) => Object.keys(row)))];
  return rows.map((row) => Object.fromEntries(names.map((name) => [name, row[name] ?? ""])));
}
