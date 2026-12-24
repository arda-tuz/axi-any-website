import { randomUUID } from "node:crypto";
import type { Fake } from "axi-site-kit/testing";

type Json = any;

const id = (n: number): string => `0e0ebbbb-0000-4000-8000-${String(n).padStart(12, "0")}`;
export const TASKS = id(1);
export const TASKS_SOURCE = id(2);
export const PROJECTS = id(3);
export const PROJECTS_SOURCE = id(4);
export const TABLE = id(5);
export const BOARD = id(6);
export const PAGE = id(7);
export const PLAIN = id(8);
export const ADA = id(9);
export const GARDEN = id(20);
export const ROOF = id(21);
export const ROWS = [id(31), id(32), id(33), id(34)] as const;
/** The first workspace of the account in the site's own fixtures. */
export const SPACE = "0e0e18de-293e-4f2a-8292-b63833aea3a4";
export const ME = "0e0e70ff-6bc8-48e0-8cd0-6c882077435f";
export const bare = (one: string): string => one.replace(/-/g, "");

export interface Row {
  id: string;
  source: string;
  /** Values as the official API has them, by the id of the property. */
  values: Record<string, Json>;
  archived?: boolean;
  gone?: boolean;
  template?: boolean;
  icon?: Json;
  markdown?: string;
  /** What it was made from. */
  from?: Json;
}
export interface Notion {
  records: Record<string, Record<string, Json>>;
  rows: Row[];
  /** What the site was asked to change, in order. */
  sent: Array<{ of: string; body: Json }>;
  /** The id of the record of this name, for tests that made it. */
  named: (table: string, name: string) => string;
  /** The value of a property of a row, by names. */
  value: (row: string, property: string) => Json;
  /** A view as the official API and as the MCP server show it, and a new one: for the fake of the group `view`. */
  restView: (view: Json) => Json;
  printed: (view: Json) => string;
  addView: (database: string, source: string, name: string, type: string, saved: Json) => Json;
}

const REST: Record<string, string> = { text: "rich_text", person: "people", file: "files", auto_increment_id: "unique_id" };
const RAW: Record<string, string> = Object.fromEntries(Object.entries(REST).map(([raw, rest]) => [rest, raw]));
const text = (pieces: Json): string => (pieces ?? []).map((one: Json) => one.plain_text ?? one.text?.content ?? "").join("");
const pieces = (words: string): Json[] => (words ? [{ type: "text", text: { content: words, link: null }, plain_text: words }] : []);
const refuse = (message: string, status = 400): Json => ({ status, body: { object: "error", status, code: status === 404 ? "object_not_found" : "validation_error", message }, unchecked: true });

