import type { Fake } from "axi-site-kit/testing";
import { ANN, idOf, mapFor, may, ME, SPACE, wrapped } from "../search/fake.ts";

/* eslint-disable @typescript-eslint/no-explicit-any */
type Json = Record<string, any>;

const noteOf = (id: string): string => id.replace("0e0e", "0e0f");

export interface ActivityWorld {
  log: Array<{ id: string; at: number; by: string; page: string; edits: Json[] }>;
}

const text = (words: string): Json => ({ properties: { title: [[words]] } });

/** Two people on two pages, the newest first; and 60 older changes of one kind. The site leaves out one of every page of the log after it has counted. */
export default function install(fake: Fake): ActivityWorld {
  const docs = [{ id: idOf(1), title: "Garden" }, { id: idOf(2), title: "Mint", parent: idOf(1) }];
  const state: ActivityWorld = {
    log: [
      { id: idOf(10), at: may(20), by: ANN, page: idOf(2), edits: [{ type: "block-changed", block_data: { before: { block_value: text("Water it") }, after: { block_value: text("Water it twice") } } }] },
      { id: idOf(11), at: may(20) - 1000, by: ANN, page: idOf(2), edits: [{ type: "block-changed", block_data: { before: { block_value: text("Sun") }, after: { block_value: text("Sun and shade") } } }] },
      { id: idOf(12), at: may(19), by: ME, page: idOf(1), edits: [{ type: "comment-created", comment_data: { text: [["Is it ready?"]] } }] },
      { id: idOf(13), at: may(18), by: ME, page: idOf(1), edits: [{ type: "page-locked" }] },
      ...Array.from({ length: 60 }, (_, i) => ({ id: idOf(100 + i), at: may(10) - i * 3_600_000, by: ME, page: idOf(1), edits: [{ type: "block-created", block_data: { block_value: text(`Line ${i + 1}`) } }] })),
    ],
  };
  const records = (rows: ActivityWorld["log"]): Json => ({
    ...mapFor(docs, [idOf(1), idOf(2)]),
    activity: Object.fromEntries(rows.map((one) => [one.id, wrapped({ id: one.id, type: "block-edited", start_time: String(one.at), end_time: String(one.at), navigable_block_id: one.page, edits: one.edits.map((edit) => ({ ...edit, timestamp: one.at, authors: [{ id: one.by, table: "notion_user" }] })) })])),
    notion_user: { [ANN]: wrapped({ id: ANN, name: "Ann Herb" }) },
  });
  fake.handle("activity-log", ({ body }) => {
    const { limit, startingAfterId, navigableBlock, authorId } = body as Json;
    const fits = state.log.filter((one) => (!navigableBlock || one.page === navigableBlock.id) && (!authorId || one.by === authorId));
    const from = startingAfterId ? fits.findIndex((one) => one.id === startingAfterId) + 1 : 0;
    const rows = fits.slice(from, from + (limit > 10 ? limit - 1 : limit));
    return { body: { activityIds: rows.map((one) => one.id), recordMap: records(rows) }, unchecked: true };
  });
  fake.handle("followed-ids", ({ body }) => {
    const rows = (body as Json).readFilter === "unread" ? state.log.slice(0, 2) : [];
    return { body: { notificationIds: rows.map((one) => noteOf(one.id)), recordMap: { ...records(rows), notification: Object.fromEntries(rows.map((one) => [noteOf(one.id), { spaceId: SPACE, value: { value: { id: noteOf(one.id), activity_id: one.id }, role: "editor" } }])) } }, unchecked: true };
  });
  return state;
}
