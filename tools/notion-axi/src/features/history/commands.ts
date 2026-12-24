import { at, cursorView, defineWrite, dict, dicts, fail, flagBool, flagInt, flagList, flagString, head, list, moves, plural, preview, str, usage, view, type Command, type Dict, type Group, type State } from "axi-site-kit";
import { link, short, uuid } from "../../ids.ts";
import { shortFiles } from "../page/files.ts";
import { userId, users } from "../../props.ts";
import { inOrder, needRecord, plain, readRecords, time, titleOf, sameColumns } from "../../records.ts";
import { targetOf } from "../../target.ts";
import { callTool } from "../../tools.ts";
import { currentWorkspace } from "../../workspace.ts";
import { cutAt, sectionOf } from "../page/markdown.ts";
import { say, titleKept } from "../page/names.ts";
import { api } from "./api.ts";

const BIN = "notion-axi";
const UNKNOWN = /<unknown url="[^"]*?#?([0-9a-f]{32})"[^>]*\/?>/g;
const PAGE = { name: "page", desc: "The page or database: its id, link or exact title", required: true } as const;
const AT = { name: "at", type: "string", value: "<time>", required: true, desc: "The moment: `2026-05-01 14:30` (UTC), `2026-05-01T14:30:05+03:00`, or `2h`, `3d` ago; `history times` lists them" } as const;
const CUT = 24_000;
const UNIT = { m: 60_000, h: 3_600_000, d: 86_400_000, w: 604_800_000 } as const;

/** A time as a person gives it. Without a zone it is UTC, as every time this tool prints. */
function moment(text: string, flag: string): number {
  const ago = /^(\d+)\s*([mhdw])(?: ago)?$/.exec(text.trim());
  if (ago) return Date.now() - Number(ago[1]) * UNIT[ago[2] as keyof typeof UNIT];
  if (/^\d{12,14}$/.test(text)) return Number(text);
  const parts = /^(\d{4}-\d{2}-\d{2})(?:[T ](\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?)\s*(Z|UTC|[+-]\d{2}:?\d{2})?)?$/i.exec(text.trim());
  const ms = parts ? Date.parse(`${parts[1]}T${parts[2] ?? "00:00"}${!parts[3] || /utc|z/i.test(parts[3]) ? "Z" : parts[3]}`) : Number.NaN;
  if (Number.isNaN(ms)) usage(`--${flag} '${text}' is no time`, ["`2026-05-01`, `2026-05-01 14:30` (UTC), `2026-05-01T14:30:05+03:00`, or `90m`, `2h`, `3d`, `2w` ago"]);
  return ms;
}
/** A time of `history times` is printed to the second; what happened in that second belongs to it. */
const iso = (ms: number): string => new Date(ms).toISOString();
const exact = (ms: number): string => iso(ms).replace(/\.000Z$/, "Z");
const upTo = (text: string, ms: number): number => (/T\d{2}:\d{2}:\d{2}(Z|$)|\d{2}:\d{2}:\d{2}$/.test(text) && ms % 1000 === 0 ? ms + 999 : ms);
const momentAt = (text: string): number => Math.min(Date.now(), upTo(text, moment(text, "at")));

const names = async (): Promise<Map<string, string>> => new Map((await users()).map((one) => [one.id, one.name]));

const textOf = (value: unknown): string => (typeof value === "string" ? value : value === undefined || value === null ? "" : Object.entries(dict(value)).map(([name, one]) => `${name}: ${typeof one === "string" ? one : JSON.stringify(one)}`).join("; ") || JSON.stringify(value));

