import { at, cursorView, defineWrite, dict, dicts, fail, flagBool, flagInt, flagList, head, list as listOf, moves, pageFlags, pagePaging, place, str, usage, view as heading, walkNotes, walkPages, type Command, type Dict, type Group, type Output, type Parsed, type State } from "axi-site-kit";
import { parseRef, short } from "../../ids.ts";
import { plain, readRecords, record, recordsOf, time, transaction, type Change } from "../../records.ts";
import { site } from "../../site.ts";
import { currentWorkspace } from "../../workspace.ts";
import { clip, flat, lean, minute, nameOf } from "../search/places.ts";
import { api } from "./api.ts";

const BIN = "notion-axi";
const INBOX = "https://app.notion.com/";
const TABS = `all (default), \`--unread\`, \`--archived\`, \`--mentions\`, \`--comments\`; changes of followed pages: \`${BIN} activity --following\``;

/** Rich text with the names of the pages and people it mentions, from the records that came along. */
function words(value: unknown, map: unknown): string {
  return flat(
    listOf(value)
      .map((piece) => {
        const [text, marks] = listOf(piece);
        const mark = listOf(marks).map(listOf).find(([kind]) => kind === "p" || kind === "u");
        if (text !== "‣" || !mark) return plain([piece]);
        const id = str(mark[1]);
        const held = record(map, mark[0] === "p" ? "block" : "notion_user", id);
        return held ? (mark[0] === "p" ? `'${nameOf(map, held)}'` : str(held.name, short(id))) : short(id);
      })
      .join(""),
  );
}

export interface Note extends Record<string, unknown> {
  id: string;
}

/** Every notification of an answer as a row. The page leaves out some it has no words for; their records are there, so they are rows too. */
export function notes(answer: Dict): Note[] {
  const map = answer.recordMap;
  const rows = dicts(answer.notifications).map((one) => {
    const id = str(one.notificationId);
    const url = str(at(one, "primaryAction.url"));
    return row(id, record(map, "notification", id), { what: words(one.title, map), text: words(one.body, map), type: str(at(one, "activity.type"), str(one.type)), url, at: one.end_time, more: listOf(one.childNotificationIds).length });
  });
  const shown = new Set(dicts(answer.notifications).flatMap((one) => [str(one.notificationId), ...listOf(one.childNotificationIds).map(String)]));
  const silent = recordsOf(map, "notification").filter((one) => !shown.has(str(one.id)) && !one.parent_notification_id && !one.invalid);
  return [...rows, ...silent.map((one) => row(str(one.id), one, { what: str(one.type).replace(/-/g, " "), text: "", type: str(one.type), url: one.navigable_block_id ? short(str(one.navigable_block_id)) : "", at: one.end_time, more: 0 }))].sort((a, b) => Number(b.ms) - Number(a.ms));
}

function row(id: string, held: Dict | undefined, one: { what: string; text: string; type: string; url: string; at: unknown; more: number }): Note {
  const ms = Number(one.at ?? held?.end_time) || 0;
  return { state: held?.archived_at ? "archived" : held && !held.read ? "unread" : "", when: minute(ms), what: one.what, text: one.text, page: parseRef(one.url)?.id ? short(parseRef(one.url)?.id as string) : one.url, id: short(id), type: one.type, url: one.url, ms, more: one.more };
}

type Kind = "unread_and_read" | "unread_only" | "archived";

async function ask(type: Kind, size: number, filterTypes: string[] = []): Promise<Dict> {
  return dict(await api.call("notifications", { body: { spaceId: (await currentWorkspace()).id, size, type, locale: "en-US", ...(filterTypes.length ? { filterTypes } : {}) } }));
}

/** The number on the bell, and what followed pages have. */
export async function unread(): Promise<{ inbox: number; following: number }> {
  const answer = dict(await api.call("unread-count", { body: { spaceId: (await currentWorkspace()).id, bypassCache: true } }));
  return { inbox: Number(answer.mentions) || 0, following: Number(answer.following) || 0 };
}

export const newest = async (size: number): Promise<Note[]> => notes(await ask("unread_only", size));

