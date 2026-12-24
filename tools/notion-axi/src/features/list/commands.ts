import { at, cursorView, dict, dicts, flagBool, flagInt, flagString, head, list as listOf, listView, opens, pageFlags, pagePaging, plural, str, view, walkNotes, walkPages, type Command, type Dict, type Group, type Output, type Parsed } from "axi-site-kit";
import { api as shared } from "../../api.ts";
import { link, parseRef, short } from "../../ids.ts";
import { record, readRecords } from "../../records.ts";
import { site } from "../../site.ts";
import { resolve, searchBody } from "../../target.ts";
import { callTool } from "../../tools.ts";
import { currentWorkspace } from "../../workspace.ts";
import { repeat, runSearch, SHAPE } from "../search/commands.ts";
import { flat, isPlace, kindOf, lean, mapOf, minute, nameOf, OPEN_PAGE, rowOf, type Row } from "../search/places.ts";
import { api } from "./api.ts";
import { teamspace, teamspaces } from "./teams.ts";
import { plain } from "../../names.ts";

const BIN = "notion-axi";
const HOME = "https://app.notion.com/";
const TABS = `recent, favorites, shared, private, teamspaces, library, meetings: \`${BIN} list <name>\``;
const DULL = { kind: "page", where: "" };

/** `ids` of the page's own database, as rows; one request. */
async function rowsOf(ids: string[]): Promise<Row[]> {
  if (!ids.length) return [];
  const blocks = await readRecords(ids.map((id) => ({ table: "block" as const, id })));
  // The title of a database stands in its data source.
  const sources = blocks.map((block) => str(block?.collection_id));
  const wanted = sources.filter(Boolean);
  const held = wanted.length ? await readRecords(wanted.map((id) => ({ table: "collection" as const, id }))) : [];
  const map = { collection: Object.fromEntries(wanted.map((id, i) => [id, { value: held[i] ?? {} }])) };
  return blocks.flatMap((block, i) => (block ? [rowOf(map, block, ids[i] as string)] : []));
}

const recent: Command = {
  spec: {
    path: "list recent",
    summary: "The pages opened last, with when they were opened and edited",
    flags: [...pageFlags("20 pages")],
    examples: [`${BIN} list recent`, `${BIN} list recent --limit 50`],
    screen: "list",
  },
  run: async (parsed) => {
    const spaceId = (await currentWorkspace()).id;
    const paging = pagePaging(parsed);
    const read = await walkPages(site, {
      list: "list recent",
      limit: paging.limit ?? 20,
      after: paging.after,
      ask: async (cursor, missing) => {
        // Notion leaves deleted pages out after it has cut to the limit: a few would come back as none.
        const limit = Math.min(Math.max(missing ?? 20, 50), 100);
        return { answer: dict(await api.call("recent-visits", { body: { spaceId, limit, ...(cursor ? { beforeTimestamp: Number(cursor) } : {}) } })), limit };
      },
      rows: ({ answer }) => dicts(answer.pages).map((visit) => ({ ...rowOf(mapOf(answer), record(mapOf(answer), "block", str(visit.id)), str(visit.id)), title: str(visit.name, "Untitled"), opened: minute(visit.visitedAt) })),
      id: (row) => row.id,
      next: ({ answer, limit }) => {
        const last = dicts(answer.pages).at(-1);
        return last ? String(last.visitedAt) : undefined;
      },
    });
    const rows = read.rows.map(({ title, kind, where, opened, edited, id }) => ({ title, kind, where, opened, edited, id }));
    return cursorView({ name: "pages", noun: "page", view: view("recently opened pages", "last opened first; times in UTC"), page: HOME, tabs: TABS, open: OPEN_PAGE, rows: lean(rows, DULL), after: paging.after, next: read.next, total: !paging.after && !read.next ? rows.length : undefined, moreCommand: repeat(parsed, "list recent"), emptyScope: "were opened", extra: walkNotes(read) });
  },
};