const changes: Command = {
  spec: {
    path: "history changes",
    summary: "What changed on a page or database, before and after, when and by whom; the last day if no time is given",
    positionals: [PAGE],
    flags: [
      { name: "since", type: "string", value: "<time>", desc: "From this time on: `2026-05-01`, `3d` (default: a day before the end)" },
      { name: "until", type: "string", value: "<time>", desc: "Up to this time (default: now)" },
      { name: "by", type: "repeat", value: "<person>", desc: "Only what this person changed: name, email or `me`" },
      { name: "source", type: "list", choices: ["notion_ai", "custom_agent", "mcp", "database_automation"], value: "<sources>", desc: "Only what was changed through these" },
      { name: "limit", type: "int", default: 50, value: "<n>", desc: "How many changes to show" },
      { name: "full", type: "boolean", desc: "Long texts uncut" },
    ],
    examples: [`${BIN} history <page>`, `${BIN} history <page> --since 7d --source mcp,notion_ai`],
    screen: "list",
  },
  run: async (parsed) => {
    const { id } = await targetOf(parsed);
    const [since, until] = ["since", "until"].map((name) => flagString(parsed, name));
    const [start, end] = [since === undefined ? undefined : moment(since, "since"), until === undefined ? undefined : moment(until, "until")];
    const [by, sources] = [await Promise.all(flagList(parsed, "by").map(userId)), flagList(parsed, "source")];
    const answer = await callTool("mcp-get-version-changes", { page: id, ...(start === undefined ? {} : { start_time: iso(start) }), ...(end === undefined ? {} : { end_time: iso(end) }), ...(by.length ? { authors: by.map((one) => `user://${one}`) } : {}), ...(sources.length ? { sources } : {}) });
    const people = new Map(dicts(answer.authors).map((one) => [str(one.url), str(one.name)]));
    const limit = Math.max(1, flagInt(parsed, "limit") ?? 50);
    const size = flagBool(parsed, "full") ? 1_000_000 : 300;
    const all = dicts(answer.changes);
    // What Notion has no words for (a row of a table) it names by its address: its record has the words.
    const nameless = [...new Set(all.slice(0, limit).flatMap((one) => [...`${textOf(one.before)} ${textOf(one.after)}`.matchAll(UNKNOWN)].map((hit) => uuid(hit[1] as string))))];
    const held = nameless.length ? await readRecords(nameless.map((one) => ({ table: "block" as const, id: one }))).catch(() => []) : [];
    const words = new Map(nameless.map((one, i) => [short(one), held[i] ? `${str(held[i]?.type).replace(/_/g, " ")}: ${Object.values(dict(held[i]?.properties)).map(plain).join(" | ")}` : `block ${short(one)}`]));
    const written = (text: string): string => shortFiles(text.replace(UNKNOWN, (_, block: string) => words.get(short(block)) ?? `block ${block}`));
    const rows = all.slice(0, limit).map((one) => {
      const who = [...new Set(dicts(one.contributors).map((person) => {
        const name = people.get(str(person.author, str(person.triggered_by)));
        const through = str(person.source_name, str(person.source));
        return name && through ? `${name} through ${through}` : name || through || str(person.author);
      }))].join(", ");
      const [before, after] = [written(textOf(one.before)), written(textOf(one.after))];
      return { time: exact(Date.parse(str(one.last_edit_time))), what: `${str(one.type)} ${str(one.action)}`, by: who, ...(one.title && one.type !== "block" ? { title: str(one.title) } : {}), ...(before ? { before: preview(before, size) } : {}), ...(after ? { after: preview(after, size) } : {}) };
    });
    return {
      ...head(view(`changes of ${titleKept(id) ? `'${titleKept(id)}'` : "a page"}`, "newest first"), { page: str(answer.url, link(id)) }),
      from: time(Date.parse(str(answer.start_time))),
      to: time(Date.parse(str(answer.end_time))),
      count: all.length > rows.length ? `${rows.length} of ${plural(all.length, "change")} shown: \`--limit ${all.length}\` for all` : plural(all.length, "change"),
      ...(rows.length ? { changes: sameColumns(rows) } : { changes: `0 changes in this time${by.length || sources.length ? " by those" : ""}` }),
      ...(all.length && all.every((one) => one.action === "added") ? { note: "only additions: Notion compares the end of this time with its start, and what did not exist then counts as added, however often it changed since; a later --since shows changes" } : {}),
      ...(answer.truncated || answer.has_more ? { more: "Notion left out some: ask for a shorter time" } : {}),
      ...moves([{ action: "see the page as it was", command: `${BIN} history show ${short(id)} --at <time>` }, { action: "put it back", command: `${BIN} history restore ${short(id)} --at <time>` }]),
    };
  },
};

