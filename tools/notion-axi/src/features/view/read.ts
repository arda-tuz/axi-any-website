import { dict, dicts, fail, list, str, usage, type Dict } from "axi-site-kit";
import { link, parseRef, short } from "../../ids.ts";
import { toolAnswer } from "../../tools.ts";
import { api } from "./api.ts";
import { BIN } from "../db/common.ts";
import { viewId } from "../db/query.ts";
import { locate, type Place } from "../db/place.ts";

export interface View {
  id: string;
  /** Everything the site says about it, with names of properties, not ids. */
  record: Dict;
}

/** The `<view url="view://...">{...}</view>` pieces in an answer of the MCP server. */
export function viewsIn(text: string): View[] {
  return [...text.matchAll(/<view url="[^"]*?([0-9a-f]{8}-?(?:[0-9a-f]{4}-?){3}[0-9a-f]{12})">\s*([\s\S]*?)\s*<\/view>/g)].map((found) => {
    try {
      return { id: short(found[1] as string), record: dict(JSON.parse(found[2] as string)) };
    } catch {
      return { id: short(found[1] as string), record: {} };
    }
  });
}

/** All views of a database, or one view: one request, with names in place of ids. */
export const readViews = async (database: string): Promise<View[]> => viewsIn(str(toolAnswer(await api.call("mcp-fetch", { body: { id: database } })).text));
export async function readView(id: string): Promise<View> {
  const [one] = viewsIn(str(toolAnswer(await api.call("mcp-fetch", { body: { id: `view://${id}` } })).text));
  return one ?? fail("NOT_FOUND", `the view ${short(id)} is gone, or this account cannot open it`);
}

/**
 * The views that words on the command line name: ids and links stand for themselves; else the first word is the database and the rest are
 * names of its views. A database with one view needs no name.
 */
export async function namedViews(words: string[]): Promise<{ at: Place; ids: string[] }> {
  const [first = "", ...rest] = words;
  const at = await locate(first);
  if (at.view) return { at, ids: [at.view, ...rest.map((one) => parseRef(one)?.view ?? parseRef(one)?.id ?? usage(`'${one}' is no id or link of a view`, ["Name the views of one database like this: <database> <view> <view>"]))] };
  if (rest.length) return { at, ids: await Promise.all(rest.map((one) => viewId(at, one))) };
  const ids = list(at.block.view_ids).map(String);
  if (ids.length === 1) return { at, ids };
  const views = await readViews(at.database);
  return usage(`'${at.title}' has ${ids.length} views: say which one`, views.map((one) => `${one.id}  ${str(one.record.name)} (${inWords(one).type})`));
}

export const viewAddress = (at: Place, id: string): string => `${link(at.database)}?v=${short(id)}`;

// ---- a view in words ----