const list: Command = {
  spec: {
    path: "inbox list",
    summary: "The notifications of the inbox: what happened, by whom, on which page, with the text; the unread ones on top. Nothing is marked as read",
    flags: [
      { name: "unread", type: "boolean", desc: "Unread ones only" },
      { name: "archived", type: "boolean", desc: "Archived ones" },
      { name: "mentions", type: "boolean", desc: "Only where somebody mentioned this account" },
      { name: "comments", type: "boolean", desc: "Only comments" },
      { name: "type", type: "list", value: "<type>", desc: "Only these types, as `--fields type` names them: commented, user-invited, reminder, access-requested, import-completed, ..." },
      { name: "fields", type: "list", value: "<columns>", choices: ["state", "when", "what", "text", "page", "id", "type", "url"], desc: "Columns" },
      { name: "text", type: "int", value: "<n>", desc: "Length of the text (default 160)" },
      ...pageFlags("20 notifications"),
    ],
    examples: [`${BIN} inbox`, `${BIN} inbox --unread --limit 5`, `${BIN} inbox --archived --type commented`],
    screen: "list",
  },
  run: async (parsed) => {
    const kind: Kind = flagBool(parsed, "archived") ? "archived" : flagBool(parsed, "unread") ? "unread_only" : "unread_and_read";
    if (flagBool(parsed, "archived") && flagBool(parsed, "unread")) usage("--unread and --archived: one of them");
    const only = ["mentions", "comments"].filter((name) => flagBool(parsed, name));
    const types = flagList(parsed, "type");
    const length = flagInt(parsed, "text") ?? 160;
    const paging = pagePaging(parsed);
    interface Part {
      answer: Dict;
      size: number;
      after: { n: number; id: string };
    }
    const all = (part: Part): Note[] => {
      const rows = notes(part.answer);
      const place = rows.findIndex((one) => one.id === part.after.id);
      return part.after.n ? rows.slice(place < 0 ? part.after.n : place + 1) : rows;
    };
    const read = await walkPages<Part, Note>(site, {
      list: `inbox ${kind} ${only.join()} ${types.join()}`,
      limit: paging.limit ?? 20,
      after: paging.after,
      // The site has no way to ask for the notifications below others: a longer list is asked for, and it goes on after the last one.
      ask: async (cursor, missing) => {
        const [n, id] = (cursor ?? "0.").split(".");
        const after = { n: Number(n), id: id ?? "" };
        const size = after.n + Math.max(types.length ? 100 : 0, missing ?? 20);
        return { answer: await ask(kind, size, only), size, after };
      },
      rows: all,
      id: (one) => one.id,
      keep: (one) => !types.length || types.includes(String(one.type)),
      next: (part) => {
        const last = all(part).at(-1);
        return at(part.answer, "cursor.hasMore") && last ? `${notes(part.answer).length}.${last.id}` : undefined;
      },
    });
    const fields = flagList(parsed, "fields");
    const wanted = fields.length ? [...new Set([...fields, "id"])] : ["state", "when", "what", "text", "page", "id"];
    const sorted = [...read.rows.filter((one) => one.state === "unread"), ...read.rows.filter((one) => one.state !== "unread")];
    const rows = sorted.map((one) => Object.fromEntries(wanted.map((name) => [name, name === "text" ? clip(String(one.text), length) : one[name]])));
    const said = [kind === "archived" ? "archived" : kind === "unread_only" ? "unread" : "", ...only, ...types].filter(Boolean).join(", ");
    return cursorView({ name: "notifications", noun: "notification", view: heading(`inbox${said ? `, ${said} only` : ""}`, `${kind === "unread_and_read" ? "unread on top, " : ""}newest first; times in UTC`), page: INBOX, tabs: TABS, open: `${BIN} inbox view <id>`, rows: lean(rows, fields.length ? {} : { state: "", text: "", page: "" }), total: !paging.after && !read.next ? rows.length : undefined, after: paging.after, next: read.next, moreCommand: `${BIN} inbox${kind === "archived" ? " --archived" : kind === "unread_only" ? " --unread" : ""}${only.map((one) => ` --${one}`).join("")}${types.length ? ` --type ${types.join(",")}` : ""}`, emptyScope: `${said ? `(${said}) ` : ""}in the inbox`, extra: walkNotes(read) });
  },
};

