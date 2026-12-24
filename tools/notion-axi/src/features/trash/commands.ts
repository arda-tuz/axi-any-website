import { cursorView, defineWrite, dict, dicts, flagInt, flagList, flagString, num, plural, preview, str, usage, view, type Command, type Dict, type Group, type Parsed } from "axi-site-kit";
import { api as base } from "../../api.ts";
import { needId, short } from "../../ids.ts";
import { userId, users } from "../../props.ts";
import { record, time, titleOf, sameColumns } from "../../records.ts";
import { found, resolve, searchBody, type Found } from "../../target.ts";
import { currentWorkspace } from "../../workspace.ts";
import { remember } from "../page/names.ts";
import { purgeAs, restoreAs } from "../page/write.ts";
import { api } from "./api.ts";

const BIN = "notion-axi";
const FILTERS = [
  { name: "by", type: "repeat", value: "<person>", desc: "Last edited by this person: name, email or `me`; repeat for more" },
  { name: "in", type: "repeat", value: "<page>", desc: "What stood somewhere below this page; repeat for more" },
  { name: "teamspace", type: "repeat", value: "<id>", desc: "Of this teamspace" },
] as const;

interface Hits {
  rows: Array<Found & { purgeable: boolean }>;
  total: number | undefined;
  /** How many hits the answer had, those that are gone already included. */
  hits: number;
  map: unknown;
}

/** The search of the trash window. A database block stands there without a name of its own: that is in its data source. */
async function look(parsed: Parsed, words: string, limit: number): Promise<Hits> {
  const [editedBy, ancestors] = await Promise.all([Promise.all(flagList(parsed, "by").map(userId)), Promise.all(flagList(parsed, "in").map(async (text) => (await resolve(text)).id))]);
  const inTeams = flagList(parsed, "teamspace").map((text) => needId(text, "a teamspace", `${BIN} list teamspaces`));
  const answer = dict(await base.call("find", { body: await searchBody(words, { limit, source: "trash", sort: words ? { field: "relevance" } : { field: "lastEdited", direction: "desc" }, filters: { isDeletedOnly: true, navigableBlockContentOnly: true, editedBy, ancestors, inTeams } }) }));
  const may = new Map(dicts(answer.results).map((hit) => [str(hit.id), hit.canDeleteFromTrash !== false]));
  // The index is some seconds behind: what is restored or gone already is left out.
  const rows = found(answer).filter((one) => one.record.alive === false).map((one) => ({ ...one, purgeable: may.get(one.id) !== false }));
  remember(rows);
  return { rows, total: num(answer.total), hits: dicts(answer.results).length, map: answer.recordMap };
}

const where = (map: unknown, block: Dict): string => {
  if (block.parent_table === "space") return "top level";
  const above = record(map, str(block.parent_table) as "block", str(block.parent_id));
  return above ? titleOf(above) : `${str(block.parent_table, "?")} ${short(str(block.parent_id))}`;
};