const times: Command = {
  spec: {
    path: "history times",
    summary: "The versions of a page as its history window lists them: when, who, how many blocks, and their names",
    positionals: [PAGE],
    flags: [
      { name: "named", type: "boolean", desc: "Only the versions that have a name" },
      { name: "limit", type: "int", default: 30, value: "<n>", desc: "How many" },
      { name: "after", type: "string", value: "<cursor>", desc: "Go on below an earlier list" },
    ],
    examples: [`${BIN} history times <page>`, `${BIN} history times <page> --named`],
    screen: "list",
  },
  run: async (parsed) => {
    const { id } = await targetOf(parsed);
    const spaceId = (await currentWorkspace()).id;
    const [only, limit, after] = [flagBool(parsed, "named"), Math.max(1, flagInt(parsed, "limit") ?? 30), flagString(parsed, "after")];
    const key = { groupingKey: id, spaceId };
    const [line, marked, people] = await Promise.all([only ? ({} as Dict) : api.call("history-times", { body: { ...key, ...(after ? { cursor: after } : {}) } }).then(dict), api.call("history-names", { body: key }).then(dict), names()]);
    const named = new Map(dicts(marked.bookmarks).map((one) => [Number(one.timestampMs), str(one.name, "(kept, without a name)")]));
    const surroundings = { page: link(id), open: `${BIN} history show ${short(id)} --at <time>` };
    if (only) {
      const rows = [...named].sort((a, b) => b[0] - a[0]).map(([ms, name]) => ({ time: iso(ms), name }));
      return cursorView({ name: "versions", noun: "version", view: view("named versions", "newest first"), rows: rows.slice(0, limit), total: rows.length, emptyScope: "with a name", ...surroundings });
    }
    // One change of several blocks is one version.
    const groups = new Map<number, { who: Set<string>; blocks: Set<string> }>();
    for (const one of dicts(line.entries)) {
      const group = groups.get(Number(one.timestamp)) ?? { who: new Set(), blocks: new Set() };
      const author = str(at(one, "author.id"));
      group.who.add(people.get(author) ?? (at(one, "author.table") === "bot" ? "a connection" : short(author)));
      group.blocks.add(str(one.recordId));
      groups.set(Number(one.timestamp), group);
    }
    const rows = [...groups].map(([ms, group]) => ({ time: iso(ms), by: [...group.who].join(", "), blocks: group.blocks.size, ...(named.has(ms) ? { name: named.get(ms) as string } : {}) }));
    const next = str(line.nextCursor);
    return {
      ...cursorView({
      name: "versions",
      noun: "version",
      view: view(`versions of ${titleKept(id) ? `'${titleKept(id)}'` : "a page"}`, "newest first"),
      rows: rows.slice(0, limit),
      ...(next || after ? {} : { total: rows.length }),
      after,
      next: rows.length <= limit ? next || undefined : undefined,
      emptyScope: "in its history",
      moreCommand: `${BIN} history times ${short(id)}`,
        ...surroundings,
      }),
      ...(rows.length > limit ? { showing: `the newest ${limit}: \`--limit ${rows.length}\` shows ${rows.length - limit} more${next ? ", and there are older ones" : ""}` } : {}),
    };
  },
};

/** Several values of a cell come as JSON in a text. */
function cell(value: unknown): unknown {
  if (value === "__YES__" || value === "__NO__") return value === "__YES__" ? "yes" : "no";
  try {
    const many: unknown = typeof value === "string" && value.startsWith("[") ? JSON.parse(value) : undefined;
    return Array.isArray(many) ? many.map((one) => str(one)).join(", ") : value;
  } catch {
    return value;
  }
}

/** A database at a time comes with internal addresses for every property and option; what a reader wants of it are names and values. */
function databaseThen(answer: Dict): Dict {
  const { name, dataSources, views } = dict(answer.configuration);
  return {
    name: str(name),
    sources: Object.entries(dict(dataSources)).map(([url, one]) => {
      const source = dict(one);
      const properties = Object.values(dict(source.schema)).map(dict).map((property) => {
        const options = dicts(property.options).map((option) => str(option.name));
        return [str(property.name), `${str(property.type)}${options.length ? `: ${options.join(", ")}` : ""}`];
      });
      return { id: short(url.replace("collection://", "")), name: str(source.name), properties: Object.fromEntries(properties) };
    }),
    views: Object.entries(dict(views)).map(([url, one]) => ({ id: short(url.replace("view://", "")), name: str(dict(one).name), type: str(dict(one).type) })),
    rows: dicts(answer.rows).map((row) => ({ id: /[0-9a-f]{32}/.exec(str(row.url))?.[0] ?? str(row.url), ...Object.fromEntries(Object.entries(dict(row.properties)).filter(([property, value]) => value !== "" && value !== null && !/^date:.*:is_datetime$/.test(property)).map(([property, value]) => [property.replace(/^date:(.*):start$/, "$1").replace(/^date:(.*):end$/, "$1 (end)"), cell(value)])) })),
    ...(answer.total_rows === undefined ? {} : { total_rows: answer.total_rows }),
  };
}