const idOf = (text: string): string => parseRef(text)?.id ?? usage(`'${text}' is no id of a notification`, [`\`${BIN} inbox\` prints them`]);

const view: Command = {
  spec: { path: "inbox view", summary: "One notification with its whole text; it stays unread", positionals: [{ name: "id", desc: "Its id, from `inbox`", required: true }], examples: [`${BIN} inbox view <id>`], screen: "item" },
  run: async (parsed) => {
    const id = idOf(parsed.positionals[0] as string);
    for (const kind of ["unread_and_read", "archived"] as const) {
      const answer = await ask(kind, 500);
      const one = notes(answer).find((note) => note.id === short(id));
      if (!one) continue;
      const map = answer.recordMap;
      const raw = dicts(answer.notifications).find((note) => note.notificationId === id);
      // A group holds several comments; the inbox shows the newest one only.
      const comments = [id, ...listOf(raw?.childNotificationIds).map(String)]
        .map((each) => record(map, "notification", each))
        .flatMap((note) => dicts(record(map, "activity", str(note?.activity_id))?.edits))
        .flatMap((edit) => {
          const text = words(at(edit, "comment_data.text") ?? record(map, "comment", str(edit.comment_id))?.text, map);
          return text && text !== one.text ? [{ when: minute(edit.timestamp), who: str(record(map, "notion_user", str(at(edit, "authors.0.id")))?.name), text }] : [];
        });
      return { ...head(heading(`notification ${short(id)}`), { page: String(one.url).startsWith("http") ? String(one.url) : INBOX }), ...place(site, short(id)), state: one.state || "read", when: time(one.ms), what: one.what, text: one.text, type: one.type, ...(one.page ? { page_id: one.page } : {}), ...(comments.length ? { more: comments } : {}), ...moves([{ action: one.state === "unread" ? "mark it as read" : "mark it as unread", command: `${BIN} inbox ${one.state === "unread" ? "read" : "unread"} ${short(id)}` }, { action: one.state === "archived" ? "put it back into the inbox" : "archive it", command: `${BIN} inbox ${one.state === "archived" ? "unarchive" : "archive"} ${short(id)}` }]) } as Output;
    }
    return fail("NOT_FOUND", `no notification ${short(id)} among the newest 500 of the inbox or the archive`, [`\`${BIN} inbox\` lists them`]);
  },
};

const stateOf = (held: Dict | undefined): string => (!held ? "gone" : held.archived_at ? "archived" : held.read ? "read" : "unread");

interface Mark {
  name: string;
  summary: string;
  /** What `stateOf` says afterwards. */
  state: string;
  args: () => Dict;
  /** Which ones `--all` means. */
  all?: "unread" | "every";
}

/** The page asks for 500 at a time until fewer come. */
const PART = 500;

async function idsFor(type: "mentions" | "following", readFilter: "unread" | "read"): Promise<string[]> {
  const spaceId = (await currentWorkspace()).id;
  const found = new Set<string>();
  let timestamp = Date.now();
  for (;;) {
    const answer = dict(await api.call("notification-ids", { body: { spaceId, timestamp, type, size: PART, readFilter } }));
    const ids = listOf(answer.notificationIds).map(String);
    const before = found.size;
    ids.forEach((id) => found.add(id));
    const oldest = Math.min(...ids.map((id) => Number(record(answer.recordMap, "notification", id)?.end_time) || Infinity));
    if (ids.length < PART || found.size === before || !Number.isFinite(oldest)) return [...found];
    timestamp = oldest;
  }
}

