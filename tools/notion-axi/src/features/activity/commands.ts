import { at, cursorView, dict, dicts, flagBool, flagInt, flagList, flagString, list, pageFlags, pagePaging, str, view, walkNotes, walkPages, type Command, type Dict } from "axi-site-kit";
import { link, short } from "../../ids.ts";
import { userId, users } from "../../props.ts";
import { plain, readRecords, record, recordsOf } from "../../records.ts";
import { site } from "../../site.ts";
import { resolve } from "../../target.ts";
import { currentUser, currentWorkspace } from "../../workspace.ts";
import { moment } from "../search/days.ts";
import { clip, flat, lean, mapOf, minute, nameOf, OPEN_PAGE } from "../search/places.ts";
import { repeat } from "../search/commands.ts";
import { api as inbox } from "../inbox/api.ts";
import { api } from "./api.ts";

const BIN = "notion-axi";

/** Records come with every change: 100 changes are 1 to 3 MB. */
const PART = 50;

interface Change extends Record<string, unknown> {
  id: string;
  ms: number;
  from: number;
  who: string;
  what: string;
  page: string;
  page_id: string;
  text: string[];
  changes: number;
}

/** What one edit says beyond its type: the text that is there now, a comment, the name of a property. */
function textOf(edit: Dict): string {
  const now = at(edit, "block_data.after.block_value.properties.title") ?? at(edit, "block_data.block_value.properties.title");
  const before = at(edit, "block_data.before.block_value.properties.title");
  const text = plain(now);
  if (now !== undefined && text === plain(before)) return "";
  return flat(text || plain(at(edit, "comment_data.text")) || str(at(edit, "collection_property_data.name")) || str(at(edit, "collection_view_data.name")) || plain(at(edit, "collection_data.name")));
}

function changeOf(map: unknown, one: Dict): Change {
  const edits = dicts(one.edits);
  const page = str(one.collection_row_id) || str(one.navigable_block_id) || str(at(edits[0], "top_level_block_id")) || str(at(edits[0], "navigable_block_id"));
  const collection = record(map, "collection", str(one.collection_id));
  const types = [...new Set(edits.map((edit) => str(edit.type)))];
  return {
    id: str(one.id),
    ms: Number(one.end_time) || 0,
    from: Number(one.start_time) || 0,
    who: [...new Set(edits.flatMap((edit) => dicts(edit.authors).map((author) => str(author.id))))].join(","),
    // The type of the whole says less than its edits: a `block-edited` can be a new block.
    what: (types.length ? types : [str(one.type)]).map((type) => type.replace(/-/g, " ")).join(", "),
    page: page ? nameOf(map, record(map, "block", page) ?? collection) : collection ? nameOf(map, collection) : "",
    page_id: page ? short(page) : one.collection_id ? short(str(one.collection_id)) : "",
    text: [...new Set(edits.map(textOf).filter(Boolean))],
    changes: edits.length || 1,
  };
}

/** Names for the ids of the people and bots; the workspace's list of people is asked for only when somebody else than this account did something. */
async function names(changes: Change[], maps: unknown[]): Promise<(ids: string) => string> {
  const known = new Map<string, string>();
  for (const map of maps) for (const table of ["notion_user", "bot"]) for (const one of recordsOf(map, table)) if (one.name) known.set(str(one.id), str(one.name));
  const me = await currentUser();
  known.set(me.id, me.name);
  const ids = new Set(changes.flatMap((one) => one.who.split(",").filter(Boolean)));
  if ([...ids].some((id) => !known.has(id) && !/^0{8}-/.test(id))) for (const one of await users().catch(() => [])) known.set(one.id, one.name);
  // A connection that is gone from the answers still has its record.
  const bots = [...ids].filter((id) => !known.has(id) && !/^0{8}-/.test(id));
  if (bots.length) (await readRecords(bots.map((id) => ({ table: "bot" as const, id }))).catch(() => [])).forEach((one, i) => void (one?.name && known.set(bots[i] as string, str(one.name))));
  return (who) => who.split(",").filter(Boolean).map((id) => known.get(id) ?? (/^0{8}-/.test(id) ? "an automation" : short(id))).join(", ");
}

/** Neighbours by the same person on the same page with the same kind of change are one row, as on the updates page. */
function joined(changes: Change[]): Change[] {
  const rows: Change[] = [];
  for (const one of changes) {
    const last = rows.at(-1);
    if (last && last.who === one.who && last.page_id === one.page_id && last.what === one.what) {
      last.changes += one.changes;
      last.from = one.from;
      last.text = [...new Set([...last.text, ...one.text])];
    } else rows.push({ ...one, text: [...one.text] });
  }
  return rows;
}

