import { at, dict, dicts, flagBool, flagInt, flagList, flagString, list, pageFlags, pagePaging, pickFields, str, usage, walkNotes, walkPages, cursorView, view, type Command, type Dict, type Parsed } from "axi-site-kit";
import { api as shared } from "../../api.ts";
import { link, parseRef, short } from "../../ids.ts";
import { userId } from "../../props.ts";
import { record } from "../../records.ts";
import { site } from "../../site.ts";
import { resolve, searchBody } from "../../target.ts";
import { callTool } from "../../tools.ts";
import "./api.ts";
import { day } from "./days.ts";
import { flat, lean, mapOf, minute, OPEN_PAGE, rowOf } from "./places.ts";

const BIN = "notion-axi";

/** The site counts to 100 and stops. */
const COUNTED = 100;
/** The page asks for more by asking for a longer list; one request of 1000 takes 1 to 2 seconds. */
const MOST = 1000;

const SORTS: Record<string, Dict> = {
  relevance: { field: "relevance" },
  edited: { field: "lastEdited", direction: "desc" },
  "edited-first": { field: "lastEdited", direction: "asc" },
  created: { field: "created", direction: "desc" },
  "created-first": { field: "created", direction: "asc" },
};
const SORT_WORDS: Record<string, string> = { relevance: "best match first", edited: "last edited first", "edited-first": "longest unedited first", created: "newest first", "created-first": "oldest first" };
const KINDS: Record<string, string[]> = { page: ["page"], database: ["collection_view_page", "collection_view"], folder: ["folder"], agent: ["agent"] };
const SHARED: Record<string, string> = { private: "private", people: "shared_internally", workspace: "shared_to_workspace", guests: "shared_externally", web: "shared_to_web" };

/** The site marks a hit with a tag whose name changes; a person sees it bold. */
const marked = (text: unknown, bold: boolean): string => flat(str(text).replace(/<(gzk\w+)>([\s\S]*?)<\/\1>/g, bold ? "**$2**" : "$2"));

/** The piece of the text around the first hit, at most so long. */
export function snippet(text: unknown, most: number, bold = false): string {
  const whole = marked(text, bold);
  if (whole.length <= most) return whole;
  const hit = Math.max(0, marked(text, true).indexOf("**"));
  const from = Math.max(0, Math.min(hit - Math.floor(most / 3), whole.length - most));
  return `${from ? "..." : ""}${whole.slice(from, from + most).trim()}${from + most < whole.length ? "..." : ""}`;
}

interface Asked {
  body: Dict;
  words: string;
  /** Every choice, in words, for the head of the list. */
  said: string[];
  sort: string;
}

const range = (from: string | undefined, to: string | undefined, name: string): Dict => ({
  ...(from ? { starting: { type: "date", start_date: day(from, `${name}since`) } } : {}),
  ...(to ? { ending: { type: "date", start_date: day(to, `${name}until`) } } : {}),
});

const teamspaceId = async (name: string): Promise<string> => parseRef(name)?.id ?? (await import("../list/teams.ts")).teamspaceId(name);