/** The lists of the sidebar that the MCP server knows: one request each. The page sorts the private ones by a choice of its own that no answer tells. */
const sidebarList = (name: "favorites" | "shared" | "private", what: string, help: string[] = [], order = "in the order of the sidebar"): Command => ({
  spec: {
    path: `list ${name}`,
    summary: `${what}, ${order}`,
    flags: [...pageFlags("50 pages")],
    examples: [`${BIN} list ${name}`],
    screen: "list",
  },
  run: async (parsed) => {
    const paging = pagePaging(parsed);
    const read = await walkPages(site, {
      list: `list ${name}`,
      limit: paging.limit ?? 50,
      after: paging.after,
      ask: (cursor, missing) => callTool("mcp-list-pages", { source: name, limit: Math.min(missing ?? 50, 200), ...(cursor ? { cursor } : {}) }),
      rows: listed,
      id: (row) => row.id,
      next: (answer) => str(answer.nextCursor) || undefined,
    });
    return cursorView({ name: "pages", noun: "page", view: view(what, order), page: HOME, tabs: TABS, open: OPEN_PAGE, rows: lean(read.rows, DULL), after: paging.after, next: read.next, total: !paging.after && !read.next ? read.rows.length : undefined, moreCommand: `${BIN} list ${name}`, emptyScope: `are in ${name}`, extra: walkNotes(read), help });
  },
});

const idIn = (url: string): string => {
  const id = parseRef(url)?.id;
  return id ? short(id) : url;
};

/** The rows of `list-pages`: the address holds the id. */
export const listed = (answer: Dict): Array<{ title: string; kind: string; id: string }> =>
  dicts(answer.results).map((one) => ({ title: str(one.title, "Untitled"), kind: str(one.type, "page"), id: idIn(str(one.url)) }));

const TYPES: Record<string, string> = { Joined: "yes", UnjoinedActive: "no", Archived: "archived" };

const teams: Command = {
  spec: {
    path: "list teamspaces",
    summary: "The teamspaces of the workspace, and whether this account is in them",
    positionals: [{ name: "words", desc: "Only those whose name has these words" }],
    examples: [`${BIN} list teamspaces`, `${BIN} list teamspaces design`],
    screen: "list",
  },
  run: async (parsed) => {
    const words = plain(parsed.positionals[0] ?? "");
    const all = (await teamspaces()).filter((team) => !words || plain(team.name).includes(words));
    const rows = all.map((team) => ({ name: team.name, joined: TYPES[team.type] ?? team.type, role: team.role, access: team.access, pages: team.pages.length, about: flat(team.about), edited: minute(team.edited), id: short(team.id) }));
    return listView({ name: "teamspaces", noun: "teamspace", view: view(`teamspaces${words ? ` with '${parsed.positionals[0]}'` : ""}`, "the joined ones first; times in UTC"), page: HOME, tabs: TABS, open: `${BIN} list teamspace <id>`, rows: lean(rows, { about: "" }), total: rows.length, offset: 0, emptyScope: words ? `have '${parsed.positionals[0]}' in their name` : "in this workspace" });
  },
};

const team: Command = {
  spec: {
    path: "list teamspace",
    summary: "The pages at the top of one teamspace",
    positionals: [{ name: "teamspace", desc: "Its name or id", required: true }],
    examples: [`${BIN} list teamspace "Design"`],
    screen: "list",
  },
  run: async (parsed) => {
    const one = await teamspace(parsed.positionals[0] as string);
    const rows = (await rowsOf(one.pages)).map(({ title, kind, edited, id }) => ({ title, kind, edited, id }));
    return listView({ name: "pages", noun: "page", view: view(`pages of the teamspace '${one.name}'`, "in the order of the sidebar; times in UTC"), page: HOME, tabs: TABS, open: OPEN_PAGE, rows: lean(rows, DULL), total: rows.length, offset: 0, emptyScope: `in the teamspace '${one.name}'`, help: [`Everything below it: \`${BIN} search --teamspace ${short(one.id)}\``] });
  },
};

const library: Command = {
  spec: {
    path: "list library",
    summary: "Every page and database this account can open, the last edited first",
    flags: [...SHAPE],
    examples: [`${BIN} list library`, `${BIN} list library --all --fields title,created`],
    screen: "list",
  },
  run: (parsed) => runSearch(parsed, "every page of the workspace", repeat(parsed, "list library"), `${HOME}library`, TABS),
};

