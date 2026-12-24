import { writeFile } from "node:fs/promises";
import { resolve as resolvePath } from "node:path";
import { asOf, count, cursorView, dict, dicts, empty, fail, flagBool, flagInt, flagList, flagString, head, isAxiError, list, mapLimit, pageFlags, pagePaging, plural, str, usage, view, walkNotes, walkPages, type Command, type Dict, type FlagSpec, type Output, type Parsed } from "axi-site-kit";
import { parseRef, short } from "../../ids.ts";
import { rememberTypes } from "../../types.ts";
import { readRecords } from "../../records.ts";
import { users } from "../../props.ts";
import { site } from "../../site.ts";
import { callTool } from "../../tools.ts";
import { api } from "./api.ts";
import { address, asJson, BIN, cut, DATABASE, FILTER, place, quote, SOURCE, WHERE } from "./common.ts";
import { ALLOWANCE_HELP } from "../../refusals.ts";
import { byMoments } from "./days.ts";
import { allOf, pageFilter, sorts, splitNames, where, WHERE_HELP } from "./filter.ts";
import { locate, property, rememberRows, same, sourceIn, titleProperty, withFreshSchema, type Place, type Property, type Source } from "./place.ts";
import { cell, relatedTitles } from "./values.ts";

// ---- which columns ----

/** The columns that are not shown, by name: a file without them looks whole. */
const leftOut = (source: Source, columns: Property[]): Output => {
  const left = source.properties.filter((one) => !columns.includes(one)).map((one) => one.name);
  return left.length ? { left_out: `${left.join(", ")} (\`--columns all\` takes them too)` } : {};
};

/** What tells most about a row comes first: a list with every column of a big database is unreadable and dear. */
const TELLING = ["status", "date", "select", "people", "number", "multi_select", "relation", "checkbox", "unique_id", "url", "email", "phone_number", "rich_text", "formula", "rollup", "files", "place"];
const DEFAULT_COLUMNS = 6;
export function telling(source: Source, most = DEFAULT_COLUMNS): Property[] {
  const rank = (one: Property): number => (TELLING.includes(one.type) ? TELLING.indexOf(one.type) : 99);
  return [titleProperty(source), ...source.properties.filter((one) => one.type !== "title" && rank(one) < 99).sort((a, b) => rank(a) - rank(b)).slice(0, most - 1)];
}
export function columnsOf(given: string[], source: Source): Property[] {
  const names = given.flatMap((text) => splitNames(text, source));
  if (names.some((name) => /^(all|\*)$/i.test(name) && !source.properties.some((one) => same(one.name) === same(name)))) return [titleProperty(source), ...source.properties.filter((one) => one.type !== "title")];
  return [...new Set(names.map((name) => property(source, name)))];
}

export const rowOf = (page: Dict, columns: Property[], titles?: Map<string, string>, full = false): Dict => {
  const values = dict(page.properties);
  const byId = new Map(Object.values(values).map((value) => [decodeURIComponent(str(dict(value).id)), value]));
  const shownAs = (one: Property): string | number => {
    const value = values[one.name] ?? byId.get(one.id);
    const text = cut(cell(value, titles), full);
    return one.type === "number" || dict(dict(value)[str(dict(value).type)]).type === "number" ? figure(text) : text;
  };
  return { id: short(str(page.id)), ...Object.fromEntries(columns.map((one) => [one.name === "id" ? "id_" : one.name, shownAs(one)])) };
};

// ---- a saved view ----

/** A view of the database by its id, link or name. */
export async function viewId(at: Place, given: string): Promise<string> {
  const ref = parseRef(given);
  if (ref) return ref.view ?? ref.id;
  const ids = list(at.block.view_ids).map(String);
  const names = (await readRecords(ids.map((id) => ({ table: "collection_view", id })))).map((one) => str(one?.name));
  const hits = ids.filter((_, i) => same(names[i] as string) === same(given));
  return hits.length === 1 ? (hits[0] as string) : usage(hits.length ? `${hits.length} views of '${at.title}' are called '${given}'` : `'${at.title}' has no view '${given}'`, ids.map((id, i) => `${short(id)}  ${names[i] || "(no name)"}`));
}