const show: Command = {
  spec: {
    path: "history show",
    summary: "A page or database as it was at a time: properties and content",
    positionals: [PAGE],
    flags: [AT, { name: "section", type: "string", value: "<heading>", desc: "Only the part below this heading" }, { name: "after", type: "string", value: "<cursor>", desc: "The next rows of a database" }, { name: "full", type: "boolean", desc: `Everything, however long (else the first ${CUT} characters)` }],
    examples: [`${BIN} history show <page> --at 2h`, `${BIN} history show <page> --at "2026-05-01 14:30"`],
    screen: "item",
  },
  run: async (parsed) => {
    const { id } = await targetOf(parsed);
    const ms = momentAt(flagString(parsed, "at") as string);
    const after = flagString(parsed, "after");
    const answer = await callTool("mcp-view-version", { page: id, time: iso(ms), ...(after ? { cursor: after } : {}) });
    const { type, url, properties, content, truncated, next_cursor, configuration, rows: _rows, total_rows: _total, ...others } = answer;
    const wanted = flagString(parsed, "section");
    const text = wanted ? sectionOf(str(content), wanted).text : str(content);
    const cut = flagBool(parsed, "full") ? text : cutAt(text, CUT);
    const { title, ...rest } = dict(properties);
    return {
      ...head(view(`${str(type, "page")} '${str(title, str(at(answer, "configuration.name"), titleKept(id) ?? "Untitled"))}'`, `as it was at ${exact(ms)}`), { page: str(url, link(id)) }),
      ...(Object.keys(rest).length ? { properties: rest } : {}),
      ...(content === undefined ? {} : { content: cut || "(the page was empty)" }),
      ...(cut.length < text.length ? { shown: `the first ${cut.length} of ${text.length} characters: \`--full\` for all` } : {}),
      ...(truncated ? { not_here: "Notion left out the end of this long page" } : {}),
      ...(configuration ? databaseThen(answer) : {}),
      ...others,
      ...(next_cursor ? { more: `${BIN} history show ${short(id)} --at ${exact(ms)} --after ${str(next_cursor)}` } : {}),
      ...moves([{ action: "put it back to this", command: `${BIN} history restore ${short(id)} --at ${iso(ms)}` }, { action: "give this version a name", command: `${BIN} history name ${short(id)} "<name>" --at ${iso(ms)}` }]),
    };
  },
};

const restore = defineWrite(api, {
  spec: {
    path: "history restore",
    summary: "Put a page or database back to how it was at a time; every later change of anybody goes",
    positionals: [PAGE],
    flags: [
      AT,
      { name: "databases", type: "boolean", desc: "The databases inside the page too" },
      { name: "parts", type: "list", choices: ["properties", "values", "titles"], value: "<parts>", desc: "Of a database only these: its properties, the values of its rows, their titles (default: all three)" },
    ],
    examples: [`${BIN} history restore <page> --at 2h`, `${BIN} history restore <database> --at "2026-05-01 14:30" --parts values`],
    notes: ["To undo it, restore the page to the moment before", `\`${BIN} history <page> --since <time>\` lists what will go`],
  },
  plan: async (parsed) => {
    const { id, title } = await targetOf(parsed);
    const [{ id: spaceId }, block] = await Promise.all([currentWorkspace(), needRecord("block", id)]);
    const text = flagString(parsed, "at") as string;
    const ms = momentAt(text);
    const parts = flagList(parsed, "parts");
    const isDatabase = /^collection_view/.test(str(block.type));
    if (parts.length && !isDatabase) usage("--parts goes with a database; `--databases` restores those inside a page");
    // Notion answers "complete" for a time before the page was made, and changes nothing.
    const made = Number(block.created_time);
    if (made && ms < made) usage(`it was made at ${iso(made)}: there is no version of ${iso(ms)}`, [`\`${BIN} history times ${short(id)}\` lists the versions`]);
    const has = (part: string): boolean => !parts.length || parts.includes(part);
    const target = say(id, title ?? (isDatabase ? undefined : titleOf(block)), isDatabase ? "database" : "page");
    const before = iso(Date.now());
    let restoreId = "";
    return {
      target,
      effect: `put it back to ${iso(ms)}${isDatabase ? `: ${parts.length ? parts.join(", ") : "properties, values, titles"}` : flagBool(parsed, "databases") ? ", the databases inside too" : ""}`,
      operation: "history-restore",
      input: { body: { block: { id, spaceId }, restoreToTimestampMs: ms, restoreOptions: { restoreInlineCollections: flagBool(parsed, "databases"), collection: { restoreSchema: has("properties"), restoreRowPropertyValues: has("values"), restoreRowTitles: has("titles") } } } },
      done: `put ${target} back to ${iso(ms)}`,
      sets: { restore: "complete" },
      after: (answer) => ((restoreId = str(dict(answer).restoreId)), undefined),
      read: async (): Promise<State> => {
        if (!restoreId) return { restore: "not asked for" };
        for (let i = 0; ; i++) {
          const status = str(dict(await api.call("history-restore-state", { body: { block: { id, spaceId }, restoreId } })).status, "unknown");
          if (!/pending|progress|queued|running|enqueued|not_started/i.test(status) || i > 40) return { restore: status };
          await new Promise((done) => setTimeout(done, 1500));
        }
      },
      check: `${BIN} page get ${short(id)}`,
      help: [`Undo: \`${BIN} history restore ${short(id)} --at ${before}\``],
    };
  },
});