const meetings: Command = {
  spec: {
    path: "list meetings",
    summary: "The meeting notes of this account, up to 50",
    flags: [
      { name: "title", type: "string", value: "<words>", desc: "Only those with these words in their title" },
      { name: "since", type: "string", value: "<day>", desc: "Made on this day or later: 2026-05-01, today, 7d" },
      { name: "until", type: "string", value: "<day>", desc: "Made on this day or earlier" },
    ],
    examples: [`${BIN} list meetings --since 7d`],
    screen: "list",
  },
  run: async (parsed) => {
    const { day } = await import("../search/days.ts");
    const [title, since, until] = ["title", "since", "until"].map((name) => flagString(parsed, name));
    const date = (operator: string, value: string): Dict => ({ property: "created_time", filter: { operator, value: { type: "exact", value: { type: "date", start_date: value } } } });
    const filters = [
      ...(title ? [{ property: "title", filter: { operator: "string_contains", value: { type: "exact", value: title } } }] : []),
      ...(since ? [date("date_is_on_or_after", day(since, "since"))] : []),
      ...(until ? [date("date_is_on_or_before", day(until, "until"))] : []),
    ];
    const answer = await callTool("mcp-meetings", filters.length ? { filter: { operator: "and", filters } } : {});
    const said = (value: unknown): string => (value === "<omitted />" ? "" : typeof value === "string" ? value : value === undefined || value === null ? "" : JSON.stringify(value));
    const rows = dicts(answer.results).map((one) => ({
      title: said(one.Title),
      made: said(one["Created time"]).slice(0, 16).replace("T", " "),
      edited: said(one["Last edited time"]).slice(0, 16).replace("T", " "),
      ...Object.fromEntries(Object.entries(one).filter(([key, value]) => said(value) && !["Title", "url", "Created time", "Last edited time", "Last visited time", "Created by", "Last edited by"].includes(key)).map(([key, value]) => [key.toLowerCase(), said(value)])),
      by: said(one["Created by"]).replace("user://", "").replace(/-/g, ""),
      id: idIn(said(one.url)),
    }));
    return listView({ name: "meetings", noun: "meeting note", view: view("meeting notes", "in the order of the site; times in UTC"), page: HOME, tabs: TABS, open: OPEN_PAGE, rows: lean(rows, { by: "" }), total: answer.has_more ? undefined : rows.length, offset: 0, emptyScope: filters.length ? "fit these filters" : "in this account" });
  },
};

interface Leaf {
  id: string;
  title: string;
  kind: string;
  /** A row of a database, not a page in a page. */
  row: boolean;
  below: Leaf[];
}

/** One request brings 1000 pages with everything above them. */
const PART = 1000;