/** What a view lets through: its own filter and the quick filters above it. */
export function viewFilter(saved: Dict): Dict | undefined {
  const quick = Object.entries(dict(saved.quick_filters)).flatMap(([id, condition]) => (Object.keys(dict(condition)).length ? [{ property: id, ...dict(condition) }] : []));
  return allOf([...(saved.filter ? [dict(saved.filter)] : []), ...quick]);
}

// ---- totals and groups ----

const AGGREGATES: Record<string, string> = { count: "count", sum: "sum", average: "average", avg: "average", median: "median", min: "min", max: "max", range: "range", values: "count_values", unique: "unique", empty: "empty", "not-empty": "not_empty", "percent-empty": "percent_empty", "percent-not-empty": "percent_not_empty", checked: "checked", unchecked: "unchecked", "percent-checked": "percent_checked", "percent-unchecked": "percent_unchecked", earliest: "earliest_date", latest: "latest_date" };
interface Aggregate {
  label: string;
  how: string;
  property?: Property;
}
function aggregates(given: string[], source: Source): Aggregate[] {
  return given.map((text) => {
    const at = text.indexOf(":");
    const how = AGGREGATES[(at < 0 ? text : text.slice(0, at)).trim().toLowerCase().replace(/_/g, "-")] ?? usage(`'${text}' is no total`, [`Totals: count, or <what>:<property> with ${Object.keys(AGGREGATES).filter((name) => name !== "count" && name !== "avg").join(", ")}`]);
    if (at < 0 && how !== "count") usage(`'${text}' needs a property: ${text}:<property>`);
    const one = at < 0 ? undefined : property(source, text.slice(at + 1).trim());
    return { label: one ? `${text.slice(0, at)} of ${one.name}` : "rows", how, ...(one ? { property: one } : {}) };
  });
}
const BY = ["day", "week", "month", "year", "option", "group", "letter", "exact"];

/** How the page groups by a property of this type; undefined: it cannot in one request, the rows are counted then. */
function grouping(one: Property, by: string | undefined): Dict | undefined {
  const raw = one.type === "people" ? "person" : one.type;
  const sort = { type: "manual" };
  if (["select", "multi_select", "checkbox", "relation", "created_by", "last_edited_by"].includes(one.type)) return { type: raw, property: one.id, sort };
  if (one.type === "people") return { type: raw, property: one.id, sort };
  if (one.type === "status") return { type: "status", property: one.id, sort, groupBy: by === "group" ? "group" : "option" };
  if (["date", "created_time", "last_edited_time"].includes(one.type)) return { type: raw, property: one.id, sort: { type: "ascending" }, groupBy: by ?? "month" };
  return undefined;
}

async function inPage(at: Place, filter: Dict | undefined, archived: string, reducers: Dict): Promise<Dict | undefined> {
  const inner = pageFilter(filter);
  const viewOf = str(at.view, str(list(at.block.view_ids)[0]));
  const spaceId = str(at.block.space_id);
  if (!inner || !viewOf) return undefined;
  const answer = dict(
    await api.call("query-collection", {
      body: {
        source: { type: "collection", id: at.source.id, spaceId },
        collectionView: { id: viewOf, spaceId },
        loader: { reducers, sort: [], filter: inner, userTimeZone: Intl.DateTimeFormat().resolvedOptions().timeZone, archiveStatus: archived === "archived" ? "ARCHIVED" : archived === "all" ? "ALL" : "NON_ARCHIVED" },
        clientType: "notion_app",
      },
    }),
  );
  return dict(dict(answer.result).reducerResults);
}

/** How many rows there are, or undefined when only reading them all would tell. */
export async function countRows(at: Place, filter?: Dict, archived = "active"): Promise<number | undefined> {
  try {
    const value = dict(dict((await inPage(at, filter, archived, { total: { type: "aggregation", aggregation: { aggregator: "count" } } }))?.total).aggregationResult).value;
    return typeof value === "number" ? value : undefined;
  } catch (error) {
    // The number is a kindness beside the rows; a filter the page does not know must not end the command.
    if (isAxiError(error)) return undefined;
    throw error;
  }
}

