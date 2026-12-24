import type { Fake } from "axi-site-kit/testing";
import { ANN, idOf, mapFor, may, ME, SPACE, wrapped } from "../search/fake.ts";

/* eslint-disable @typescript-eslint/no-explicit-any */
type Json = Record<string, any>;

interface Note {
  id: string;
  type: string;
  text: string;
  at: number;
  read: boolean;
  visited: boolean;
  archived_at: number | null;
  channel: "mentions" | "following";
  children?: string[];
  parent?: string;
  /** The page has no words for it: it is in the records only. */
  silent?: boolean;
}

export interface InboxWorld {
  notes: Note[];
}

/** An inbox with a group of two comments, a notification without words, and 25 old ones that are read. */
export default function install(fake: Fake): InboxWorld {
  const docs = [{ id: idOf(1), title: "Garden" }];
  const note = (n: number, one: Partial<Note>): Note => ({ id: idOf(n), type: "commented", text: "", at: may(20) - n * 60_000, read: false, visited: false, archived_at: null, channel: "mentions", ...one });
  const state: InboxWorld = {
    notes: [
      note(10, { text: `Is the mint for the ${"long ".repeat(50)}table?`, type: "comment-page-group", children: [idOf(11), idOf(12)] }),
      note(11, { text: "Is the mint ready?", parent: idOf(10) }),
      note(12, { text: "It needs water", parent: idOf(10), read: true }),
      note(13, { text: "", type: "access-requested", silent: true, read: true }),
      note(14, { text: "garden.csv was imported", type: "import-completed" }),
      note(15, { text: "You put it away", archived_at: may(19), read: true, visited: true }),
      note(16, { text: "", type: "block-edited", channel: "following" }),
      ...Array.from({ length: 25 }, (_, i) => note(100 + i, { text: `Old ${i + 1}`, read: true })),
    ],
  };
  const held = (one: Note): Json => ({ id: one.id, version: 1, user_id: ME, activity_id: `0e0e0000-0000-4000-9000-${one.id.slice(-12)}`, received: true, read: one.read, emailed: false, invalid: false, visited: one.visited, space_id: SPACE, navigable_block_id: idOf(1), end_time: String(one.at), type: one.type, channel: one.channel, ...(one.archived_at ? { archived_at: one.archived_at } : {}), ...(one.children ? { child_notification_ids: one.children } : {}), ...(one.parent ? { parent_notification_id: one.parent } : {}) });
  const maps = (notes: Note[]): Json => ({
    ...mapFor(docs, [idOf(1)]),
    notification: Object.fromEntries(notes.map((one) => [one.id, wrapped(held(one))])),
    activity: Object.fromEntries(notes.map((one) => [held(one).activity_id, wrapped({ id: held(one).activity_id, type: one.type, edits: [{ type: "comment-created", timestamp: one.at, authors: [{ id: ANN, table: "notion_user" }], comment_data: { text: [[one.text]] } }] })])),
    notion_user: { [ANN]: wrapped({ id: ANN, name: "Ann Herb" }) },
  });
  fake.handle("notifications", ({ body }) => {
    const { type, size, filterTypes } = body as Json;
    const fits = state.notes.filter((one) => one.channel === "mentions" && !one.parent && (type === "archived" ? one.archived_at : !one.archived_at) && (type !== "unread_only" || !one.read) && (!filterTypes || (filterTypes.includes("comments") && one.type.startsWith("comment")) || (filterTypes.includes("mentions") && one.type === "user-mentioned")));
    const shown = fits.slice(0, size);
    const with_children = state.notes.filter((one) => shown.includes(one) || shown.some((parent) => parent.children?.includes(one.id)));
    return {
      body: {
        notifications: shown.filter((one) => !one.silent).map((one) => ({ type: one.type, notificationId: one.id, end_time: one.at, activity: { id: held(one).activity_id, type: one.type }, actors: [{ name: "Ann Herb" }], title: [["Ann Herb", [["b"]]], [" commented in "], ["‣", [["p", idOf(1), SPACE]]]], body: one.text ? [[one.text]] : [], primaryAction: { type: "url", url: `https://app.notion.com/p/Garden-${idOf(1).replace(/-/g, "")}?d=1` }, ...(one.children ? { childNotificationIds: one.children } : {}) })),
        cursor: { type: "flag", hasMore: fits.length > size },
        recordMap: maps(with_children),
      },
      unchecked: true,
    };
  });
  const open = (channel: string, read: boolean): Note[] => state.notes.filter((one) => one.channel === channel && one.read === read && !one.archived_at);
  fake.handle("unread-count", () => ({ body: { mentions: open("mentions", false).filter((one) => !one.parent).length, following: open("following", false).length, nonMentions: 0 }, unchecked: true }));
  fake.handle("notification-ids", ({ body }) => {
    const { type, readFilter, size, timestamp } = body as Json;
    const notes = open(type, readFilter === "read").filter((one) => one.at < timestamp).slice(0, size);
    return { body: { notificationIds: notes.map((one) => one.id), recordMap: maps(notes) }, unchecked: true };
  });
  fake.handle("records", ({ body }) => {
    const ids = (body as Json).requests.filter((one: Json) => one.pointer.table === "notification").map((one: Json) => one.pointer.id);
    return ids.length ? { body: { recordMap: maps(state.notes.filter((one) => ids.includes(one.id))) }, unchecked: true } : undefined;
  });
  fake.handle("transact", ({ body }) => {
    const operations = (body as Json).transactions.flatMap((one: Json) => one.operations).filter((one: Json) => one.pointer.table === "notification");
    for (const { pointer, args } of operations) Object.assign(state.notes.find((one) => one.id === pointer.id) ?? {}, args);
    return operations.length ? { body: {} } : undefined;
  });
  return state;
}