const activity: Command = {
  spec: {
    path: "activity",
    summary: "What changed in the workspace or on one page: when, by whom, what, with the text",
    positionals: [{ name: "page", desc: "Only this page: id, link or exact title" }],
    flags: [
      { name: "by", type: "string", value: "<me|name|email|id>", desc: "Only what this person did" },
      { name: "since", type: "string", value: "<when>", desc: "From then on: 2026-05-01, '2026-05-01 14:00', today, yesterday, 12h, 7d, 2w, 3m (UTC)" },
      { name: "until", type: "string", value: "<when>", desc: "Up to then" },
      { name: "type", type: "list", value: "<words>", desc: "Only changes whose kind has one of these words: created, deleted, comment, property, locked, ..." },
      { name: "following", type: "boolean", desc: "Changes of the pages this account follows, as on the updates page; nothing is marked as read" },
      { name: "each", type: "boolean", desc: "One row for every change, not one for those that belong together" },
      { name: "text", type: "int", value: "<n>", desc: "Length of the text (default 120)" },
      ...pageFlags("50 changes"),
      { name: "all", type: "boolean", desc: "Down to --since, or everything" },
    ],
    notes: ["`--limit` counts changes as the site keeps them; those that belong together are printed as one row"],
    examples: [`${BIN} activity --since today`, `${BIN} activity "Projects" --limit 20`, `${BIN} activity --by me --since 7d --type created`],
    screen: "list",
  },
  run: async (parsed) => {
    const spaceId = (await currentWorkspace()).id;
    const [target, author] = await Promise.all([parsed.positionals[0] ? resolve(parsed.positionals[0]) : undefined, flagString(parsed, "by") ? userId(flagString(parsed, "by") as string) : undefined]);
    const [from, to] = [flagString(parsed, "since"), flagString(parsed, "until")];
    const since = from ? moment(from, "since") : 0;
    const until = to ? moment(to, "until", true) : Infinity;
    const types = flagList(parsed, "type").map((one) => one.toLowerCase());
    const following = flagBool(parsed, "following");
    const paging = pagePaging(parsed);
    const maps: unknown[] = [];
    interface Part {
      rows: Change[];
      next?: string | undefined;
    }
    const log = async (cursor: string | null, missing: number | undefined): Promise<Part> => {
      const limit = types.length || since || to ? PART : Math.min(missing ?? PART, PART);
      const answer = dict(await api.call("activity-log", { body: { spaceId, limit, ...(cursor ? { startingAfterId: cursor } : {}), ...(target ? { navigableBlock: { id: target.id, spaceId } } : {}), ...(author ? { authorId: author } : {}) } }));
      const map = mapOf(answer);
      maps.push(map);
      const ids = list(answer.activityIds).map(String);
      const rows = ids.map((id) => record(map, "activity", id)).filter((one): one is Dict => one !== undefined).map((one) => changeOf(map, one));
      // The site orders by time and has no filter for it: below the first one that is too old, everything is.
      const old = (rows.at(-1)?.ms ?? Infinity) < since;
      // It leaves out what this account may not see after it has counted, so a short page is not the last one; an empty one is.
      return { rows, next: old ? undefined : ids.at(-1) };
    };
    const followed = async (): Promise<Part> => {
      const answers = await Promise.all((["unread", "read"] as const).map(async (readFilter) => dict(await inbox.call("notification-ids", { body: { spaceId, timestamp: Date.now(), type: "following", size: 100, readFilter } }))));
      const rows = answers.flatMap((answer) => {
        const map = mapOf(answer);
        maps.push(map);
        return list(answer.notificationIds).flatMap((id) => {
          const one = record(map, "activity", str(record(map, "notification", str(id))?.activity_id));
          return one ? [changeOf(map, one)] : [];
        });
      });
      return { rows: rows.sort((a, b) => b.ms - a.ms) };
    };
    const read = await walkPages<Part, Change>(site, {
      list: `activity ${JSON.stringify([target?.id, author, from, to, types, following])}`,
      limit: paging.limit ?? PART,
      after: paging.after,
      all: flagBool(parsed, "all"),
      ask: following ? followed : log,
      rows: (part) => part.rows,
      id: (one) => one.id,
      keep: (one) => one.ms >= since && one.ms <= until && (!types.length || types.some((type) => one.what.includes(type))) && (!following || ((!target || one.page_id === short(target.id)) && (!author || one.who.split(",").includes(author)))),
      next: (part) => part.next,
    });
    const whole = flagBool(parsed, "each") ? read.rows : joined(read.rows);
    const name = await names(whole, maps);
    const length = flagInt(parsed, "text") ?? 120;
    const rows = whole.map((one) => ({ when: minute(one.ms), who: name(one.who), what: one.what, page: one.page, text: clip(one.text.join(" | "), length), changes: one.changes, page_id: one.page_id }));
    const said = [target ? `on '${target.title ?? (rows.find((one) => one.page_id === short(target.id))?.page || short(target.id))}'` : following ? "on followed pages" : "in the workspace", ...(flagString(parsed, "by") ? [`by ${flagString(parsed, "by")}`] : []), ...(from ? [`since ${from}`] : []), ...(to ? [`until ${to}`] : []), ...(types.length ? [`of the kind ${types.join(" or ")}`] : [])].join(" ");
    const { left_out: _, ...notes } = walkNotes(read) as Record<string, string | number>;
    return cursorView({ name: "activity", noun: "row", view: view(`changes ${said}`, "newest first; times in UTC"), page: target ? link(target.id) : "https://app.notion.com/", open: OPEN_PAGE.replace("<id>", "<page_id>"), rows: lean(rows, { text: "", ...(target ? { page: rows[0]?.page ?? "", page_id: rows[0]?.page_id ?? "" } : {}) }), total: !paging.after && !read.next ? rows.length : undefined, after: paging.after, next: read.next, moreCommand: repeat(parsed, "activity"), emptyScope: `of changes ${said}`, extra: notes });
  },
};

export default activity;