/** A number stands as a number in the output, a share or a date as text. */
const figure = (text: string): string | number => (/^-?\d+(\.\d+)?$/.test(text) ? Number(text) : text);
const shown = (value: unknown): string => {
  const one = dict(value);
  if (one.type === "date" && one.value) {
    const inner = dict(one.value);
    return [str(inner.start_date), str(inner.start_time), str(inner.end_date)].filter(Boolean).join(" ");
  }
  if (typeof one.value === "number") return String(Math.round(one.value * 1e6) / 1e6);
  return one.value === undefined || one.value === null ? "-" : str(one.value, JSON.stringify(one.value));
};

function reduce(how: string, texts: string[]): string {
  const filled = texts.filter((text) => text !== "" && text !== "-");
  const numbers = filled.map(Number).filter(Number.isFinite).sort((a, b) => a - b);
  const round = (n: number): string => String(Math.round(n * 1e6) / 1e6);
  const part = (n: number): string => `${texts.length ? Math.round((n / texts.length) * 1000) / 10 : 0}%`;
  const sum = numbers.reduce((a, b) => a + b, 0);
  const yes = texts.filter((text) => text === "yes").length;
  const days = [...filled].sort();
  const middle = numbers.length >> 1;
  const made: Record<string, () => string> = {
    count: () => String(texts.length),
    sum: () => round(sum),
    average: () => (numbers.length ? round(sum / numbers.length) : "-"),
    median: () => (numbers.length ? round(numbers.length % 2 ? (numbers[middle] as number) : ((numbers[middle - 1] as number) + (numbers[middle] as number)) / 2) : "-"),
    min: () => (numbers.length ? round(numbers[0] as number) : "-"),
    max: () => (numbers.length ? round(numbers.at(-1) as number) : "-"),
    range: () => (numbers.length ? round((numbers.at(-1) as number) - (numbers[0] as number)) : "-"),
    count_values: () => String(filled.length),
    unique: () => String(new Set(filled).size),
    empty: () => String(texts.length - filled.length),
    not_empty: () => String(filled.length),
    percent_empty: () => part(texts.length - filled.length),
    percent_not_empty: () => part(filled.length),
    checked: () => String(yes),
    unchecked: () => String(texts.length - yes),
    percent_checked: () => part(yes),
    percent_unchecked: () => part(texts.length - yes),
    earliest_date: () => days[0] ?? "-",
    latest_date: () => days.at(-1) ?? "-",
  };
  return (made[how] as () => string)();
}

/** Every row of the filter with these columns; pages follow each other because each names the next. */
export async function allRows(source: Source, columns: Property[], filter?: Dict, archived = "active", order: Dict[] = []): Promise<Dict[]> {
  const rows: Dict[] = [];
  let cursor: string | undefined;
  do {
    const answer: Dict = dict(await api.call("rest-rows", { path: { id: source.id }, query: { filter_properties: columns.map((one) => one.id) }, body: { page_size: 100, ...(filter ? { filter: byMoments(filter) } : {}), ...(order.length ? { sorts: order } : {}), ...(archived === "active" ? {} : { archive_status: archived }), ...(cursor ? { start_cursor: cursor } : {}) } }));
    rows.push(...dicts(answer.results));
    cursor = answer.has_more ? str(answer.next_cursor) : undefined;
  } while (cursor);
  return rows;
}