const list: Command = {
  spec: {
    path: "trash list",
    summary: "What was deleted, the last edited first; with words, the best match first",
    positionals: [{ name: "words", desc: "Words of the title or the content" }],
    flags: [...FILTERS, { name: "limit", type: "int", default: 20, value: "<n>", desc: "How many" }],
    examples: [`${BIN} trash`, `${BIN} trash "budget" --by me`],
    notes: ["Notion's index is some seconds behind: what was deleted just now may be missing"],
    screen: "list",
  },
  run: async (parsed) => {
    const words = (parsed.positionals[0] as string | undefined) ?? "";
    const limit = Math.max(1, flagInt(parsed, "limit") ?? 20);
    const { rows, total, hits, map } = await look(parsed, words, limit);
    const people = rows.length ? await users() : [];
    const shown = rows.slice(0, limit).map(({ id, title, type, record: block, purgeable }) => {
      const by = str(block.moved_to_trash_id);
      return { id: short(id), title: preview(title, 100), type, deleted: time(block.moved_to_trash_time), by: people.find((one) => one.id === by)?.name ?? (/[1-9a-f]/.test(by) ? short(by) : ""), was_in: preview(where(map, block), 60), ...(purgeable ? {} : { note: "you may not delete it for good" }) };
    });
    return {
      ...cursorView({
        name: "items",
        noun: "item",
        view: view("trash", words ? "best match first" : "last edited first"),
        rows: sameColumns(shown),
        ...(total === undefined ? {} : { total: Math.max(total - (hits - rows.length), shown.length) }),
        emptyScope: words || flagList(parsed, "by").length || flagList(parsed, "in").length || flagList(parsed, "teamspace").length ? "in the trash that match" : "in the trash",
        page: "https://app.notion.com",
        open: `${BIN} page get <id>`,
        help: [`\`${BIN} trash restore <id...>\` brings back, \`${BIN} trash purge <id...>\` deletes for good`, ...(shown.length ? [] : ["What was deleted a moment ago shows here after some seconds"])],
      }),
      ...(total !== undefined && total > hits && hits >= limit ? { showing: `the first ${shown.length}: \`--limit ${Math.min(total, limit * 5)}\` shows more` } : {}),
    };
  },
};

/** One request deletes this many at once. */
const AT_ONCE = 100;

const empty = defineWrite(api, {
  spec: {
    path: "trash empty",
    summary: "Delete everything in the trash for good, or all of it that the filters match",
    positionals: [],
    flags: [...FILTERS, { name: "words", type: "string", value: "<words>", desc: "Only what has these words" }],
    examples: [`${BIN} trash empty`, `${BIN} trash empty --in <page>`],
    notes: ["Nothing brings it back; `--dry-run` names what would go"],
  },
  noDiff: "the answer says of each one whether it is gone",
  plan: async (parsed) => {
    const [{ rows, total, hits }, { id: spaceId }] = await Promise.all([look(parsed, flagString(parsed, "words") ?? "", 1000), currentWorkspace()]);
    const [all, kept] = [rows.filter((one) => one.purgeable), rows.filter((one) => !one.purgeable)];
    if (!all.length) usage(rows.length ? "you may not delete any of this for good" : "nothing in the trash matches", [`\`${BIN} trash\` lists what is there`]);
    const parts = Array.from({ length: Math.ceil(all.length / AT_ONCE) }, (_, i) => all.slice(i * AT_ONCE, (i + 1) * AT_ONCE));
    const input = (part: typeof all): { body: Dict } => ({ body: { records: part.map(({ id }) => ({ table: "block", id, spaceId })), permanentlyDelete: true } });
    const names = all.slice(0, 30).map((one) => `${one.type} '${preview(one.title, 60)}' ${short(one.id)}`);
    const last = parts.at(-1) as typeof all;
    return {
      target: `the trash: ${names.join(", ")}${all.length > names.length ? `, and ${all.length - names.length} more` : ""}`,
      effect: `delete ${plural(all.length, "item")} for good`,
      ...(parts.length === 1 ? { operation: "delete-records", input: input(all) } : { steps: parts.map((part, i) => ({ says: `delete ${i * AT_ONCE + 1} to ${i * AT_ONCE + part.length}`, operation: "delete-records", input: input(part) })) }),
      done: `deleted ${plural(all.length, "item")} for good`,
      whole: true,
      after: (answer) => {
        const left = last.filter((one) => record(dict(answer).recordMap, "block", one.id));
        return { gone: String(all.length - left.length), ...(left.length ? { still_there: left.map((one) => `'${one.title}'`).join(", ") } : {}) };
      },
      help: [...(kept.length ? [`${plural(kept.length, "item")} stayed: you may not delete ${kept.length === 1 ? "it" : "them"} for good`] : []), ...((total ?? 0) > hits ? [`${(total as number) - hits} more may be there: run it again`] : [])],
    };
  },
});

const trash: Group = {
  name: "trash",
  summary: "What was deleted: list, restore, delete for good",
  subcommands: { list, restore: restoreAs("trash restore"), purge: purgeAs("trash purge"), empty },
  fallback: "list",
};

export default trash;