/** What the flags ask for, as the body of the page's search. */
async function asked(parsed: Parsed): Promise<Asked> {
  const words = (parsed.positionals[0] ?? "").trim();
  const flag = (name: string): string | undefined => flagString(parsed, name);
  const [inside, teams, createdBy, editedBy] = await Promise.all([
    Promise.all(flagList(parsed, "in").map((one) => resolve(one))),
    Promise.all(flagList(parsed, "teamspace").map(teamspaceId)),
    Promise.all(flagList(parsed, "created-by").map(userId)),
    Promise.all(flagList(parsed, "edited-by").map(userId)),
  ]);
  const edited = range(flag("since"), flag("until"), "");
  const created = range(flag("created-since"), flag("created-until"), "created-");
  const kinds = [...(flagBool(parsed, "databases") ? ["database"] : []), ...flagList(parsed, "kind")];
  const status = flagBool(parsed, "verified") ? "verified_only" : flagBool(parsed, "archived") ? "archived_only" : flagBool(parsed, "with-archived") ? "all_with_archived" : undefined;
  const audience = flagList(parsed, "shared");
  const said = [
    ...(flagBool(parsed, "titles") ? ["titles only"] : []),
    ...inside.map((one, i) => `in ${one.title ? `'${one.title}'` : flagList(parsed, "in")[i]} and below`),
    ...flagList(parsed, "teamspace").map((one) => `in the teamspace ${one}`),
    ...flagList(parsed, "created-by").map((one) => `created by ${one}`),
    ...flagList(parsed, "edited-by").map((one) => `last edited by ${one}`),
    ...(flag("since") ? [`edited since ${day(flag("since") as string, "since")}`] : []),
    ...(flag("until") ? [`edited until ${day(flag("until") as string, "until")}`] : []),
    ...(flag("created-since") ? [`created since ${day(flag("created-since") as string, "created-since")}`] : []),
    ...(flag("created-until") ? [`created until ${day(flag("created-until") as string, "created-until")}`] : []),
    ...(kinds.length ? [`${kinds.map((one) => `${one}s`).join(" and ")} only`] : []),
    ...(status ? [{ verified_only: "verified only", archived_only: "archived only", all_with_archived: "archived ones too" }[status] as string] : []),
    ...audience.map((one) => `shared: ${one}`),
    ...(flagBool(parsed, "editable") ? ["only what you can edit"] : []),
    ...(flagBool(parsed, "no-templates") ? ["without templates"] : []),
  ];
  // Without words nothing matches better than anything else: the last edited come first.
  const sort = flag("sort") ?? (words ? "relevance" : "edited");
  const body = await searchBody(words, {
    sort: SORTS[sort] as Dict,
    filters: {
      navigableBlockContentOnly: flagBool(parsed, "titles"),
      ancestors: inside.map((one) => one.id),
      createdBy,
      editedBy,
      lastEditedTime: edited,
      createdTime: created,
      inTeams: teams,
      requireEditPermissions: flagBool(parsed, "editable"),
      excludeTemplates: flagBool(parsed, "no-templates"),
      ...(kinds.length ? { blockTypes: kinds.flatMap((one) => KINDS[one] as string[]) } : {}),
      ...(status ? { contentStatusFilter: status } : {}),
      ...(audience.length ? { audience: audience.map((one) => SHARED[one] as string) } : {}),
    },
  });
  return { body, words, said, sort };
}

interface Part {
  answer: Dict;
  /** The hits of the pages before: the next request names them, and the site leaves them out. */
  before: string[];
}

interface Hit extends Record<string, unknown> {
  id: string;
}

function hitsOf(part: Part, length: number): Hit[] {
  const map = mapOf(part.answer);
  return dicts(part.answer.results).map((hit) => {
    const id = str(hit.id);
    const block = record(map, "block", id);
    const agent = dict(hit.workflowData);
    const row = rowOf(map, block, id);
    const title = str(agent.name) || row.title;
    const text = snippet(at(hit, "highlight.text"), length);
    const badges = dicts(hit.badges).map((badge) => str(badge.type)).filter((one) => one !== "is_collection");
    return {
      title,
      kind: Object.keys(agent).length ? "agent" : row.kind,
      where: row.where,
      // The title again says nothing new.
      text: text === title ? "" : text,
      edited: row.edited,
      id: row.id,
      created: minute(block?.created_time),
      block: str(hit.highlightBlockId) ? short(str(hit.highlightBlockId)) : "",
      note: badges.join(", "),
    };
  });
}

const DEFAULT = ["title", "kind", "where", "text", "edited", "id"];