async function totals(parsed: Parsed, at: Place, filter: Dict | undefined, archived: string): Promise<Output> {
  const by = flagString(parsed, "group-by");
  const unit = flagString(parsed, "by");
  const wanted = [{ label: "rows", how: "count" }, ...aggregates(flagList(parsed, "total"), at.source).filter((one) => one.how !== "count")] as Aggregate[];
  const top = { ...head(view(`${by ? `rows of '${at.source.name}' by ${by}` : `totals of '${at.source.name}'`}${filter ? ", filtered" : ""}`), { page: address(at) }) };
  const aggregation = (one: Aggregate): Dict => ({ aggregator: one.how, ...(one.property ? { property: one.property.id } : {}) });
  const group = by ? property(at.source, by) : undefined;
  const form = group && unit !== "exact" && unit !== "letter" ? grouping(group, unit) : undefined;
  const percent = (one: Aggregate, text: string): string => (one.how.startsWith("percent") && text !== "-" && !text.endsWith("%") ? `${Math.round(Number(text) * (Number(text) <= 1 ? 1000 : 10)) / 10}%` : text);
  if (!group || form) {
    const reducers = Object.fromEntries(wanted.map((one, i) => [`t${i}`, form ? { type: "groups", version: "v2", groupBy: form, groupSortPreference: [], limit: 999, aggregation: { type: "independent", groupAggregation: aggregation(one) } } : { type: "aggregation", aggregation: aggregation(one) }]));
    const answer = await inPage(at, filter, archived, reducers).catch((error: unknown) => (isAxiError(error) && error.code === "NOTION_ERROR" ? undefined : Promise.reject(error)));
    if (answer && !form) return { ...top, as_of: asOf(), ...Object.fromEntries(wanted.map((one, i) => [one.label, figure(percent(one, shown(dict(answer[`t${i}`]).aggregationResult)))])) };
    if (answer && group) {
      const values = (i: number): Map<string, string> => new Map(Object.entries(dict(dict(answer[`t${i}`]).aggregationResults)).map(([key, one]) => [key, shown(dict(one).aggregationResult)]));
      const all = wanted.map((_, i) => values(i));
      const keys = [...(all[0] as Map<string, string>)].filter(([, n]) => n !== "0").map(([key]) => key);
      const names = await groupNames(group, keys);
      const order = group.options?.map((one) => one.name) ?? [];
      const rank = (key: string): number => (order.includes(names.get(key) as string) ? order.indexOf(names.get(key) as string) : key.endsWith(":uncategorized") ? 9e3 : 1e3);
      const rows = keys.map((key) => ({ key, row: { [group.name]: dateGroup(group, unit, cut(names.get(key) as string, false)), ...Object.fromEntries(wanted.map((one, i) => [one.label, figure(percent(one, all[i]?.get(key) ?? "-"))])) } })).sort((a, b) => rank(a.key) - rank(b.key) || (order.length || /date|time/.test(group.type) ? a.key.localeCompare(b.key) : 0));
      return { ...top, as_of: asOf(), groups: rows.length ? rows.map((one) => one.row) : empty("group", filter ? "of rows that fit the filter" : "in this data source"), ...(group.type === "multi_select" || group.type === "relation" || group.type === "people" ? { note: "a row with several values counts in each of its groups" } : {}) };
    }
  }
  // What the page cannot add up in one request is added up here, from all the rows.
  const need = [...new Set([titleProperty(at.source), ...(group ? [group] : []), ...wanted.flatMap((one) => (one.property ? [one.property] : []))])];
  const pages = await allRows(at.source, need, filter, archived);
  const titles = group && (group.type === "relation" || group.type === "rollup") ? await relatedTitles(pages) : undefined;
  const text = (page: Dict, one: Property): string => str(rowOf(page, [one], titles, true)[one.name === "id" ? "id_" : one.name]);
  const line = (rows: Dict[]): Dict => Object.fromEntries(wanted.map((one) => [one.label, figure(reduce(one.how, rows.map((page) => (one.property ? text(page, one.property) : "x"))))]));
  if (!group) return { ...top, as_of: asOf(), ...line(pages) };
  const groups = new Map<string, Dict[]>();
  for (const page of pages) {
    const said = text(page, group);
    const key = unit === "letter" ? (said[0] ?? "").toLocaleUpperCase("tr") : /date|time/.test(group.type) && said ? said.slice(0, unit === "year" ? 4 : unit === "month" ? 7 : 10) : said;
    groups.set(key || "-", [...(groups.get(key || "-") ?? []), page]);
  }
  return { ...top, as_of: asOf(), groups: groups.size ? [...groups].sort(([a], [b]) => a.localeCompare(b, "tr", { numeric: true })).map(([key, rows]) => ({ [group.name]: key, ...line(rows) })) : empty("group", "in this data source") };
}

/** A month or a year is named by its first day in the answer. */
const dateGroup = (group: Property, unit: string | undefined, name: string): string => (/date|time/.test(group.type) && /^\d{4}-/.test(name) ? name.slice(0, unit === "year" ? 4 : unit === "day" || unit === "week" ? 10 : 7) : name);

