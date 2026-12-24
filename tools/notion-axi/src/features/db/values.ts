import { at, dict, dicts, list, mapLimit, str, usage, type Dict } from "axi-site-kit";
import { parseRef, short } from "../../ids.ts";
import { propertyTexts, propertyValue, valueText } from "../../props.ts";
import { readRecords, titleOf } from "../../records.ts";
import { unescaped } from "../../escapes.ts";
import { relatedRows } from "./filter.ts";
import { property, same, type Property, type Source } from "./place.ts";

/** `--set "Name=value"`: the values of a row, and the row back as text. */

export interface Assignment {
  property: Property;
  /** `=` puts the value in place of the old one, `+=` adds to a list, `-=` takes out of it. */
  how: "=" | "+=" | "-=";
  text: string;
}

const LISTS = new Set(["multi_select", "people", "relation", "files"]);

export function assignments(given: string[], source: Source): Assignment[] {
  return given.map((item) => {
    // A name may hold `=` itself: the longest one that fits wins.
    const names = source.properties.map((one) => one.name).filter((name) => same(item).startsWith(same(name)) && /^\s*[+-]?=/.test(item.slice(name.length)));
    const name = names.sort((a, b) => b.length - a.length)[0];
    const found = /^\s*([+-]?=)([\s\S]*)$/.exec(name === undefined ? "" : item.slice(name.length)) ?? /^[^=]*?([+-]?=)([\s\S]*)$/.exec(item);
    if (!found) return usage(`'${item}' is not <property>=<value>`, ["Such as --set \"Status=Done\"; `+=` and `-=` add to and take from a list of options, people or related rows"]);
    const one = property(source, name ?? item.slice(0, item.length - (found[1] as string).length - (found[2] as string).length));
    const how = found[1] as Assignment["how"];
    if (how !== "=" && !LISTS.has(one.type)) usage(`'${one.name}' is a ${one.type}: only lists take ${how}`, ["Lists are multi_select, people, relation and files"]);
    return { property: one, how, text: unescaped((found[2] as string).trim(), true) };
  });
}

/** Like `propertyValue`, for the types only a database row has, and with options and related rows by their names. */
async function valueOf(one: Property, text: string, related: Map<string, string>): Promise<Dict> {
  const known = (name: string): string => one.options?.find((option) => option.name === name)?.name ?? one.options?.find((option) => same(option.name) === same(name))?.name ?? name;
  switch (one.type) {
    case "select":
    case "status":
      if (one.type === "status" && text && !one.options?.some((option) => option.name === known(text))) return usage(`'${one.name}' has no option '${text}'`, [`Its options are: ${one.options?.map((option) => option.name).join(", ")}`]);
      return propertyValue(one.name, one.type, known(text));
    case "multi_select":
      return { multi_select: splitList(text).map((name) => ({ name: known(name) })) };
    case "relation":
      return { relation: titlesIn(text).map((title) => ({ id: related.get(title) as string })) };
    case "place": {
      if (text === "") return { place: null };
      const found = /^(.*?)\s*[@(]\s*(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)\s*\)?$/.exec(text);
      return found ? { place: { ...(found[1] ? { name: found[1] } : {}), lat: Number(found[2]), lon: Number(found[3]) } } : usage(`'${text}' is no place for '${one.name}'`, ['A place is "<name> @ <latitude>,<longitude>"']);
    }
    case "verification":
      return { verification: { state: /^(verified|yes|true)$/i.test(text) ? "verified" : "unverified" } };
    default:
      return propertyValue(one.name, one.type, text);
  }
}
const splitList = (text: string): string[] => text.split(",").map((part) => part.trim()).filter(Boolean);
/** Titles of related rows hold commas: a semicolon between them, or a comma when each part is an id or link. */
const titlesIn = (text: string): string[] => (text.includes(";") ? text.split(";").map((part) => part.trim()).filter(Boolean) : splitList(text).every((part) => parseRef(part)) ? splitList(text) : [text.trim()].filter(Boolean));

/** The properties of one row as the official API takes them. `now` gives the present values where a list is added to. */
export async function rowValues(given: Assignment[], now?: Dict): Promise<Record<string, Dict>> {
  return (await manyRowValues([given], now ? [now] : undefined))[0] as Record<string, Dict>;
}