/** One search, printed. `list library` is the same with other words at its head. */
export async function runSearch(parsed: Parsed, what: string, again: string, page: string, tabs?: string): Promise<Record<string, unknown>> {
  const { body, words, said, sort } = await asked(parsed);
  const length = flagInt(parsed, "snippet") ?? 100;
  const fields = flagList(parsed, "fields");
  const paging = pagePaging(parsed);
  const read = await walkPages<Part, Hit>(site, {
    list: `search ${JSON.stringify([words, said, sort])}`,
    limit: paging.limit ?? 10,
    after: paging.after,
    all: flagBool(parsed, "all"),
    ask: async (cursor, missing) => {
      const before = cursor ? cursor.split(",") : [];
      const limit = flagBool(parsed, "all") ? MOST : Math.min(missing ?? 10, MOST);
      return { answer: dict(await shared.call("find", { body: { ...body, limit, ...(before.length ? { excludedBlockIds: before } : {}) } })), before };
    },
    rows: (part) => hitsOf(part, length),
    id: (hit) => hit.id,
    // `total` counts what is left after `excludedBlockIds`, up to 100. Some hits are dropped by the site itself after it counted, so
    // a short page is no sign of the end; one without a hit is.
    next: ({ answer, before }) => {
      const ids = dicts(answer.results).map((hit) => str(hit.id));
      const total = Number(answer.total) || 0;
      return ids.length === 0 || (total < COUNTED && total <= ids.length) ? undefined : [...before, ...ids].join();
    },
  });
  const first = Number(read.first?.answer.total) || 0;
  const counted = !paging.after && first >= COUNTED && read.next !== undefined;
  const total = paging.after ? undefined : read.next === undefined ? read.rows.length : first < COUNTED ? Math.max(first, read.rows.length) : undefined;
  const wanted = fields.length ? fields : DEFAULT.filter((name) => length > 0 || name !== "text");
  const rows = lean(read.rows.map((row) => Object.fromEntries((wanted.includes("id") ? wanted : [...wanted, "id"]).map((name) => [name, row[name]]))), fields.length ? {} : { kind: "page", text: "", where: "" });
  const output = cursorView({
    name: "found",
    noun: "result",
    view: view(`${what}${words ? ` for '${words}'` : ""}${said.length ? `, ${said.join(", ")}` : ""}`, `${SORT_WORDS[sort]}; times in UTC`),
    page,
    ...(tabs ? { tabs } : {}),
    open: OPEN_PAGE,
    rows,
    total,
    after: paging.after,
    next: read.next,
    emptyScope: words ? [`match '${words}'`, ...said].join(", ") : said.length ? `fit: ${said.join(", ")}` : "in this workspace",
    moreCommand: again,
    extra: walkNotes(read),
    help: read.rows.length || !words ? [] : [flagBool(parsed, "titles") ? "Without --titles the text of the pages is searched too" : "Another word or an earlier spelling may find it", "Deleted pages are not searched here"],
  }) as Record<string, unknown>;
  if (counted) output.count = `${read.rows.length} of 100 or more results (the site counts no further)`;
  return output;
}

const REPEATED = new Set(["in", "teamspace"]);

/** The command that repeats this search, for the rows below. */
export function repeat(parsed: Parsed, path: string): string {
  const quoted = (text: string): string => (/^[\w./:@,-]+$/.test(text) ? text : `'${text.replace(/'/g, "'\\''")}'`);
  const flags = Object.entries(parsed.flags).flatMap(([name, value]) => {
    if (name === "after" || value === undefined || value === false) return [];
    if (value === true) return [`--${name}`];
    // A flag that takes several values in one word gets them back in one.
    const values = Array.isArray(value) ? (REPEATED.has(name) ? value : value.length ? [value.join(",")] : []) : [String(value)];
    return values.map((one) => `--${name} ${quoted(one)}`);
  });
  return [BIN, path, ...parsed.positionals.map(quoted), ...flags].join(" ");
}

