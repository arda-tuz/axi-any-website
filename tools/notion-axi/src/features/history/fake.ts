import type { Fake } from "axi-site-kit/testing";
import { asked, bare, BOT, EMPTY, idOf, ME, PLAN, says, shelfOf, TASKS, TASKS_SOURCE, wrapped, type Shelf } from "../page/fake.ts";

/* eslint-disable @typescript-eslint/no-explicit-any */
type Json = Record<string, any>;

/** Times of the changes of the page, the newest first. */
export const T3 = Date.UTC(2026, 4, 20, 12, 30, 5, 123);
export const T2 = Date.UTC(2026, 4, 20, 12, 20, 0, 7);
export const T1 = Date.UTC(2026, 4, 19, 9, 0, 1, 500);

export interface Past extends Shelf {
  names: Map<number, string | undefined>;
  /** How often the state of a restore was asked for. */
  looks: number;
}

/** A page with three versions, a name for one of them, copies of it over two answers, and an activity log. */
export default function install(fake: Fake): Past {
  const state: Past = Object.assign(shelfOf(fake), { names: new Map<number, string | undefined>([[T1, "Sent to print"]]), looks: 0 });
  const iso = (ms: number): string => new Date(ms).toISOString();
  fake.handle("mcp-get-version-changes", ({ body }) => {
    const { page, authors, sources, start_time = iso(T3 - 86_400_000), end_time = iso(T3) } = asked(body);
    const changes = [
      { contributors: [{ author: `user://${ME}` }, { source: "mcp", source_name: "MCP", triggered_by: `user://${ME}` }], first_edit_time: iso(T2), last_edit_time: iso(T3), type: "block", action: "updated", before: "Mint needs 2 litres", after: `Mint needs < 3 litres & ${"light ".repeat(100)}` },
      { contributors: [{ source_name: "Robot" }], first_edit_time: iso(T2), last_edit_time: iso(T2), type: "properties", action: "updated", title: "Plan", before: { title: "Pla", Tags: ["a"] }, after: { title: "Plan" } },
      { contributors: [{ author: `user://${ME}` }], first_edit_time: iso(T1), last_edit_time: iso(T1), type: "block", action: "deleted", before: "An old line" },
    ].filter((one) => bare(page) === bare(PLAN) && Date.parse(one.last_edit_time) > Date.parse(start_time) && Date.parse(one.last_edit_time) <= Date.parse(end_time) && (!sources || one.contributors.some((who: Json) => sources.includes(who.source))) && (!authors || one.contributors.some((who: Json) => authors.includes(who.author))));
    return says({ type: "changes", url: `https://app.notion.com/p/${bare(page)}`, start_time, end_time, authors: [{ url: `user://${ME}`, name: "Ann Herb" }], changes });
  });
  fake.handle("mcp-view-version", ({ body }) => {
    const { page, time, cursor } = asked(body);
    if (bare(page) === bare(TASKS)) {
      const row = (n: number, more: Json): Json => ({ url: `https://app.notion.com/p/${bare(idOf(n))}`, properties: { Name: `Row ${n}`, Tags: '["x","y"]', Ok: "__YES__", "date:Due:start": "2026-05-01", "date:Due:is_datetime": 0, Note: "", ...more } });
      return says({ type: "database", url: "x", configuration: { name: "Tasks", dataSources: { [`collection://${TASKS_SOURCE}`]: { name: "Tasks", schema: { a: { type: "title", name: "Name" }, b: { type: "multi_select", name: "Tags", options: [{ name: "x" }, { name: "y" }] } } } }, views: { [`view://${idOf(40)}`]: { type: "table", name: "All tasks" } } }, rows: cursor ? [row(52, { Ok: "__NO__" })] : [row(51, {})], total_rows: 2, ...(cursor ? {} : { next_cursor: "r2" }) });
    }
    const content = Date.parse(time) < T1 ? "" : Date.parse(time) < T3 ? "# Then\n\nMint needs 2 litres\n\n# More\n\nEnd" : "Mint needs < 3 litres";
    return says({ type: "page", url: `https://app.notion.com/p/${bare(page)}`, properties: { title: "Plan", Status: "Open" }, content, truncated: false });
  });
  fake.handle("history-times", ({ body }) => {
    const { groupingKey, cursor } = body as Json;
    const one = (timestamp: number, block: number, author: Json): Json => ({ timestamp, recordId: idOf(block), recordTable: "block", author });
    const ann = { id: ME, table: "notion_user" };
    if (groupingKey !== PLAN) return { body: { entries: [], collectionCount: 0 } };
    // The page gives them in parts, and the last part has no cursor.
    return { body: cursor ? { entries: [one(T1, 61, ann)], collectionCount: 0 } : { entries: [one(T3, 61, ann), one(T3, 62, ann), one(T2, 61, { id: BOT, table: "bot" })], nextCursor: "t2", collectionCount: 0 }, unchecked: true };
  });
  const bookmark = (ms: number): Json => ({ timestampMs: ms, createdAtMs: T3 + 1, ...(state.names.get(ms) ? { name: state.names.get(ms) } : {}) });
  fake.handle("history-names", ({ body }) => ({ body: { bookmarks: (body as Json).groupingKey === PLAN ? [...state.names.keys()].map(bookmark) : [] }, unchecked: true }));
  fake.handle(["history-name", "history-rename"], ({ body }) => {
    const { timestampMs, name } = body as Json;
    state.names.set(timestampMs, name);
    return { body: { success: true, bookmark: bookmark(timestampMs) }, unchecked: true };
  });
  fake.handle("history-unname", ({ body }) => (state.names.delete((body as Json).timestampMs), { body: { success: true } }));
  fake.handle("history-restore", ({ body }) => {
    state.writes.push({ of: "history-restore", body: structuredClone(body) as Json });
    state.looks = 0;
    return { body: { enqueued: true, restoreId: idOf(85) } };
  });
  fake.handle("history-restore-state", ({ body }) => ({ body: { status: (body as Json).block.id === EMPTY ? "failed" : state.looks++ ? "complete" : "in_progress" } }));
  fake.handle("history-snapshots", ({ body }) => {
    const { block, createdBeforeTimeMs, size } = body as Json;
    if (block.id !== PLAN) return { body: { snapshots: [], hasMore: false } };
    const all = [T3, T2, T1].filter((ms) => !createdBeforeTimeMs || ms < createdBeforeTimeMs);
    const shown = all.slice(0, Math.min(size, 2));
    return { body: { snapshots: shown.map((ms, i) => ({ id: idOf(86 + i), version: 1, parent_table: "block", parent_id: PLAN, timestamp: String(ms), author_ids: ms === T2 ? [ME] : null })), hasMore: all.length > shown.length }, unchecked: true };
  });
  fake.handle("page-activity", ({ body }) => {
    const { navigableBlock, startingAfterId, authorId } = body as Json;
    const session = (n: number, type: string, ms: number, edits: Json[]): Json => ({ id: idOf(n), version: 1, type, parent_id: PLAN, parent_table: "block", start_time: String(ms), end_time: String(ms + 60_000), edits });
    const by = (type: string, id: string): Json => ({ type, authors: [{ id, table: id === BOT ? "bot" : "notion_user" }] });
    const all = navigableBlock.id !== PLAN ? [] : [session(91, "block-edited", T2, [by("block-created", ME), by("block-created", BOT), by("block-changed", ME)]), session(92, "page-locked", T1, [by("page-locked", ME)])];
    const shown = (startingAfterId ? all.slice(all.findIndex((one) => bare(one.id) === bare(startingAfterId)) + 1) : all).filter((one) => !authorId || one.edits.some((edit: Json) => edit.authors[0].id === authorId)).slice(0, (body as Json).limit);
    return { body: { activityIds: shown.map((one) => one.id), recordMap: { __version__: 3, activity: Object.fromEntries(shown.map((one) => [one.id, wrapped(one)])) } }, unchecked: true };
  });
  return state;
}