const WORDS: Array<[RegExp, string]> = [
  [/^(checkbox|enum|status|string|number|person|relation|date|multi_select)_is$/, "="],
  [/_is_not$/, "!="],
  [/^enum_contains$|_contains$/, "~"],
  [/_does_not_contain$/, "!~"],
  [/_starts_with$/, "starts"],
  [/_ends_with$/, "ends"],
  [/_equals$/, "="],
  [/_does_not_equal$/, "!="],
  [/_greater_than$/, ">"],
  [/_less_than$/, "<"],
  [/_greater_than_or_equal_to$/, ">="],
  [/_less_than_or_equal_to$/, "<="],
  [/_is_after$/, ">"],
  [/_is_before$/, "<"],
  [/_is_on_or_after$/, ">="],
  [/_is_on_or_before$/, "<="],
  [/_is_within$/, "="],
  [/^is_empty$/, "empty"],
  [/^is_not_empty$/, "not empty"],
];
const valueText = (value: unknown): string => {
  if (Array.isArray(value)) return value.map(valueText).join(", ");
  if (typeof value === "boolean") return value ? "yes" : "no";
  if (typeof value !== "object" || value === null) return String(value ?? "");
  const one = value as Dict;
  const inner = one.value ?? one.start_date ?? one.id ?? one.url;
  if (inner !== undefined) return valueText(inner);
  if (Object.keys(one).length === 1 && one.type === "exact") return "";
  // A range the page counts from today has its parts beside each other.
  return Object.entries(one).filter(([key]) => key !== "type").map(([, part]) => valueText(part)).join(" ") || str(one.type);
};
const quoted = (text: string): string => (/\s(and|or)\s|[(),"]/i.test(text) ? JSON.stringify(text) : text);

/** The filter of a view in the words `--where` takes. */
export function filterText(filter: Dict, inside = false): string {
  if (Array.isArray(filter.filters)) {
    const parts = dicts(filter.filters).map((one) => filterText(one, true)).filter(Boolean);
    const text = parts.join(` ${str(filter.operator, "and")} `);
    return inside && parts.length > 1 ? `(${text})` : text;
  }
  // A filter on its own: `{property, filter}`, or both in one object.
  const one = filter.filter ? { ...dict(filter.filter), property: dict(filter.filter).property ?? filter.property } : filter;
  const operator = str(one.operator);
  const word = WORDS.find(([pattern]) => pattern.test(operator))?.[1] ?? operator.replace(/_/g, " ");
  const value = /empty$/.test(word) ? "" : quoted(valueText(one.value));
  // A quick filter nobody has set yet is only the property.
  if (!value && !/empty$/.test(word)) return str(one.property);
  return [str(one.property), word, value].filter(Boolean).join(" ").trim();
}
const groupText = (group: Dict): string => [str(group.property), group.propertyType === "status" && group.groupBy === "group" ? "by group" : /^(date|created_time|last_edited_time)$/.test(str(group.propertyType)) ? `by ${str(group.groupBy, "day")}` : "", group.hideEmptyGroups === true ? "hide empty" : ""].filter(Boolean).join(", ");

const KNOWN = new Set(["advancedFilter", "simpleFilters", "sorts", "groupBy", "subGroupBy", "displayProperties", "dataSourceUrl", "icon", "name", "type", "fullWidthProperties"]);

export interface Shown {
  name: string;
  type: string;
  icon: string;
  filter: string;
  quick_filters: string;
  sort: string;
  group: string;
  shows: string[];
  settings: Dict;
  source: string;
}
export function inWords({ record }: View): Shown {
  const filters = [record.advancedFilter, record.filter].filter(Boolean).map((one) => filterText(dict(one))).filter(Boolean);
  return {
    name: str(record.name),
    type: str(record.type).replace("form_editor", "form"),
    icon: str(record.icon).replace(/^\/?icons\/(.+?)(\.svg)?$/, "$1"),
    filter: filters.join(" and "),
    quick_filters: dicts(record.simpleFilters).map((one) => filterText(one)).join("; "),
    sort: dicts(record.sorts).map((one) => `${str(one.property)}${one.direction === "descending" ? " desc" : ""}`).join(", "),
    group: [groupText(dict(record.groupBy)), ...(record.subGroupBy ? [`then ${groupText(dict(record.subGroupBy))}`] : [])].filter(Boolean).join("; "),
    shows: list(record.displayProperties).map(String),
    settings: Object.fromEntries(Object.entries(record).filter(([key, value]) => !KNOWN.has(key) && value !== null && !(Array.isArray(value) && !value.length))),
    source: parseRef(str(record.dataSourceUrl).replace("collection://", ""))?.id ?? "",
  };
}
/** `column, sum of Hours, by Status, stacked by Priority` for what the site keeps in four levels. */
function chartText(chart: Dict): string {
  const data = dict(chart.dataConfig);
  const adds = dict(data.aggregationConfig);
  const total = dict(Object.keys(dict(adds.aggregation)).length ? adds.aggregation : data.aggregation);
  const by = groupText(dict(data.groupBy));
  const stack = groupText(dict(dict(adds.stackOptions).groupBy));
  return [str(chart.type), total.aggregator ? `${str(total.aggregator).replace(/_/g, " ")}${total.property ? ` of ${str(total.property)}` : ""}` : "", by && `by ${by}`, stack && `stacked by ${stack}`].filter(Boolean).join(", ");
}
const settingText = (key: string, value: unknown): string => {
  if (key === "chartConfig") return `chart: ${chartText(dict(value))}`;
  if (key === "rows") return `widgets: ${dicts(value).flatMap((row) => dicts(row.widgets)).map((one) => `${str(dict(one.view).name)} (${str(dict(one.view).type)}) ${short(parseRef(str(one.viewUrl).replace("view://", ""))?.id ?? "")}`.trim()).join(", ") || "none"}`;
  if (key === "cover") return `cover=${str(dict(value).fileProperty, str(dict(value).type))}`;
  if (key === "columnWidths") return `widths: ${Object.entries(dict(value)).map(([name, width]) => `${name}=${str(width)}`).join(", ")}`;
  // The site counts the frozen columns from 0.
  if (key === "frozenColumnIndex") return `frozen columns=${Number(value) + 1}`;
  return `${key}=${typeof value === "object" ? JSON.stringify(value) : String(value)}`;
};
export const settingsText = (settings: Dict): string => Object.entries(settings).map(([key, value]) => settingText(key, value)).join("; ");
export { BIN };