/** The same for many rows: each related data source is asked once for all titles in them. */
export async function manyRowValues(rows: Assignment[][], now?: Dict[]): Promise<Array<Record<string, Dict>>> {
  const wanted = new Map<Property, Set<string>>();
  for (const one of rows.flat()) if (one.property.type === "relation") for (const title of titlesIn(one.text)) wanted.set(one.property, (wanted.get(one.property) ?? new Set()).add(title));
  const related = new Map(await Promise.all([...wanted].map(async ([one, titles]) => [one.name, await relatedRows(one, [...titles])] as const)));
  return mapLimit(rows, 20, async (row, i) => {
    const values: Record<string, Dict> = {};
    for (const { property: one, how, text } of row) {
      const value = await valueOf(one, text, related.get(one.name) ?? new Map());
      if (how === "=") {
        values[one.name] = value;
        continue;
      }
      const before = dicts(values[one.name]?.[one.type] ?? dict(dict(now?.[i])[one.name])[one.type]);
      const key = (entry: Dict): string => (one.type === "files" ? str(at(entry, "external.url"), str(entry.name)) : one.type === "multi_select" ? same(str(entry.name)) : str(entry.id));
      const these = dicts(value[one.type]);
      const slim = (entry: Dict): Dict => (one.type === "multi_select" ? { name: entry.name } : one.type === "files" ? entry : { id: entry.id });
      const kept = before.filter((entry) => !these.some((other) => key(other) === key(entry))).map(slim);
      values[one.name] = { [one.type]: how === "+=" ? [...before.map(slim), ...these.filter((entry) => !before.some((other) => key(other) === key(entry)))] : kept };
    }
    return values;
  });
}

/** Options a change makes on its way, because the site takes a name it does not know as a new one. */
export function newOptions(source: Source, rows: Array<Record<string, Dict>>): string[] {
  const made = new Set<string>();
  for (const row of rows)
    for (const [name, value] of Object.entries(row)) {
      const one = source.properties.find((entry) => entry.name === name);
      const names = one?.type === "select" ? [str(dict(value.select).name)] : one?.type === "multi_select" ? dicts(value.multi_select).map((entry) => str(entry.name)) : [];
      for (const option of names) if (option && !one?.options?.some((entry) => entry.name === option)) made.add(`${name}: ${option}`);
    }
  return [...made];
}

// ---- the same values for the MCP server, which takes 100 rows in one request ----

/** The MCP server reads a text as markdown; what a person typed is meant as it stands. */
const literal = (text: string): string => text.replace(/([\\*_~`[\]<>$&{}^|#])/g, "\\$1");

/** A row in the form of the MCP server, or undefined when it holds something that only the official API takes exactly. */
export function toolValues(source: Source, row: Record<string, Dict>): Dict | undefined {
  const out: Dict = {};
  for (const [name, value] of Object.entries(row)) {
    const one = source.properties.find((entry) => entry.name === name) as Property;
    const key = /^(id|url)$/i.test(name) ? `userDefined:${name}` : name;
    const held = value[one.type];
    switch (one.type) {
      case "title":
      case "rich_text":
        out[key] = literal(dicts(held).map((piece) => str(at(piece, "text.content"))).join(""));
        break;
      case "number":
      case "url":
      case "email":
      case "phone_number":
        out[key] = held;
        break;
      case "select":
      case "status":
        out[key] = held ? str(dict(held).name) : null;
        break;
      case "multi_select":
        out[key] = dicts(held).map((entry) => str(entry.name));
        break;
      case "checkbox":
        out[key] = held ? "__YES__" : "__NO__";
        break;
      case "people":
      case "relation":
        out[key] = dicts(held).map((entry) => str(entry.id));
        break;
      case "date": {
        const date = dict(held);
        // A time without a zone of its own stands with the name of one, which this form has no place for.
        if (date.time_zone) return undefined;
        out[`date:${name}:start`] = date.start ?? null;
        if (/T/.test(str(date.start))) out[`date:${name}:is_datetime`] = 1;
        if (date.end) out[`date:${name}:end`] = date.end;
        break;
      }
      default:
        return undefined;
    }
  }
  return newOptions(source, [row]).length ? undefined : out;
}

// ---- rows as text ----

/** The titles of all related rows in these cells, in one request. */
export async function relatedTitles(rows: Dict[]): Promise<Map<string, string>> {
  const ids = new Set<string>();
  const look = (value: unknown): void => {
    const one = dict(value);
    if (one.type === "relation") for (const page of dicts(one.relation)) ids.add(str(page.id));
    if (one.type === "rollup") for (const inner of list(dict(one.rollup).array)) look(inner);
  };
  for (const row of rows) for (const value of Object.values(dict(row.properties))) look(value);
  const all = [...ids];
  if (!all.length) return new Map();
  const records = await readRecords(all.map((id) => ({ table: "block", id })));
  return new Map(all.map((id, i) => [short(id), records[i] ? titleOf(records[i]) : short(id)]));
}

/** What a cell of the table says. */
export function cell(value: unknown, titles?: Map<string, string>): string {
  const text = valueText(value);
  const type = str(dict(value).type);
  if (!titles?.size || (type !== "relation" && type !== "rollup")) return text;
  // Titles may hold commas: `;` stands between them then, as `--set` takes it.
  const parts = text.split(", ").map((part) => (/^[0-9a-f]{32}$/.test(part) ? (titles.get(part) ?? part) : part));
  return parts.join(parts.some((part) => part.includes(",")) ? "; " : ", ");
}

export { propertyTexts };