/** People by a part of their name or email. */
async function people(parsed: Parsed): Promise<Record<string, unknown>> {
  const words = parsed.positionals[0] ?? usage("name whom to look for", [`${BIN} search <name or email> --people`]);
  const answer = await callTool("mcp-search", { query: words, query_type: "user" });
  const text = dicts(answer.results).map((one) => str(one.text)).join("\n");
  const attribute = (tag: string, name: string): string => (new RegExp(`\\b${name}="([^"]*)"`).exec(tag)?.[1] ?? "").replace(/&quot;/g, '"').replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&");
  const rows = (text.match(/<user\b[^>]*>/g) ?? []).map((tag) => ({ name: attribute(tag, "name"), email: attribute(tag, "email"), id: short(parseRef(attribute(tag, "id"))?.id ?? attribute(tag, "id")) }));
  return cursorView({ name: "people", noun: "person", nouns: "people", view: view(`people of the workspace for '${words}'`, "in the order of the site"), page: "https://app.notion.com/", open: `${BIN} search --edited-by <id>`, rows, total: rows.length, emptyScope: `match '${words}'` });
}

/** The search of the MCP server, with the same flags: its own ranking, 50 results at most, and no page below them. */
async function mcpSearch(parsed: Parsed): Promise<Record<string, unknown>> {
  const { words, said, sort, body } = await asked(parsed);
  const filters = dict(body.filters);
  const dates = (one: unknown): Dict | undefined => {
    const said = { start_date: at(one, "starting.start_date"), end_date: at(one, "ending.start_date") };
    return said.start_date || said.end_date ? Object.fromEntries(Object.entries(said).filter(([, value]) => value)) : undefined;
  };
  for (const name of ["databases", "kind", "shared", "editable", "no-templates", "after", "all"]) if (parsed.flags[name] && (parsed.flags[name] as unknown[]).length !== 0) usage(`--${name} does not go with --semantic`, ["The search of the page, without --semantic, has it"]);
  const inside = list(filters.ancestors).map(String);
  if (inside.length > 1) usage("--semantic takes one --in");
  const source = flagList(parsed, "in").some((one) => parseRef(one)?.scheme === "collection");
  const length = flagInt(parsed, "snippet") ?? 100;
  const own: Dict = {
    ...(Object.keys(dict(filters.createdTime)).length ? { created_date_range: dates(filters.createdTime) } : {}),
    ...(list(filters.createdBy).length ? { created_by_user_ids: filters.createdBy } : {}),
    ...(list(filters.editedBy).length ? { edited_by_user_ids: filters.editedBy } : {}),
    ...(Object.keys(dict(filters.lastEditedTime)).length ? { last_edited_date_range: dates(filters.lastEditedTime) } : {}),
    ...(list(filters.inTeams).length ? { teamspace_ids: filters.inTeams } : {}),
    ...(filters.navigableBlockContentOnly ? { title_only: true } : {}),
    ...(filters.contentStatusFilter ? { content_status: filters.contentStatusFilter } : {}),
  };
  const order = { relevance: undefined, edited: "last_edited", created: "created" }[sort as "edited"];
  if (sort.endsWith("-first")) usage(`--sort ${sort} does not go with --semantic`);
  const answer = await callTool("mcp-search", {
    query: words,
    query_type: "internal",
    page_size: Math.min(flagInt(parsed, "limit") ?? 10, 50),
    max_highlight_length: Math.min(length, 500),
    ...(inside[0] ? (source ? { data_source_url: `collection://${inside[0]}` } : { page_url: link(inside[0]) }) : {}),
    ...(Object.keys(own).length ? { filters: own } : {}),
    ...(order && (words || flagString(parsed, "sort")) ? { sort: order } : {}),
  });
  const rows = dicts(answer.results).map((hit) => ({ title: str(hit.title), kind: str(hit.type), where: str(hit.path), text: flat(str(hit.highlight).replace(/\*\*/g, "")), edited: str(hit.timestamp).slice(0, 16).replace("T", " "), id: short(str(hit.id)) }));
  const notices = list(answer.notices).map((one) => str(one).replace(/\s*https:\/\/\S+/g, ""));
  return cursorView({ name: "found", noun: "result", view: view(`search of the MCP server for '${words}'${said.length ? `, ${said.join(", ")}` : ""}`, "in its order; times in UTC"), page: "https://app.notion.com/", open: OPEN_PAGE, rows: lean(rows, { kind: "page", text: "", where: "" }), total: undefined, emptyScope: `match '${words}'`, extra: notices.length ? { notices } : {} });
}