/** The page names a group by what is in it: an option by its words, a person or a row by an id. */
async function groupNames(group: Property, keys: string[]): Promise<Map<string, string>> {
  const bare = (key: string): string => key.slice(key.indexOf(":") + 1).replace(/^by_(option|group)-/, "");
  const none = group.type === "checkbox" ? "no" : "-";
  const said = new Map(keys.map((key) => [key, bare(key) === "uncategorized" ? none : group.type === "checkbox" && bare(key) === "true" ? "yes" : bare(key)]));
  if (group.type === "relation") {
    const ids = keys.filter((key) => said.get(key) !== none);
    const titles = await relatedTitles([{ properties: { x: { type: "relation", relation: ids.map((key) => ({ id: said.get(key) })) } } }]);
    for (const key of ids) said.set(key, titles.get(short(said.get(key) as string)) ?? (said.get(key) as string));
  }
  if (/people|_by$/.test(group.type) && keys.some((key) => said.get(key) !== none)) {
    const people = await users();
    for (const key of keys) said.set(key, people.find((one) => one.id === said.get(key))?.name ?? (said.get(key) as string));
  }
  return said;
}

// ---- SQL ----

async function sql(parsed: Parsed): Promise<Output> {
  const places = await mapLimit(parsed.positionals, 4, (one) => locate(one));
  const source = flagString(parsed, "source");
  const first = source && places[0] ? { ...places[0], source: (await locate(parsed.positionals[0] as string, { source })).source } : places[0];
  const urls = [first as Place, ...places.slice(1)].map((one) => `collection://${one.source.id}`);
  // `db`, or `db1`, `db2` for several, stand for the databases, whose own names in SQL nobody can type.
  const text = (flagString(parsed, "sql") as string).replace(/(["'`])(?:(?!\1).)*\1|\bdb([1-9]?)\b/gi, (word, mark: string | undefined, n: string) => (mark ? word : urls[Number(n || 1) - 1] ? `"${urls[Number(n || 1) - 1]}"` : word));
  const params = flagList(parsed, "param").map((value) => (/^-?\d+(\.\d+)?$/.test(value) ? Number(value) : value));
  const answer = await callTool("mcp-query", { data: { mode: "sql", data_source_urls: urls, query: text, ...(params.length ? { params } : {}) } }).catch((error: unknown) => {
    const said = isAxiError(error) ? /the workspace has used up its allowance.*/.exec(error.message)?.[0] : undefined;
    if (!said) throw error;
    return fail("RATE_LIMITED", said, ALLOWANCE_HELP);
  });
  if (answer.text && !answer.results) fail("NOTION_ERROR", `Notion did not run the query: ${str(answer.text)}`, [`The columns: \`${BIN} db ${quote(parsed.positionals[0] as string)}\`; a date is "date:<property>:start"`]);
  const full = flagBool(parsed, "full");
  const rows = dicts(answer.results).map((row) => Object.fromEntries(Object.entries(row).map(([key, value]) => [key, typeof value === "string" ? cut(value.replace(/^https:\/\/(?:app|www)\.notion\.(?:com|so)\/(?:p\/)?(?:[^/?#]*-)?([0-9a-f]{32})(?:\?\S*)?$/, "$1"), full) : value === null ? "" : value])));
  const file = flagString(parsed, "csv");
  if (file) return saved(file, rows, first as Place);
  return {
    ...head(view(`SQL over ${places.map((one) => `'${one.title}'`).join(", ")}`), { page: address(first as Place) }),
    as_of: asOf(),
    ...(rows.length ? { count: count(rows.length, answer.has_more ? undefined : rows.length, "row"), rows, open: `\`${BIN} page <id>\`` } : { rows: empty("row", "for this query") }),
    ...(answer.has_more ? { help: ["Notion cut the answer: add LIMIT and OFFSET to the query"] } : {}),
  };
}

// ---- files ----

const csvCell = (value: unknown): string => {
  const text = str(value);
  return /[",\n\r]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
};
async function saved(file: string, rows: Dict[], at: Place): Promise<Output> {
  const names = [...new Set(rows.flatMap((row) => Object.keys(row)))];
  const path = resolvePath(file);
  await writeFile(path, `${[names, ...rows.map((row) => names.map((name) => row[name]))].map((line) => line.map(csvCell).join(",")).join("\r\n")}\r\n`).catch(() => fail("IO_ERROR", `could not write ${path}`));
  return { ...head(view(`rows of '${at.source.name}' as CSV`), { page: address(at) }), as_of: asOf(), saved: path, rows: plural(rows.length, "row"), columns: names.join(", ") };
}

// ---- the command ----

export const ROW_FLAGS: FlagSpec[] = [
  { name: "columns", short: "c", type: "repeat", value: "<names>", desc: "Exactly these properties, in this order, with commas between; `all` for every one (default: the title and five that tell most)" },
  WHERE,
  { name: "sort", type: "repeat", value: "<property [desc]>", desc: "Order: `Due desc, Name`; also `created` and `edited`" },
  { name: "view", type: "string", value: "<name|id|link>", desc: "Run a saved view: its filter, order and columns; --where narrows it further" },
];

export const query: Command = withFreshSchema({
  spec: {
    path: "db query",
    summary: "Rows of a database: filter, order, columns, a saved view, SQL, totals, groups, CSV",
    positionals: [{ ...DATABASE, variadic: true }],
    flags: [
      ...ROW_FLAGS,
      ...pageFlags("up to 100 rows; 25 without --limit"),
      { name: "all", type: "boolean", desc: "Every row, whatever --limit says" },
      { name: "count", type: "boolean", desc: "Only how many rows there are" },
      { name: "group-by", type: "string", value: "<property>", desc: "Rows per value of a property" },
      { name: "by", type: "string", value: BY.join("|"), choices: BY, desc: "How --group-by takes a date (default month), a status (option) or a text (exact, letter)" },
      { name: "total", type: "repeat", value: "<what:property>", desc: "sum, average, median, min, max, range, unique, empty, not-empty, checked, earliest, latest ... of a property, over all rows or per group" },
      { name: "resolve", type: "boolean", desc: "Related rows by their titles, not ids (one more request)" },
      { name: "csv", type: "string", value: "<file>", desc: "Write all rows to a CSV file instead" },
      { name: "archived", type: "string", value: "only|with", choices: ["only", "with"], desc: "The archived rows, alone or with the others" },
      { name: "sql", type: "string", value: "<SELECT ...>", desc: "SQL; `db` stands for the database, `db1`, `db2` for several: SELECT Name FROM db WHERE Status = ?" },
      { name: "param", type: "repeat", value: "<value>", desc: "A value for a ? of --sql" },
      FILTER,
      SOURCE,
      { name: "full", type: "boolean", desc: "Whole cells; else they end after 200 characters" },
    ],
    notes: [...WHERE_HELP, "Whether SQL may join several databases depends on the workspace's plan"],
    examples: [`${BIN} db query Tasks --where "Status != Done and Due <= today" --sort Due --columns "Name, Status, Due"`, `${BIN} db query Tasks --group-by Status --total sum:Hours`, `${BIN} db query Tasks --sql "SELECT Status, count(*) n FROM db GROUP BY Status"`],
    screen: "list",
  },
  run: async (parsed) => {
    if (flagString(parsed, "sql")) return sql(parsed);
    if (parsed.positionals.length > 1) usage("only --sql takes several databases", /^\s*(select|with)\s/i.test(parsed.positionals[1] as string) ? [`SQL goes with its flag: \`${BIN} db query ${parsed.positionals[0]} --sql "SELECT ..."\``] : ["Put a title with spaces in quotes"]);
    const named = await place(parsed);
    const archived = { only: "archived", with: "all" }[flagString(parsed, "archived") ?? ""] ?? "active";
    const named_ = flagString(parsed, "view");
    const viewOf = named_ ? await viewId(named, named_) : named.view;
    const saved_ = viewOf ? dict(await api.call("rest-view", { path: { id: viewOf } })) : undefined;
    // A view may show the data source of another database.
    const at: Place = saved_?.data_source_id && !flagString(parsed, "source") ? { ...named, source: await sourceIn(named, str(saved_.data_source_id)) } : named;
    const own = await where(flagList(parsed, "where"), at.source);
    const raw = flagString(parsed, "filter");
    const filter = allOf([...(saved_ ? [viewFilter(saved_)].filter((one) => one !== undefined) : []), ...(own ? [own] : []), ...(raw ? [asJson(raw, "--filter")] : [])]);
    const scope: Place = viewOf ? { ...at, view: viewOf } : at;
    if (flagBool(parsed, "count") || flagString(parsed, "group-by") || flagList(parsed, "total").length) return totals(parsed, scope, filter, archived);

    const given = flagList(parsed, "columns");
    const inView = dicts(dict(saved_?.configuration).properties).filter((one) => one.visible !== false).map((one) => at.source.properties.find((entry) => entry.id === decodeURIComponent(str(one.property_id)) || entry.name === one.property_name));
    const fromView = inView.filter((one): one is Property => one !== undefined);
    const columns = given.length ? columnsOf(given, at.source) : fromView.length ? [...new Set([titleProperty(at.source), ...fromView])] : telling(at.source);
    const wanted = sorts(flagList(parsed, "sort"), at.source);
    const order = wanted.length ? wanted : dicts(saved_?.sorts);
    const full = flagBool(parsed, "full");
    const resolved = flagBool(parsed, "resolve");
    const file = flagString(parsed, "csv");
    if (file) {
      const pages = await allRows(at.source, columns, filter, archived, order);
      const titles = resolved ? await relatedTitles(pages) : undefined;
      return { ...(await saved(file, pages.map((page) => rowOf(page, columns, titles, true)), scope)), ...leftOut(at.source, columns) };
    }
    const { limit, after } = pagePaging(parsed);
    const total = after || flagBool(parsed, "all") ? undefined : countRows(scope, filter, archived);
    const read = await walkPages(site, {
      list: `rows ${at.source.id} ${JSON.stringify([filter, order, columns.map((one) => one.id), archived])}`,
      limit: limit ?? 25,
      after,
      all: flagBool(parsed, "all"),
      ask: async (cursor, missing) => dict(await api.call("rest-rows", { path: { id: at.source.id }, query: { filter_properties: columns.map((one) => one.id) }, body: { page_size: Math.min(100, missing ?? 100), ...(filter ? { filter: byMoments(filter) } : {}), ...(order.length ? { sorts: order } : {}), ...(archived === "active" ? {} : { archive_status: archived }), ...(cursor ? { start_cursor: cursor } : {}) } })),
      rows: (page) => dicts(page.results),
      id: (row) => str(row.id),
      next: (page) => (page.has_more ? str(page.next_cursor) : undefined),
    });
    rememberRows(read.rows.map((row) => str(row.id)), at.source.id);
    rememberTypes(read.rows);
    const titles = resolved ? await relatedTitles(read.rows) : undefined;
    const all = await total;
    const again = [`${BIN} db query ${quote(parsed.positionals[0] as string)}`, ...["columns", "where", "sort"].flatMap((name) => flagList(parsed, name).map((value) => `--${name} ${quote(value)}`)), ...["view", "filter", "archived", "source"].flatMap((name) => (flagString(parsed, name) ? [`--${name} ${quote(flagString(parsed, name) as string)}`] : [])), ...["resolve", "full"].flatMap((name) => (flagBool(parsed, name) ? [`--${name}`] : [])), ...(limit === undefined ? [] : [`--limit ${flagInt(parsed, "limit")}`])].join(" ");
    const left = at.source.properties.filter((one) => !columns.includes(one)).map((one) => one.name);
    const links = columns.some((one) => one.type === "relation") && !resolved && read.rows.some((row) => dicts(Object.values(dict(row.properties))).some((value) => list(value.relation).length));
    return cursorView({
      name: "rows",
      noun: "row",
      view: view(`rows of '${at.source.name}'${archived === "active" ? "" : archived === "archived" ? ", archived ones only" : ", archived ones too"}${saved_ ? `, view '${str(saved_.name)}'` : ""}${filter ? ", filtered" : ""}`, order.length ? undefined : "in the order of the site"),
      page: address(scope),
      open: `${BIN} page <id>`,
      rows: read.rows.map((row) => rowOf(row, columns, titles, full)),
      // Rows come and go between the two requests.
      total: all !== undefined && all >= read.rows.length ? all : undefined,
      after,
      next: read.next,
      emptyScope: filter ? "that fit the filter" : "in this data source",
      moreCommand: again,
      extra: { ...walkNotes(read), ...(!given.length && !fromView.length && left.length ? { other_columns: left.join(", ") } : {}) },
      help: [...(links ? ["Related rows stand as ids: `--resolve` gives their titles for one more request"] : []), ...(after || given.length ? [] : [`Change one: \`${BIN} db set <id> "<property>=<value>"\``])],
    });
  },
});