const name = defineWrite(api, {
  spec: {
    path: "history name",
    summary: "Give a version of a page a name, another name, or none",
    positionals: [PAGE, { name: "name", desc: "The name (not with --off)" }],
    flags: [{ ...AT, required: false, desc: "The version: a time of `history times`; without it the latest one" }, { name: "off", type: "boolean", desc: "Take the name away; the version stays" }],
    examples: [`${BIN} history name <page> "Sent to print"`, `${BIN} history name <page> --at 2026-05-01T14:30:05.123Z --off`],
  },
  plan: async (parsed) => {
    const { id, title } = await targetOf(parsed);
    const spaceId = (await currentWorkspace()).id;
    const key = { groupingKey: id, spaceId };
    const [off, label, when] = [flagBool(parsed, "off"), parsed.positionals[1] as string | undefined, flagString(parsed, "at")];
    if (off === (label !== undefined)) usage(off ? "--off takes no name" : "which name? Or --off to take it away");
    const read = async (): Promise<Dict[]> => dicts(dict(await api.call("history-names", { body: key })).bookmarks);
    const [line, marks] = await Promise.all([api.call("history-times", { body: key }).then(dict), read()]);
    // A name hangs on the exact millisecond of a change: the last one up to the given time is the version that was seen then.
    const known = [...new Set([...dicts(line.entries).map((one) => Number(one.timestamp)), ...marks.map((one) => Number(one.timestampMs))])].sort((a, b) => b - a);
    const wanted = when === undefined ? Date.now() : momentAt(when);
    const ms = (off ? marks.map((one) => Number(one.timestampMs)).sort((a, b) => b - a) : known).find((one) => one <= wanted);
    if (ms === undefined) fail("NOT_FOUND", off ? "no version up to that time has a name" : "the page has no version up to that time", [`\`${BIN} history times ${short(id)}\` lists them`]);
    const stateOf = (all: Dict[]): State => {
      const one = all.find((mark) => Number(mark.timestampMs) === ms);
      return { name: one ? str(one.name, "(kept, without a name)") : "none" };
    };
    const first = stateOf(marks);
    return {
      target: `the version of ${iso(ms)} of ${say(id, title)}`,
      effect: off ? "take its name away" : `call it '${label}'`,
      operation: off ? "history-unname" : first.name === "none" ? "history-name" : "history-rename",
      input: { body: { ...key, timestampMs: ms, ...(off ? {} : { name: label }) } },
      done: off ? "took the name away" : `called it '${label}'`,
      sets: { name: off ? "none" : (label as string) },
      first,
      noop: (before) => (before.name === label ? `it is called '${label}' already` : undefined),
      read: async () => stateOf(await read()),
      check: `${BIN} history times ${short(id)} --named`,
    };
  },
});