const mark = ({ name, summary, state, args, all }: Mark): Command =>
  defineWrite(api, {
    spec: {
      path: `inbox ${name}`,
      summary,
      positionals: [{ name: "id", desc: `Notifications, by their ids from \`inbox\`${all ? "; none with --all" : ""}`, variadic: true }],
      flags: all ? [{ name: "all", type: "boolean", desc: all === "unread" ? "Every unread one of the inbox" : "Every one of the inbox, read or not" }, { name: "following", type: "boolean", desc: "With --all: those of followed pages instead of the inbox" }] : [],
      examples: [`${BIN} inbox ${name} <id> <id>`, ...(all ? [`${BIN} inbox ${name} --all`] : [])],
    },
    plan: async (parsed) => {
      const everything = Boolean(all) && flagBool(parsed, "all");
      if (everything === parsed.positionals.length > 0) usage(`name the notifications${all ? ", or --all" : ""}`, [`\`${BIN} inbox\` lists them with their ids`]);
      const type = flagBool(parsed, "following") ? "following" : "mentions";
      if (type === "following" && !everything) usage("--following goes with --all");
      const given = everything ? (await Promise.all((all === "every" ? (["unread", "read"] as const) : (["unread"] as const)).map((filter) => idsFor(type, filter)))).flat() : parsed.positionals.map(idOf);
      const ids = [...new Set(given)];
      const held = ids.length ? await readRecords(ids.map((id) => ({ table: "notification", id }))) : [];
      ids.forEach((id, i) => held[i] ?? (everything || fail("NOT_FOUND", `no notification ${short(id)}`, [`\`${BIN} inbox\` lists them`])));
      // A row of the inbox can stand for several notifications, which the page changes with it.
      const below = held.flatMap((one) => listOf(one?.child_notification_ids).map(String)).filter((id) => !ids.includes(id));
      const changes: Change[] = [...ids, ...new Set(below)].map((id) => ({ table: "notification", id, command: "update", args: args() }));
      const read = async (): Promise<State> => {
        const now = await readRecords(ids.map((id) => ({ table: "notification", id })));
        return summed(ids, now);
      };
      // One line for each of a few, a number for many.
      const summed = (names: string[], records: Array<Dict | undefined>): State => {
        if (!everything) return Object.fromEntries(names.map((id, i) => [short(id), stateOf(records[i])]));
        const states = records.map(stateOf);
        return Object.fromEntries(["unread", "read", "archived"].map((one) => [one, String(states.filter((each) => each === one).length)]));
      };
      const wanted: State = everything ? { [state]: String(ids.length) } : Object.fromEntries(ids.map((id) => [short(id), state]));
      const what = everything ? `${ids.length} notification${ids.length === 1 ? "" : "s"} of ${type === "following" ? "followed pages" : "the inbox"}` : `notification${ids.length === 1 ? "" : "s"} ${ids.map(short).join(", ")}`;
      const verb = { read: "marked as read", unread: "marked as unread", archive: "archived", unarchive: "put back into the inbox" }[name] as string;
      return {
        target: `the inbox of this account in this workspace`,
        effect: `${what} ${verb}`,
        operation: "transact",
        input: { body: await transaction(changes) },
        done: `${what} ${verb}`,
        sets: wanted,
        first: summed(ids, held),
        read,
        noop: (before) => (!ids.length ? `there is nothing to change: no ${all === "unread" ? "unread " : ""}notification` : Object.entries(wanted).every(([key, value]) => before[key] === value) ? `${what}: already so` : undefined),
        check: `${BIN} inbox${state === "archived" ? " --archived" : ""}`,
      };
    },
  });

const inbox: Group = {
  name: "inbox",
  summary: "Notifications: read them (nothing is marked by reading), mark as read or unread, archive, one or all",
  fallback: "list",
  subcommands: {
    list,
    view,
    read: mark({ name: "read", summary: "Mark notifications as read", state: "read", args: () => ({ read: true }), all: "unread" }),
    unread: mark({ name: "unread", summary: "Mark notifications as unread", state: "unread", args: () => ({ read: false, visited: false }) }),
    archive: mark({ name: "archive", summary: "Archive notifications, which marks them as read too", state: "archived", args: () => ({ visited: true, archived_at: Date.now(), read: true }), all: "every" }),
    unarchive: mark({ name: "unarchive", summary: "Put archived notifications back into the inbox", state: "read", args: () => ({ visited: false, archived_at: null }) }),
  },
};

export default inbox;