const tree: Command = {
  spec: {
    path: "list tree",
    summary: "The pages and databases below a page, level by level",
    positionals: [{ name: "page", desc: "The page or database: id, link or exact title", required: true }],
    flags: [
      { name: "depth", type: "int", value: "<n>", desc: "How many levels (default 3)" },
      { name: "rows", type: "boolean", desc: "The rows of databases too; without it only how many there are" },
    ],
    notes: ["It comes from the search of the site, which knows a new page after some seconds"],
    examples: [`${BIN} list tree "Projects"`, `${BIN} list tree <id> --depth 5 --rows`],
    screen: "list",
  },
  run: async (parsed) => {
    const top = await resolve(parsed.positionals[0] as string);
    const depth = flagInt(parsed, "depth") ?? 3;
    const all = new Map<string, { block: Dict; map: unknown }>();
    const seen: string[] = [];
    let requests = 0;
    for (;;) {
      const body = await searchBody("", { limit: PART, sort: { field: "created", direction: "asc" }, filters: { navigableBlockContentOnly: true, ancestors: [top.id] } });
      const answer = dict(await shared.call("find", { body: { ...body, ...(seen.length ? { excludedBlockIds: seen } : {}) } }));
      requests++;
      const map = mapOf(answer);
      const ids = dicts(answer.results).map((hit) => str(hit.id));
      for (const id of Object.keys(dict(dict(map).block))) {
        const block = record(map, "block", id);
        if (block) all.set(id, { block, map });
      }
      seen.push(...ids);
      const total = Number(answer.total) || 0;
      if (!ids.length || total <= ids.length || total < 100) break;
    }
    if (!all.has(top.id)) {
      const block = (await readRecords([{ table: "block", id: top.id }]))[0];
      if (block) all.set(top.id, { block, map: {} });
    }
    const leaves = new Map<string, Leaf>();
    const leaf = (id: string): Leaf | undefined => {
      const held = all.get(id);
      if (!held) return undefined;
      let one = leaves.get(id);
      if (!one) leaves.set(id, (one = { id, title: nameOf(held.map, held.block), kind: kindOf(held.block), row: held.block.parent_table === "collection", below: [] }));
      return one;
    };
    // What a person sees as the parent: columns, toggles and the data source of a database are no level of their own.
    const parentOf = (id: string): string => {
      const { block, map } = all.get(id) as { block: Dict; map: unknown };
      let table = str(block.parent_table);
      let above = str(block.parent_id);
      for (let step = 0; step < 50; step++) {
        const one: Dict | undefined = table === "block" ? all.get(above)?.block : record(map, table, above);
        if (!one) return "";
        if (table === "block" && isPlace(str(one.type))) return above;
        [table, above] = [str(one.parent_table), str(one.parent_id)];
      }
      return "";
    };
    for (const id of new Set(seen)) {
      if (id === top.id || !all.has(id)) continue;
      const parent = leaf(parentOf(id));
      const one = leaf(id);
      if (parent && one) parent.below.push(one);
    }
    // The order on the page, where the site told what stands in it; what stands in a column comes after.
    for (const one of leaves.values()) {
      const order = new Map(listOf(at(all.get(one.id)?.block, "content")).map((id, i) => [String(id), i]));
      one.below.sort((a, b) => (order.get(a.id) ?? 1e6) - (order.get(b.id) ?? 1e6));
    }
    const rows: Array<Record<string, unknown>> = [];
    const size = (one: Leaf): number => one.below.reduce((sum, below) => sum + 1 + size(below), 0);
    const walk = (one: Leaf, level: number): void => {
      for (const below of one.below) {
        if (below.row && !flagBool(parsed, "rows")) continue;
        const inside = below.below.filter((leaf) => leaf.row).length;
        const hidden = level >= depth ? size(below) - inside : 0;
        const note = [inside ? `${inside} row${inside === 1 ? "" : "s"}` : "", hidden > 0 ? `${hidden} more below` : ""].filter(Boolean).join(", ");
        rows.push({ level, title: below.title, kind: below.kind, has: note, id: short(below.id) });
        if (level < depth) walk(below, level + 1);
      }
    };
    const root = leaf(top.id);
    if (root) walk(root, 1);
    const own = root?.below.filter((one) => one.row).length ?? 0;
    const title = root?.title ?? top.title ?? short(top.id);
    const below = [...new Set(seen)].filter((id) => id !== top.id);
    const inTables = below.filter((id) => leaves.get(id)?.row).length;
    const fresh = [...all.values()].some(({ block }) => Number(block.last_edited_time) > Date.now() - 60_000);
    if (!rows.length) return { ...(fresh ? { may_miss: "it changed a moment ago: the search behind this list knows a new page after some seconds" } : {}), ...head(view(`below '${title}'`), { page: link(top.id), tabs: TABS }), pages: `0 pages below '${title}'${own ? `; it has ${own} rows: add --rows` : ""}` };
    return {
      ...head(view(`below '${title}'`, `${depth} level${depth === 1 ? "" : "s"}, in the order of the page`), { page: link(top.id), tabs: TABS }),
      count: `${rows.length} of ${plural(below.length - inTables, "page or database", "pages and databases")} below it${inTables ? `, ${flagBool(parsed, "rows") ? "with" : "beside"} ${plural(inTables, "database row")}` : ""}`,
      ...(fresh ? { may_miss: "something here changed a moment ago: the search behind this list knows a new page after some seconds" } : {}),
      ...opens(OPEN_PAGE),
      pages: lean(rows, { has: "", kind: "page" }),
    } as Output;
  },
};

const list: Group = {
  name: "list",
  summary: "The lists of the sidebar: recent pages, favorites, shared, private, teamspaces, library, meetings; and the tree below a page",
  fallback: "recent",
  subcommands: {
    recent,
    favorites: sidebarList("favorites", "favorites", [`Change them: \`${BIN} favorite add <page>\`, \`${BIN} favorite remove <page>\``]),
    shared: sidebarList("shared", "pages shared with this account"),
    private: sidebarList("private", "private pages at the top", [], "in the order Notion hands them out, which is not always that of the sidebar"),
    teamspaces: teams,
    teamspace: team,
    library,
    meetings,
    tree,
  },
};

export default list;