export const FILTERS = [
  { name: "titles", type: "boolean", desc: "Look at titles only" },
  { name: "in", type: "repeat", value: "<page|database>", desc: "Only in this page or database and everything below it (id, link or exact title); repeat for more" },
  { name: "teamspace", type: "repeat", value: "<name|id>", desc: "Only in this teamspace; repeat for more" },
  { name: "created-by", type: "list", value: "<me|name|email|id>", desc: "Made by one of these people" },
  { name: "edited-by", type: "list", value: "<me|name|email|id>", desc: "Last edited by one of these people" },
  { name: "since", type: "string", value: "<day>", desc: "Edited on this day or later: 2026-05-01, today, yesterday, 7d, 2w, 3m, 1y (UTC)" },
  { name: "until", type: "string", value: "<day>", desc: "Edited on this day or earlier" },
  { name: "created-since", type: "string", value: "<day>", desc: "Made on this day or later" },
  { name: "created-until", type: "string", value: "<day>", desc: "Made on this day or earlier" },
  { name: "databases", type: "boolean", desc: "Databases only" },
  { name: "kind", type: "list", value: "<kind>", choices: Object.keys(KINDS), desc: "Only these kinds" },
  { name: "verified", type: "boolean", desc: "Verified pages only" },
  { name: "archived", type: "boolean", desc: "Archived pages only" },
  { name: "with-archived", type: "boolean", desc: "Archived pages too" },
  { name: "shared", type: "list", value: "<with>", choices: Object.keys(SHARED), desc: "Only pages that are private or shared with people, the workspace, guests or the web" },
  { name: "editable", type: "boolean", desc: "Only what this account can edit" },
  { name: "no-templates", type: "boolean", desc: "Leave the templates of databases out" },
  { name: "sort", type: "string", value: "<order>", choices: Object.keys(SORTS), desc: "Default: relevance with words, edited without (`-first`: the oldest on top)" },
] as const;

export const SHAPE = [
  ...pageFlags("as many as --limit says, 10 without it"),
  { name: "all", type: "boolean", desc: "Every result" },
  { name: "snippet", type: "int", value: "<n>", desc: "Length of the piece of text with the hit (default 100, 0: none)" },
  { name: "fields", type: "list", value: "<columns>", choices: ["title", "kind", "where", "text", "edited", "id", "created", "block", "note"], desc: "Columns; `block` is the one with the hit" },
] as const;

const search: Command = {
  spec: {
    path: "search",
    summary: "Find pages and databases by their words, with every filter and order of the page's search; people too",
    positionals: [{ name: "words", desc: "What to look for: a page with some of the words is found too, further down. Without words: what the filters leave, the last edited first" }],
    flags: [
      ...FILTERS,
      ...SHAPE,
      { name: "people", type: "boolean", desc: "Look for people of the workspace by name or email instead" },
      { name: "semantic", type: "boolean", desc: "Ask the search of Notion's MCP server instead: other ranking, 50 results at most, some filters need a Business plan there" },
    ],
    notes: ["The site counts to 100 and no further; `--all` reads every result", "A new page is found some seconds after it was made"],
    examples: [`${BIN} search "launch plan"`, `${BIN} search --edited-by me --since 7d`, `${BIN} search budget --in "Projects" --sort edited --limit 30`],
    screen: "list",
  },
  run: async (parsed) => {
    if (flagBool(parsed, "people")) return people(parsed);
    if (flagBool(parsed, "semantic")) return mcpSearch(parsed);
    return runSearch(parsed, "search", repeat(parsed, "search"), "https://app.notion.com/library");
  },
};

export default search;