/** A small Notion: a database of tasks and one of projects on a page, kept as records like the page's own, with all three ways in on them. */
export default function install(fake: Fake): Notion {
  const records: Notion["records"] = { block: {}, collection: {}, collection_view: {}, automation: {}, automation_action: {}, layout: {} };
  const rows: Row[] = [];
  const sent: Notion["sent"] = [];
  const at = (table: string, one: string): Json => records[table]?.[one];
  const source = (one: string): Json => at("collection", one);
  const words = (value: Json): string => (value ?? []).map((one: Json) => one[0]).join("");
  const put = (table: string, record: Json): Json => ((records[table] ??= {})[record.id] = { alive: true, space_id: SPACE, version: 1, ...record });

  // ---- what is there at the start ----
  const option = (value: string, color = "default"): Json => ({ id: randomUUID(), value, color });
  const statuses = [option("Open", "gray"), option("Doing", "blue"), option("Done", "green")];
  const database = (one: string, collection: string, name: string, views: string[], schema: Json, more: Json = {}): void => {
    put("block", { id: one, type: "collection_view", parent_id: PAGE, parent_table: "block", collection_id: collection, view_ids: views, format: { collection_pointer: { id: collection, table: "collection", spaceId: SPACE } } });
    put("collection", { id: collection, name: [[name]], parent_id: one, parent_table: "block", schema, format: {}, ...more });
  };
  put("block", { id: PAGE, type: "page", properties: { title: [["Home"]] }, content: [TASKS, PROJECTS], parent_id: SPACE, parent_table: "space" });
  put("block", { id: PLAIN, type: "page", properties: { title: [["Plain"]] }, content: [], parent_id: PAGE, parent_table: "block" });
  database(TASKS, TASKS_SOURCE, "Tasks", [TABLE, BOARD], {
    title: { name: "Name", type: "title" },
    stat: { name: "Status", type: "status", options: statuses, groups: ["To-do", "In progress", "Complete"].map((name, i) => ({ id: randomUUID(), name, color: "gray", optionIds: [statuses[i].id] })) },
    hour: { name: "Hours", type: "number", number_format: "number" },
    date: { name: "Due", type: "date" },
    tags: { name: "Tags", type: "multi_select", options: [option("a & b"), option("urgent", "red")] },
    pers: { name: "Owner", type: "person" },
    proj: { name: "Project", type: "relation", collection_id: PROJECTS_SOURCE, version: "v2", property: "task" },
    okay: { name: "Okay", type: "checkbox" },
    twic: { name: "Twice", type: "formula", formula2: { code: [["‣", [["fpp", { name: "Hours", property: "hour" }]]], [" * 2"]], result_type: { type: "number" } } },
    numb: { name: "No", type: "auto_increment_id" },
  }, { icon: "🗂", description: [["What is to do"]] });
  database(PROJECTS, PROJECTS_SOURCE, "Projects", [id(10)], { title: { name: "Name", type: "title" }, budg: { name: "Budget", type: "number", number_format: "euro" } });
  const view = (one: string, database_: string, collection: string, name: string, type: string, saved: Json = {}): Json => put("collection_view", { id: one, name, type, parent_id: database_, parent_table: "block", format: { collection_pointer: { id: collection, table: "collection", spaceId: SPACE } }, saved: { filter: null, sorts: [], quick_filters: null, configuration: { type }, ...saved } });
  view(TABLE, TASKS, TASKS_SOURCE, "All", "table");
  view(BOARD, TASKS, TASKS_SOURCE, "By status", "board", { filter: { property: "hour", number: { greater_than: 2 } }, sorts: [{ property: "hour", direction: "descending" }], configuration: { type: "board", properties: [{ property_id: "hour", property_name: "Hours", visible: true }] } });
  view(id(10), PROJECTS, PROJECTS_SOURCE, "All", "table");
  const row = (one: string, of: string, values: Json, more: Partial<Row> = {}): Row => {
    const made: Row = { id: one, source: of, values, ...more };
    rows.push(made);
    return made;
  };
  row(GARDEN, PROJECTS_SOURCE, { title: pieces("Garden, front"), budg: 100 });
  row(ROOF, PROJECTS_SOURCE, { title: pieces("Roof"), budg: 900 });
  row(ROWS[0], TASKS_SOURCE, { title: pieces("Buy <seeds> & soil"), stat: { name: "Open" }, hour: 1, date: { start: "2026-05-01", end: null }, tags: [{ name: "a & b" }], pers: [{ id: ME, name: "Reader" }], proj: [{ id: GARDEN }], okay: false });
  row(ROWS[1], TASKS_SOURCE, { title: pieces("Dig"), stat: { name: "Doing" }, hour: 3, date: { start: "2026-05-20T09:00:00.000+03:00", end: null }, tags: [], pers: [], proj: [{ id: GARDEN }, { id: ROOF }], okay: true });
  row(ROWS[2], TASKS_SOURCE, { title: pieces("Çatı ölç"), stat: { name: "Done" }, hour: 5, date: null, tags: [{ name: "urgent" }, { name: "a & b" }], pers: [], proj: [], okay: true });
  row(ROWS[3], TASKS_SOURCE, { title: pieces("Old one"), stat: { name: "Done" }, hour: 8, date: null, tags: [], pers: [], proj: [], okay: false }, { archived: true });

  // ---- rows as the official API shows them ----
  const byName = (of: string, name: string): [string, Json] | undefined => Object.entries(source(of).schema as Json).find(([key, one]: [string, Json]) => one.name === name || key === name || encodeURIComponent(key) === name) as [string, Json] | undefined;
  const live = (one: Row): boolean => !one.gone && !one.template;
  const shown = (one: Row, key: string, property: Json): Json => {
    const type = REST[property.type] ?? property.type;
    const held = one.values[key];
    const value = type === "formula" ? { type: "number", number: (one.values.hour ?? 0) * 2 } : type === "unique_id" ? { prefix: source(one.source).prefix ?? null, number: rows.indexOf(one) } : held === undefined ? (["title", "rich_text", "multi_select", "people", "relation", "files"].includes(type) ? [] : type === "checkbox" ? false : null) : held;
    return { id: encodeURIComponent(key), type, [type]: value };
  };
  const page = (one: Row, only?: string[]): Json => ({ object: "page", id: one.id, created_time: "2026-04-01T08:00:00.000Z", last_edited_time: "2026-04-02T08:00:00.000Z", in_trash: one.gone === true, is_archived: one.archived === true, parent: { type: "data_source_id", data_source_id: one.source, database_id: source(one.source).parent_id }, properties: Object.fromEntries(Object.entries(source(one.source).schema as Json).filter(([key]) => !only?.length || only.includes(key) || only.includes(encodeURIComponent(key))).map(([key, property]: [string, Json]) => [property.name, shown(one, key, property)])), url: `https://app.notion.com/p/${bare(one.id)}` });

  /** The values of a request as they are kept, or what is wrong with them. A choice that is not there yet is made, as the site does. */
  const take = (of: string, given: Json): { values: Json } | { error: string } => {
    const values: Json = {};
    for (const [name, value] of Object.entries((given ?? {}) as Json) as Array<[string, Json]>) {
      const found = byName(of, name);
      if (!found) return { error: `${name} is not a property that exists.` };
      const [key, property] = found;
      const type = REST[property.type] ?? property.type;
      let held = value[type];
      if (held === undefined) return { error: `${name} is expected to be ${type}.` };
      if (type === "status" && held && !property.options.some((one: Json) => one.value === held.name)) return { error: `Status option "${held.name}" does not exist".` };
      if (type === "select" || type === "multi_select") for (const one of [held].flat().filter(Boolean)) if (!property.options.some((entry: Json) => entry.value === one.name)) property.options.push(option(one.name));
      if (type === "title" || type === "rich_text") held = held.map((one: Json) => ({ ...one, plain_text: one.text.content }));
      if (type === "email" && held && !/@/.test(held)) return { error: `body failed validation: ${name} is no email` };
      values[key] = held;
    }
    return { values };
  };
  const plain = (value: Json): string => (Array.isArray(value) ? value.map((one) => one.name ?? one.id ?? one.plain_text ?? "").join(",") : value === null || value === undefined ? "" : typeof value === "object" ? (value.name ?? value.start ?? "") : String(value));
  const fits = (one: Row, filter: Json): boolean => {
    if (!filter) return true;
    if (filter.and) return filter.and.every((part: Json) => fits(one, part));
    if (filter.or) return filter.or.some((part: Json) => fits(one, part));
    const [key = ""] = byName(one.source, filter.property) ?? [];
    const [type, how] = Object.entries(filter).find(([name]) => name !== "property" && name !== "type" && name !== "timestamp") as [string, Json];
    const held = filter.timestamp ? "2026-05-20T12:00:00.000Z" : type === "formula" ? (one.values.hour ?? 0) * 2 : one.values[key];
    const [operator, wanted] = Object.entries(type === "formula" ? (Object.values(how)[0] as Json) : how)[0] as [string, Json];
    const said = plain(held);
    const utc = (text: string): string => new Date(text).toISOString();
    const order = (one: string, other: string): number => (/T/.test(other) ? utc(one).localeCompare(utc(other)) : utc(one).slice(0, 10).localeCompare(other));
    const tests: Record<string, () => boolean> = {
      equals: () => (typeof wanted === "boolean" ? (held ?? false) === wanted : said === String(wanted)),
      does_not_equal: () => (typeof wanted === "boolean" ? (held ?? false) !== wanted : said !== String(wanted)),
      contains: () => (Array.isArray(held) && type !== "title" ? held.some((entry) => entry.name === wanted || entry.id === (wanted === "me" ? ME : wanted)) : said.toLowerCase().includes(String(wanted).toLowerCase())),
      does_not_contain: () => !(tests.contains as () => boolean)(),
      starts_with: () => said.startsWith(wanted),
      ends_with: () => said.endsWith(wanted),
      is_empty: () => said === "",
      is_not_empty: () => said !== "",
      greater_than: () => said !== "" && Number(held) > wanted,
      less_than: () => said !== "" && Number(held) < wanted,
      greater_than_or_equal_to: () => said !== "" && Number(held) >= wanted,
      less_than_or_equal_to: () => said !== "" && Number(held) <= wanted,
      // As the site: a day is a day of UTC, a moment is compared as one.
      before: () => said !== "" && order(said, wanted) < 0,
      after: () => said !== "" && order(said, wanted) > 0,
      on_or_before: () => said !== "" && order(said, wanted) <= 0,
      on_or_after: () => said !== "" && order(said, wanted) >= 0,
    };
    const test = tests[operator];
    if (!test) throw new Error(`the fake knows no operator ${operator}`);
    return test();
  };

  fake.handle("rest-rows", ({ path, query, body }) => {
    const of = path.split("/")[3] as string;
    if (!source(of)) return refuse("Could not find data source", 404);
    const { filter, sorts, page_size: size = 100, start_cursor: cursor, archive_status: archived = "active" } = (body ?? {}) as Json;
    const only = [(query as Json).filter_properties ?? []].flat() as string[];
    const unknown = JSON.stringify(filter ?? {}).match(/"property":"([^"]+)"/g)?.find((one) => !byName(of, JSON.parse(`{${one}}`).property));
    if (unknown || only.some((one) => !byName(of, one))) return refuse(`Could not find property ${unknown ?? only.join()}`);
    const all = rows.filter((one) => one.source === of && live(one) && (archived === "all" || (one.archived === true) === (archived === "archived")) && fits(one, filter));
    for (const { property, direction } of [...(sorts ?? [])].reverse()) {
      const [key = ""] = byName(of, property) ?? [];
      const compare = (a: Row, b: Row): number => (typeof a.values[key] === "number" ? a.values[key] - b.values[key] : plain(a.values[key]).localeCompare(plain(b.values[key])));
      all.sort((a, b) => (direction === "descending" ? compare(b, a) : compare(a, b)));
    }
    const from = cursor ? all.findIndex((one) => one.id === cursor) : 0;
    const part = all.slice(from, from + size);
    const next = all[from + size];
    return { body: { object: "list", results: part.map((one) => page(one, only)), has_more: next !== undefined, next_cursor: next?.id ?? null }, unchecked: true };
  });
  fake.handle("rest-row-create", ({ body }) => {
    const { parent, properties, ...more } = body as Json;
    const made = take(parent.data_source_id, properties);
    if ("error" in made) return refuse(made.error);
    sent.push({ of: "row", body });
    const template = rows.find((one) => one.template && one.id === more.template?.template_id);
    return { body: page(row(randomUUID(), parent.data_source_id, { ...template?.values, ...made.values }, { ...(more.markdown ? { markdown: more.markdown } : {}), ...(more.icon ? { icon: more.icon } : {}), ...(more.template ? { from: more.template } : {}) })), unchecked: true };
  });
  const oneRow = (path: string): Row | undefined => rows.find((one) => one.id === path.split("/")[3]);
  fake.handle("rest-page", ({ path }) => {
    const one = oneRow(path);
    return one && { body: page(one), unchecked: true };
  });
  fake.handle("rest-page-update", ({ path, body }) => {
    const one = oneRow(path);
    if (!one) return undefined;
    const { properties, icon, in_trash: gone } = body as Json;
    const made = take(one.source, properties);
    if ("error" in made) return refuse(made.error);
    sent.push({ of: "row-change", body });
    Object.assign(one.values, made.values);
    if (icon !== undefined) one.icon = icon;
    if (gone !== undefined) one.gone = gone;
    return { body: page(one), unchecked: true };
  });

  // ---- the page's records ----
  const rowRecord = (one: Row): Json => ({ id: one.id, type: "page", properties: { title: [[text(one.values.title)]] }, parent_id: one.source, parent_table: "collection", alive: !one.gone, format: { ...(one.icon ? { page_icon: one.icon.emoji } : {}), ...(records.template?.[one.id] ?? {}) }, space_id: SPACE });
  fake.handle("records", ({ body }) => {
    const map: Json = { __version__: 3 };
    for (const { pointer } of (body as Json).requests) {
      const kept = at(pointer.table, pointer.id) ?? (pointer.table === "block" ? rows.filter((one) => one.id === pointer.id).map(rowRecord)[0] : undefined);
      (map[pointer.table] ??= {})[pointer.id] = { spaceId: SPACE, value: kept ? { value: kept, role: "editor" } : { role: "none" } };
    }
    return { body: { recordMap: map }, unchecked: true };
  });
  fake.handle("transact", ({ body }) => {
    sent.push({ of: "transact", body });
    for (const { pointer, path, command, args } of (body as Json).transactions.flatMap((one: Json) => one.operations)) {
      let holder = at(pointer.table, pointer.id);
      if (!holder) return refuse("no such record");
      const change = command === "updateCollectionPropertySchema" ? args.primitiveOp : { command, args };
      const keys = [...path];
      if (change.command === "update") {
        for (const key of keys) holder = holder[key] ??= {};
        for (const [key, value] of Object.entries(change.args as Json)) holder[key] = pointer.table === "collection" && path[0] === "schema" && path.length === 1 ? { ...(holder[key] ?? {}), ...(value as Json) } : value;
      } else if (change.command === "set") {
        const last = keys.pop();
        for (const key of keys) holder = holder[key] ??= {};
        holder[last] = change.args;
      } else return undefined;
    }
    return { body: {}, unchecked: true };
  });
  fake.handle("find", ({ body }) => {
    const { query } = body as Json;
    const low = String(query).toLowerCase();
    const databases = Object.values(records.block as Json).filter((one: Json) => one.type.startsWith("collection_view") && one.alive !== false && words(source(one.collection_id)?.name).toLowerCase().includes(low)) as Json[];
    const pages = Object.values(records.block as Json).filter((one: Json) => one.type === "page" && words(one.properties.title).toLowerCase().includes(low)) as Json[];
    const wrap = (one: Json): Json => ({ value: { value: one, role: "editor" } });
    return { body: { results: [...databases, ...pages].map((one) => ({ id: one.id })), total: databases.length, recordMap: { block: Object.fromEntries([...databases, ...pages].map((one: Json) => [one.id, wrap(one)])), collection: Object.fromEntries(databases.map((one) => [one.collection_id, wrap(source(one.collection_id))])) } }, unchecked: true };
  });
  const purged = (table: string, one: string): void => {
    delete records[table]?.[one];
    for (const [key, collection] of Object.entries(records.collection as Json) as Array<[string, Json]>) if (collection.parent_id === one) delete (records.collection as Json)[key];
  };
  fake.handle("db-purge", ({ body }) => {
    sent.push({ of: "purge", body });
    for (const one of (body as Json).records) purged(one.table, one.id);
    return { body: { recordMap: { __version__: 3 } }, unchecked: true };
  });
  fake.handle("db-restore", ({ body }) => {
    const { pointer } = body as Json;
    at(pointer.table, pointer.id).alive = true;
    return { body: { recordMap: { __version__: 3 } }, unchecked: true };
  });

  // ---- counts and groups ----
  const fromPage = (filter: Json): Json => {
    if (filter.filters) return filter.filters.length ? { [filter.operator]: filter.filters.map(fromPage) } : undefined;
    const { property, filter: inner } = filter;
    const type = source(TASKS_SOURCE).schema[property]?.type ?? "title";
    const value = [inner.value].flat().map((one: Json) => (one && typeof one === "object" ? (one.value?.start_date ?? one.value?.id ?? one.value) : one))[0];
    const operator = String(inner.operator).replace(/^(status|enum|string|number|person|relation|checkbox|date)_/, "");
    return { property, [REST[type] ?? type]: { [{ is: type === "multi_select" ? "contains" : "equals", is_not: "does_not_equal", is_before: "before", is_after: "after", is_on_or_before: "on_or_before", is_on_or_after: "on_or_after" }[operator] ?? operator]: value ?? true } };
  };
  fake.handle("query-collection", ({ body }) => {
    const { source: from, loader } = body as Json;
    const wanted = loader.archiveStatus;
    const all = rows.filter((one) => one.source === from.id && live(one) && (wanted === "ALL" || (one.archived === true) === (wanted === "ARCHIVED")) && fits(one, fromPage(loader.filter)));
    const add = (some: Row[], { aggregator, property }: Json): Json => {
      const numbers = some.map((one) => one.values[property]).filter((one) => typeof one === "number") as number[];
      const sum = numbers.reduce((a, b) => a + b, 0);
      return { type: "number", value: { count: some.length, sum, average: sum / (numbers.length || 1), max: Math.max(...numbers), checked: some.filter((one) => one.values[property]).length, percent_checked: some.filter((one) => one.values[property]).length / (some.length || 1) }[aggregator as string] };
    };
    const reducerResults = Object.fromEntries(Object.entries(loader.reducers as Json).map(([key, reducer]: [string, Json]) => {
      if (reducer.type === "aggregation") return [key, { type: "aggregation", aggregationResult: add(all, reducer.aggregation) }];
      const { property, type } = reducer.groupBy;
      const groups = new Map<string, Row[]>();
      for (const one of all) {
        const names = [one.values[property]].flat().map((entry) => (type === "date" ? plain(entry).slice(0, 7) && `${plain(entry).slice(0, 7)}-01` : (entry?.name ?? entry?.id ?? ""))).filter(Boolean);
        for (const name of names.length ? names : [""]) {
          const key_ = name ? (type === "status" ? `status:by_option-${name}` : `${type}:${name}`) : `${type}:uncategorized`;
          groups.set(key_, [...(groups.get(key_) ?? []), one]);
        }
      }
      return [key, { type: "groups", version: "v2", aggregationResults: Object.fromEntries([...groups].map(([name, some]) => [name, { aggregationResult: add(some, reducer.aggregation.groupAggregation) }])) }];
    }));
    return { body: { result: { type: "reducer", reducerResults }, recordMap: { __version__: 3 } }, unchecked: true };
  });

  // ---- databases and their properties by the official API ----
  const propertyOf = (name: string, given: Json, old: Json = {}): Json => {
    const [type, inner] = Object.entries(given).find(([key]) => !["name", "description", "type"].includes(key)) ?? [];
    if (!type) return { ...old, ...(given.name ? { name: given.name } : {}) };
    const settings = (inner ?? {}) as Json;
    const options = settings.options?.map((one: Json) => ({ id: one.id ?? old.options?.find((entry: Json) => entry.value === one.name)?.id ?? randomUUID(), value: one.name, color: one.color ?? "default" }));
    const made: Json = { name: given.name ?? name, type: RAW[type] ?? type, ...(options ? { options } : {}) };
    if (type === "status") made.groups = ["To-do", "In progress", "Complete"].map((group) => ({ id: randomUUID(), name: group, color: "gray", optionIds: settings.options?.flatMap((one: Json, i: number) => (one.group === group ? [options[i].id] : [])) ?? [] }));
    if (type === "status" && !options) made.options = [];
    if (type === "number") made.number_format = settings.format;
    if (type === "formula") made.formula2 = { code: [[settings.expression]], result_type: { type: "number" } };
    if (type === "relation") Object.assign(made, { collection_id: settings.data_source_id, version: "v2", ...(settings.dual_property ? { property: randomUUID().slice(0, 4) } : {}) });
    return made;
  };
  const setProperties = (of: string, given: Json): string | undefined => {
    const { schema } = source(of);
    for (const [name, one] of Object.entries((given ?? {}) as Json) as Array<[string, Json]>) {
      const found = byName(of, name);
      if (one === null) {
        if (!found) return `${name} is not a property that exists.`;
        delete schema[found[0]];
        continue;
      }
      if (!found && !Object.keys(one).some((key) => !["name", "description", "type"].includes(key))) return `${name} is not a valid property schema`;
      if (one.unique_id) source(of).prefix = one.unique_id.prefix;
      if (one.relation && !source(one.relation.data_source_id)) return `Could not find data source ${one.relation.data_source_id}`;
      if (one.rollup) {
        const over = byName(of, one.rollup.relation_property_name);
        const target = over && byName(over[1].collection_id, one.rollup.rollup_property_name);
        if (!over || !target) return `Relation property "${one.rollup.relation_property_name}" not found`;
        schema[`p${randomUUID().slice(0, 4)}`] = { name, type: "rollup", aggregation: one.rollup.function, relation_property: over[0], target_property: target[0] };
        continue;
      }
      const key = found?.[0] ?? (one.title ? "title" : `p${randomUUID().slice(0, 4)}`);
      schema[key] = propertyOf(name, one, schema[key]);
      if (one.relation?.dual_property && !found) schema[schema[key].property] = { name: one.relation.dual_property.synced_property_name ?? "Related", type: "relation", collection_id: of, version: "v2", property: key };
    }
    return undefined;
  };
  const sourceBody = (of: string): Json => ({ object: "data_source", id: of, title: pieces(words(source(of).name)), parent: { type: "database_id", database_id: source(of).parent_id }, properties: Object.fromEntries(Object.entries(source(of).schema as Json).map(([key, one]: [string, Json]) => { const type = REST[one.type] ?? one.type; return [one.name, { id: encodeURIComponent(key), name: one.name, type, [type]: type === "unique_id" ? { prefix: source(of).prefix ?? null } : one.options ? { options: one.options.map((entry: Json) => ({ id: entry.id, name: entry.value, color: entry.color })) } : {} }]; })) });
  const sourcesOf = (one: string): string[] => { const format = at("block", one).format; return (format.collection_pointers ?? [format.collection_pointer]).map((entry: Json) => entry.id); };
  const databaseBody = (one: string): Json => ({ object: "database", id: one, title: pieces(words(source(sourcesOf(one)[0] as string).name)), data_sources: sourcesOf(one).map((of) => ({ id: of, name: words(source(of).name) })) });
  const look = (block: Json, collection: Json, given: Json): void => {
    if (given.title) collection.name = [[text(given.title)]];
    if (given.description) collection.description = text(given.description) ? [[text(given.description)]] : undefined;
    if (given.icon !== undefined) collection.icon = given.icon === null ? null : (given.icon.emoji ?? given.icon.external?.url ?? `/icons/${given.icon.icon.name}_${given.icon.icon.color}.svg`);
    if (given.cover) collection.cover = given.cover.external.url;
    if (!block) return;
    if (given.is_inline !== undefined) block.type = given.is_inline ? "collection_view" : "collection_view_page";
    if (given.is_locked !== undefined) block.format.block_locked = given.is_locked;
    if (given.parent) Object.assign(block, given.parent.page_id ? { parent_id: given.parent.page_id, parent_table: "block" } : { parent_id: SPACE, parent_table: "space" });
  };
  const newDatabase = (name: string, parent: string, properties: Json): string | { error: string } => {
    const one = randomUUID();
    const of = randomUUID();
    const first = randomUUID();
    database(one, of, name, [first], {});
    Object.assign(at("block", one), { type: "collection_view_page", parent_id: parent, parent_table: parent === SPACE ? "space" : "block" });
    view(first, one, of, "Default view", "table");
    const error = setProperties(of, properties);
    return error ? { error } : one;
  };
  fake.handle("rest-database-create", ({ body }) => {
    const { parent, title, initial_data_source: first, database_type: type, ...more } = body as Json;
    const bad = Object.values((first?.properties ?? {}) as Json).flatMap((one: Json) => (one.select ?? one.multi_select)?.options ?? []).find((one: Json) => one.name.includes(","));
    if (bad) return refuse("Invalid option names, commas not allowed.");
    sent.push({ of: "database", body });
    const made = newDatabase(text(title), parent.page_id ?? SPACE, first?.properties ?? { Task: { title: {} }, Status: { status: { options: [{ name: "Not started", group: "To-do" }] } } });
    if (typeof made !== "string") return refuse(made.error);
    look(at("block", made), source(sourcesOf(made)[0] as string), more);
    if (type) source(sourcesOf(made)[0] as string).format.app_config_uri = `notion://${type}_collection`;
    return { body: databaseBody(made), unchecked: true };
  });
  fake.handle("rest-database-update", ({ path, body }) => {
    const one = path.split("/")[3] as string;
    const block = at("block", one);
    if (!block) return refuse("Could not find database", 404);
    if ((body as Json).cover && block.type === "collection_view" && !(body as Json).is_inline === undefined) return refuse("Cover images are not supported for inline databases.");
    sent.push({ of: "database-change", body });
    look(block, source(sourcesOf(one)[0] as string), body as Json);
    return { body: databaseBody(one), unchecked: true };
  });
  const setSources = (one: string, ids: string[]): void => {
    const { format } = at("block", one);
    format.collection_pointers = ids.map((of) => ({ id: of, table: "collection", spaceId: SPACE }));
    format.collection_pointer = format.collection_pointers[0];
  };
  fake.handle("rest-source-create", ({ body }) => {
    const { parent, properties, title, icon } = body as Json;
    const of = randomUUID();
    put("collection", { id: of, name: [[text(title)]], parent_id: parent.database_id, parent_table: "block", schema: {}, format: {} });
    look(undefined, source(of), { icon });
    const error = setProperties(of, properties);
    if (error) return refuse(error);
    setSources(parent.database_id, [...sourcesOf(parent.database_id), of]);
    sent.push({ of: "source", body });
    return { body: sourceBody(of), unchecked: true };
  });
  fake.handle("rest-source-update", ({ path, body }) => {
    const of = path.split("/")[3] as string;
    if (!source(of)) return refuse("Could not find data source", 404);
    const { properties, parent, in_trash: gone, ...more } = body as Json;
    const error = setProperties(of, properties);
    if (error) return refuse(error);
    sent.push({ of: "source-change", body });
    look(undefined, source(of), more);
    if (gone !== undefined) source(of).alive = !gone;
    if (parent) {
      const old = source(of).parent_id;
      setSources(old, sourcesOf(old).filter((one) => one !== of));
      setSources(parent.database_id, [...sourcesOf(parent.database_id), of]);
      source(of).parent_id = parent.database_id;
    }
    return { body: sourceBody(of), unchecked: true };
  });
  fake.handle("rest-source-now", ({ path }) => ({ body: sourceBody(path.split("/")[3] as string), unchecked: true }));

  // ---- the MCP server ----
  const args = (body: unknown): Json => (body as Json).params.arguments;
  const answer = (said: Json): Json => ({ body: { result: { content: [{ type: "text", text: JSON.stringify(said) }], structuredContent: said }, jsonrpc: "2.0", id: 1 }, unchecked: true });
  const wrong = (message: string): Json => ({ body: { result: { content: [{ type: "text", text: JSON.stringify({ name: "APIResponseError", code: "validation_error", status: 400, body: JSON.stringify({ message, code: "validation_error" }) }) }], isError: true }, jsonrpc: "2.0", id: 1 }, unchecked: true });
  fake.handle("mcp-users", () => answer({ results: [{ id: ADA, name: "Ada", email: "ada@example.com", type: "person" }, { id: ME, name: "Reader", email: "reader@example.com", type: "person" }], has_more: false }));
  fake.handle("mcp-create-rows", ({ body }) => {
    const { parent, pages } = args(body);
    const of = parent.data_source_id;
    const made: Array<{ values: Json; one: Json }> = [];
    for (const [i, one] of pages.entries()) {
      const values: Json = {};
      for (const [name, value] of Object.entries(one.properties as Json) as Array<[string, Json]>) {
        const date = /^date:(.+):(start|end|is_datetime)$/.exec(name);
        const [key, property] = byName(of, date?.[1] ?? name) ?? [];
        if (!key || !property) return wrong(`pages[${i}]: Property "${name}" not found`);
        if (date) values[key] = { start: null, end: null, ...values[key], ...(date[2] === "is_datetime" ? {} : { [date[2] as string]: value }) };
        else if (property.type === "email" && !/@/.test(value)) return wrong(`pages[${i}]: ${name} is no email`);
        else if (["title", "text"].includes(property.type)) values[key] = pieces(String(value).replace(/\\(.)/g, "$1"));
        else if (["select", "status"].includes(property.type)) values[key] = value && { name: value };
        else if (["multi_select"].includes(property.type)) values[key] = value.map((entry: string) => ({ name: entry }));
        else if (["person", "relation"].includes(property.type)) values[key] = value.map((entry: string) => ({ id: entry }));
        else values[key] = property.type === "checkbox" ? value === "__YES__" : value;
      }
      made.push({ values, one });
    }
    sent.push({ of: "rows", body: args(body) });
    const added = made.map(({ values, one }) => {
      const fresh = row(randomUUID(), of, values, one.as_template ? { template: true } : {});
      if (one.content) fresh.markdown = one.content;
      if (one.as_template) (source(of).template_pages ??= []).push(fresh.id);
      return fresh;
    });
    return answer({ pages: added.map((one) => ({ id: one.id, url: `https://app.notion.com/p/${bare(one.id)}`, properties: {} })) });
  });
  fake.handle("mcp-create-database", ({ body }) => {
    const { title, parent, schema } = args(body);
    const types: Json = { TITLE: { title: {} }, RICH_TEXT: { rich_text: {} }, NUMBER: { number: { format: "number" } } };
    const made = newDatabase(title, parent?.page_id ?? SPACE, Object.fromEntries([...schema.matchAll(/"([^"]+)"\s+([A-Z_]+)/g)].map((one: Json) => [one[1], types[one[2]]])));
    if (typeof made !== "string") return wrong(made.error);
    sent.push({ of: "database", body: args(body) });
    return answer({ result: `Created database: <database url="https://app.notion.com/p/${bare(made)}">\n<data-source url="collection://${sourcesOf(made)[0]}">` });
  });
  fake.handle("mcp-update-source", ({ body }) => {
    const { data_source_id: of, statements, page_layout: layout } = args(body);
    sent.push({ of: "source-change", body: args(body) });
    for (const one of (statements ?? "").split(";")) {
      const add = /ADD COLUMN "([^"]+)" (\w+)/.exec(one);
      const drop = /DROP COLUMN "([^"]+)"/.exec(one);
      if (add) setProperties(of, { [add[1] as string]: { [String(add[2]).toLowerCase()]: {} } });
      if (drop && setProperties(of, { [drop[1] as string]: null })) return wrong(`Column "${drop[1]}" not found`);
    }
    if (layout) {
      const made = randomUUID();
      const modules = (list: Json[] = []): Json[] => list.map((one) => ({ type: one.type === "title" ? "titleWithIcon" : one.type, ...(one.pinnedProperties ? { propertyIds: one.pinnedProperties.map((name: string) => byName(of, name)?.[0]) } : {}) }));
      put("layout", { id: made, modules: { page_layout_schema: modules(layout.main), ...(layout.sidebar ? { page_info_layout_schema: modules(layout.sidebar) } : {}) } });
      source(of).format.layout_pointer = { id: made, table: "layout", spaceId: SPACE };
    }
    return answer({ result: "Updated data source" });
  });
  fake.handle("mcp-delete-databases", ({ body }) => {
    for (const one of args(body).database_ids) at("block", one).alive = false;
    return answer({ results: args(body).database_ids.map((one: string) => ({ id: one, url: "", title: "" })) });
  });
  fake.handle("mcp-db-duplicate", ({ body }) => {
    const old = at("block", args(body).page_id);
    const made = newDatabase(`${words(source(old.collection_id).name)} (1)`, old.parent_id, {}) as string;
    source(sourcesOf(made)[0] as string).schema = structuredClone(source(old.collection_id).schema);
    return answer({ page_id: made, page_url: `https://app.notion.com/p/${bare(made)}` });
  });
  fake.handle("mcp-query", ({ body }) => {
    sent.push({ of: "sql", body: args(body).data });
    return answer({ results: [{ Name: "Dig", n: 1 }], has_more: false });
  });

  // ---- templates, automations, forms ----
  fake.handle("rest-templates", ({ path }) => {
    const of = path.split("/")[3] as string;
    return { body: { templates: (source(of).template_pages ?? []).map((one: string) => ({ id: one, name: text(rows.find((entry) => entry.id === one)?.values.title), is_default: false })), has_more: false, next_cursor: null }, unchecked: true };
  });
  fake.handle("template-repeat", ({ body }) => {
    const { action, recurrence, templatePageId, automationId } = body as Json;
    const made = automationId ?? randomUUID();
    if (action === "delete") {
      delete records.automation?.[made];
      delete records.template?.[templatePageId];
    } else {
      put("automation", { id: made, status: "active", trigger: { type: "recurrence", recurrence }, action_ids: [] });
      (records.template ??= {})[templatePageId] = { automation_id: made };
    }
    sent.push({ of: "repeat", body });
    return { body: { automationId: made }, unchecked: true };
  });
  const setActions = (one: string, given: Json[]): void => void (at("automation", one).action_ids = given.map((action) => put("automation_action", { id: action.actionId ?? randomUUID(), type: action.type, config: action.config }).id));
  fake.handle("automation-create", ({ body }) => {
    const { collectionId, name, status, trigger, actions } = body as Json;
    if (actions.some((one: Json) => !one.sourceActionId)) return { status: 400, body: { errorId: "x", name: "ValidationError", message: "Invalid input." }, unchecked: true };
    const made = put("automation", { id: randomUUID(), properties: { name }, status, trigger, action_ids: [] });
    setActions(made.id, actions);
    (source(collectionId).format.automation_ids ??= []).push(made.id);
    return { body: { automationId: made.id, actionIds: made.action_ids }, unchecked: true };
  });
  fake.handle("automation-save", ({ body }) => {
    const { automationId, name, status, trigger, actions } = body as Json;
    Object.assign(at("automation", automationId), { properties: { name }, status, trigger });
    setActions(automationId, actions);
    return { body: {}, unchecked: true };
  });
  fake.handle("automation-enable", ({ body }) => {
    const { automationId, enabled } = body as Json;
    return { body: { status: (at("automation", automationId).status = enabled ? "active" : "disabled") }, unchecked: true };
  });
  fake.handle("automation-delete", ({ body }) => {
    delete records.automation?.[(body as Json).automationId];
    return { body: {}, unchecked: true };
  });
  fake.handle("automation-button", ({ body }) => {
    const { collectionId, propertyId } = body as Json;
    const made = put("automation", { id: randomUUID(), status: "active", trigger: { type: "button" }, action_ids: [] });
    source(collectionId).schema[propertyId].automation_id = made.id;
    return { body: { automationId: made.id }, unchecked: true };
  });
  fake.handle("automation-action-add", ({ body }) => {
    const { action, automationId } = body as Json;
    const made = put("automation_action", { id: randomUUID(), ...action });
    at("automation", automationId).action_ids.push(made.id);
    return { body: { actionId: made.id }, unchecked: true };
  });
  fake.handle("automation-action-delete", ({ body }) => {
    for (const one of Object.values(records.automation as Json) as Json[]) one.action_ids = one.action_ids.filter((entry: string) => entry !== (body as Json).actionId);
    return { body: {}, unchecked: true };
  });
  fake.handle("form-data", ({ body }) => {
    const { formId } = body as Json;
    const of = at("form", formId)?.source ?? TASKS_SOURCE;
    const layout = randomUUID();
    const asked = ["title", "stat"].map((propertyId) => ({ id: randomUUID(), alive: true, config: { name: [["Question"]], propertyId, shouldSyncQuestionNameToPropertyName: propertyId === "title" } }));
    const wrap = (all: Json[]): Json => Object.fromEntries(all.map((one: Json) => [one.id, { spaceId: SPACE, value: { value: one, role: "reader" } }]));
    return { body: { collectionSchema: source(of).schema, collectionId: of, layoutId: layout, recordMap: { __version__: 3, layout: wrap([{ id: layout, modules: { form_layout_schema: asked.map((one) => ({ type: "formQuestion", formQuestionId: one.id })) } }]), form_question: wrap([...asked].reverse()) } }, unchecked: true };
  });
  fake.handle("form-submit", ({ body }) => {
    sent.push({ of: "form", body });
    const { formId, blockProperties } = body as Json;
    return { body: { submissionBlockId: row(randomUUID(), at("form", formId).source, { title: pieces(words(blockProperties.title)) }).id }, unchecked: true };
  });

  // ---- views ----
  const nameIn = (of: string, key: string): string => source(of).schema[key]?.name ?? key;
  /** A view as the MCP server prints it, with names of properties. */
  const printed = (one: Json): string => {
    const of = one.format.collection_pointer.id;
    const condition = (filter: Json): Json => {
      if (filter.and || filter.or) return { type: "group", operator: filter.and ? "and" : "or", filters: (filter.and ?? filter.or).map(condition) };
      const [type, how] = Object.entries(filter).find(([key]) => key !== "property") as [string, Json];
      const [operator, value] = Object.entries(how)[0] as [string, Json];
      return { type: "property", property: nameIn(of, filter.property), propertyType: type, operator: `${type === "number" ? "number" : type}_${operator === "equals" ? "is" : operator}`, value: { type: "exact", value } };
    };
    const { filter, sorts, quick_filters: quick, dsl = "" } = one.saved;
    const group = /(?:^|; )GROUP BY "([^"]+)"/.exec(dsl)?.[1];
    const shows = /SHOW ([^;]+)/.exec(dsl)?.[1]?.split(", ").map((name) => JSON.parse(name));
    const icon = /ICON "([^"]+)"/.exec(dsl)?.[1];
    const chart = /CHART (\w+)/.exec(dsl)?.[1];
    const said = { name: one.name, type: one.type, dataSourceUrl: `collection://${of}`, ...(filter ? { advancedFilter: filter.and || filter.or ? condition(filter) : { type: "group", operator: "and", filters: [condition(filter)] } } : {}), ...(sorts?.length ? { sorts: sorts.map((entry: Json) => ({ property: nameIn(of, entry.property), direction: entry.direction })) } : {}), ...(quick ? { simpleFilters: Object.entries(quick).map(([property, how]) => ({ id: "q", filter: Object.keys(how as Json).length ? condition({ property, ...(how as Json) }) : { property: nameIn(of, property), operator: "enum_is", value: { type: "exact" } } })) } : {}), ...(group ? { groupBy: { property: group, propertyType: "status", groupBy: "option" } } : {}), ...(shows ? { displayProperties: shows } : {}), ...(icon ? { icon } : {}), ...(chart ? { chartConfig: { type: chart, dataConfig: {} } } : {}) };
    return `<view url="view://${one.id}">\n${JSON.stringify(said)}\n</view>`;
  };
  fake.handle("mcp-fetch", ({ body }) => {
    const wanted: string = args(body).id;
    const viewId = /^view:\/\/(.+)$/.exec(wanted)?.[1];
    if (viewId) return at("collection_view", viewId) ? answer({ title: "", text: printed(at("collection_view", viewId)) }) : wrong("Could not find view");
    const block = at("block", wanted);
    return block ? answer({ title: "", text: `<database>\n<views>\n${block.view_ids.map((one: string) => printed(at("collection_view", one))).join("\n")}\n</views>\n</database>` }) : undefined;
  });
  const restView = (one: Json): Json => ({ object: "view", id: one.id, name: one.name, type: one.type === "form_editor" ? "form" : one.type, data_source_id: one.format.collection_pointer.id, parent: { type: "database_id", database_id: one.parent_id }, filter: one.saved.filter, sorts: one.saved.sorts, quick_filters: one.saved.quick_filters, configuration: one.saved.configuration });
  const viewOf = (path: string): Json => at("collection_view", path.split("/")[3] as string);
  fake.handle("rest-view", ({ path }) => (viewOf(path) ? { body: restView(viewOf(path)), unchecked: true } : refuse("Could not find view", 404)));
  const addView = (database_: string, of: string, name: string, type: string, saved: Json): Json => {
    const made = view(randomUUID(), database_, of, name, type === "form" ? "form_editor" : type, saved);
    at("block", database_).view_ids.push(made.id);
    if (type === "form") {
      const form = put("form", { id: randomUUID(), source: of });
      Object.assign(made.format, { form_block_pointer: { id: form.id, table: "block", spaceId: SPACE }, form_config: {} });
    }
    return made;
  };
  fake.handle("mcp-create-view", ({ body }) => {
    const { database_id: into, parent_page_id: page_, dashboard_view_id: dashboard, data_source_id: of, name, type, configure = "" } = args(body);
    sent.push({ of: "view", body: args(body) });
    if (type === "board" && !/GROUP BY/.test(configure)) return wrong("Board views require GROUP BY");
    let made: Json;
    if (into) made = addView(into, of, name, type, { dsl: configure });
    else made = view(randomUUID(), page_ ?? dashboard, of, name, type, { dsl: configure });
    return answer({ result: type === "form" ? `Created view "${name}" (form)` : `Created view "${name}" (${type}) \u2014 view://${made.id}\n\n${printed(made)}` });
  });
  const world: Notion = { records, rows, sent, restView, addView, printed, named: (table, name) => (Object.values(records[table] as Json).find((one: Json) => (Array.isArray(one.name) ? words(one.name) : (one.properties?.name ?? one.name)) === name) as Json)?.id, value: (one, property) => { const found = rows.find((entry) => entry.id.replace(/-/g, "") === one.replace(/-/g, "")) as Row; return found.values[byName(found.source, property)?.[0] as string]; } };
  return world;
}