const snapshots: Command = {
  spec: {
    path: "history snapshots",
    summary: "The copies of a page Notion made from time to time, also from before its detailed history begins",
    positionals: [PAGE],
    flags: [{ name: "limit", type: "int", default: 30, value: "<n>", desc: "How many" }, { name: "before", type: "string", value: "<time>", desc: "Only older ones" }],
    examples: [`${BIN} history snapshots <page>`, `${BIN} history snapshots <page> --before 30d`],
    screen: "list",
  },
  run: async (parsed) => {
    const { id } = await targetOf(parsed);
    const spaceId = (await currentWorkspace()).id;
    const limit = Math.max(1, flagInt(parsed, "limit") ?? 30);
    let createdBeforeTimeMs = flagString(parsed, "before") === undefined ? undefined : moment(flagString(parsed, "before") as string, "before");
    const all: Dict[] = [];
    let more = true;
    while (more && all.length < limit) {
      const part = dict(await api.call("history-snapshots", { body: { block: { id, spaceId }, size: Math.min(50, limit - all.length), ...(createdBeforeTimeMs === undefined ? {} : { createdBeforeTimeMs }) } }));
      const rows = dicts(part.snapshots);
      all.push(...rows);
      more = part.hasMore === true && rows.length > 0;
      createdBeforeTimeMs = Number(rows.at(-1)?.timestamp);
    }
    const people = all.some((one) => list(one.author_ids).length) ? await names() : new Map<string, string>();
    const rows = all.map((one) => ({ time: iso(Number(one.timestamp)), ...(list(one.author_ids).length ? { by: list(one.author_ids).map((who) => people.get(str(who)) ?? short(str(who))).join(", ") } : {}) }));
    return cursorView({ name: "snapshots", noun: "snapshot", view: view("snapshots of a page", "newest first"), rows, ...(more ? {} : { total: rows.length }), next: undefined, emptyScope: "of this page", page: link(id), open: `${BIN} history show ${short(id)} --at <time>`, ...(more ? { help: [`\`${BIN} history snapshots ${short(id)} --before ${rows.at(-1)?.time}\` shows older ones`] } : {}) });
  },
};

const activity: Command = {
  spec: {
    path: "history activity",
    summary: "The Activity tab of a page: sessions of edits, comments, sharing, locks, with who and when",
    positionals: [PAGE],
    flags: [{ name: "limit", type: "int", default: 20, value: "<n>", desc: "How many" }, { name: "by", type: "string", value: "<person>", desc: "Only of this person" }, { name: "after", type: "string", value: "<cursor>", desc: "Go on below an earlier list" }],
    examples: [`${BIN} history activity <page>`],
    screen: "list",
  },
  run: async (parsed) => {
    const { id } = await targetOf(parsed);
    const spaceId = (await currentWorkspace()).id;
    const [limit, by, after] = [Math.max(1, flagInt(parsed, "limit") ?? 20), flagString(parsed, "by"), flagString(parsed, "after")];
    const answer = dict(await api.call("page-activity", { body: { spaceId, navigableBlock: { id, spaceId }, limit, ...(after ? { startingAfterId: after } : {}), ...(by ? { authorId: await userId(by) } : {}) } }));
    const ids = list(answer.activityIds);
    const people = ids.length ? await names() : new Map<string, string>();
    const rows = inOrder(answer.recordMap, "activity", ids).slice(0, limit).map((one) => {
      const edits = dicts(one.edits);
      const kinds = new Map<string, number>();
      for (const edit of edits) kinds.set(str(edit.type), (kinds.get(str(edit.type)) ?? 0) + 1);
      const who = [...new Set(edits.flatMap((edit) => dicts(edit.authors).map((author) => people.get(str(author.id)) ?? (author.table === "bot" ? "a connection" : short(str(author.id))))))];
      return { id: short(str(one.id)), what: str(one.type), from: time(one.start_time), to: time(one.end_time), by: who.join(", "), edits: [...kinds].map(([kind, count]) => `${count} ${kind}`).join(", ") };
    });
    return cursorView({ name: "activity", noun: "entry", nouns: "entries", view: view(`activity on ${titleKept(id) ? `'${titleKept(id)}'` : "a page"}`, "newest first"), rows, after, next: ids.length >= limit ? str(ids.at(-1)) : undefined, emptyScope: by ? "of this person" : "on this page", page: link(id), open: `${BIN} history ${short(id)} --since <time>`, moreCommand: `${BIN} history activity ${short(id)}${by ? ` --by "${by}"` : ""}` });
  },
};

const history: Group = {
  name: "history",
  summary: "Versions of a page: what changed, how it was, restore",
  subcommands: { changes, times, show, restore, name, snapshots, activity },
  fallback: "changes",
};

export default history;
