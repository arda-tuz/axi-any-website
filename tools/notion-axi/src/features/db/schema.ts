import { usage, type Dict } from "axi-site-kit";
import { restOption } from "./options.ts";
import { locate, property, same, type Source } from "./place.ts";

/** `Status:status(To-do: Open; Complete: Done=green)`: a property in one short text, and what the official API wants for it. */
export const PROPERTY_HELP = [
  "A property is <name>:<type>, with what belongs to it in brackets: title, text, number(euro), select(High=red, Low), multi_select(a, b), status(Open, Doing, Done) or status(To-do: Open; In progress: Doing; Complete: Done), date, people, files, checkbox, url, email, phone, place, button, created_time, created_by, last_edited_time, last_edited_by",
  "relation(<database>), relation(<database>, two-way) or relation(<database>, two-way <name there>); `self` is the database itself. rollup(<relation>, <property there>, <function>): show_original, count, sum, average, min, max, percent_checked ... formula(<expression>). unique_id(<PREFIX>)",
  "Colors: default, gray, brown, orange, yellow, green, blue, purple, pink, red",
];

const ALIAS: Record<string, string> = { text: "rich_text", string: "rich_text", person: "people", user: "people", users: "people", file: "files", phone: "phone_number", tags: "multi_select", tag: "multi_select", multi: "multi_select", bool: "checkbox", boolean: "checkbox", check: "checkbox", id: "unique_id", uniqueid: "unique_id", auto_increment_id: "unique_id", link: "url", mail: "email", created: "created_time", edited: "last_edited_time", updated: "last_edited_time", location: "place", datetime: "date" };
const TYPES = new Set(["title", "rich_text", "number", "select", "multi_select", "status", "date", "people", "files", "checkbox", "url", "email", "phone_number", "formula", "relation", "rollup", "created_time", "created_by", "last_edited_time", "last_edited_by", "unique_id", "place", "button"]);

/** Split at this mark, but not inside brackets or quotes. */
export function splitOutside(text: string, marks: string): string[] {
  const out: string[] = [];
  let depth = 0;
  let quote = "";
  let part = "";
  for (const char of text) {
    if (quote) {
      if (char === quote) quote = "";
    } else if (char === '"') quote = char;
    else if (char === "(") depth++;
    else if (char === ")") depth--;
    if (!quote && depth === 0 && marks.includes(char)) {
      out.push(part.trim());
      part = "";
    } else part += char;
  }
  return [...out, part.trim()].filter(Boolean);
}

export interface Wanted {
  name: string;
  type: string;
  inner: string;
}
export function wanted(text: string): Wanted {
  const found = /^([\s\S]*?):\s*([a-z][a-z_ -]*?)\s*(?:\(([\s\S]*)\))?$/i.exec(text.trim());
  const type = found ? (found[2] as string).toLowerCase().replace(/[ -]/g, "_") : "";
  const known = ALIAS[type] ?? type;
  if (!found?.[1]?.trim() || !TYPES.has(known)) return usage(found ? `'${found[2]}' is no type of a property` : `'${text}' is not <name>:<type>`, PROPERTY_HELP);
  return { name: found[1].trim().replace(/^"(.*)"$/s, "$1"), type: known, inner: (found[3] ?? "").trim() };
}

/** The setting of one property. `self` is the data source it goes into, absent while that does not exist yet. */
export async function config(one: Wanted, self?: Source): Promise<Dict> {
  const { type, inner } = one;
  switch (type) {
    case "number":
      return { number: { format: inner || "number" } };
    case "select":
    case "multi_select":
      return { [type]: { options: splitOutside(inner, ",").map(restOption) } };
    case "status": {
      if (!inner) return { status: {} };
      const groups = splitOutside(inner, ";");
      const named = groups.map((group) => /^(to-?do|in progress|complete)\s*:\s*(.*)$/is.exec(group));
      if (named.every(Boolean)) return { status: { options: named.flatMap((group) => splitOutside((group as RegExpExecArray)[2] as string, ",").map((option) => ({ ...restOption(option), group: groupName((group as RegExpExecArray)[1] as string) }))) } };
      const options = splitOutside(inner, ",").map(restOption);
      // Without groups the first is where things begin, the last is where they end.
      return { status: { options: options.map((option, i) => ({ ...option, group: i === 0 ? "To-do" : i === options.length - 1 ? "Complete" : "In progress" })) } };
    }
    case "formula":
      return { formula: { expression: inner || usage(`'${one.name}' needs its formula: ${one.name}:formula(prop("Price") * 2)`) } };
    case "unique_id":
      return { unique_id: inner ? { prefix: inner } : {} };
    case "relation": {
      const [to = "", ...rest] = splitOutside(inner, ",");
      if (!to) usage(`'${one.name}' needs the database it points to: ${one.name}:relation(<database>)`, PROPERTY_HELP.slice(1, 2));
      const id = /^(self|itself|this)$/i.test(to) ? (self?.id ?? "") : (await locate(to.replace(/^"(.*)"$/s, "$1"))).source.id;
      const two = /^two-?way\s*(.*)$/is.exec(rest.join(",").trim());
      return { relation: { data_source_id: id, ...(two ? { dual_property: two[1] ? { synced_property_name: two[1].trim() } : {} } : { single_property: {} }) } };
    }
    case "rollup": {
      const [over = "", of = "", how = "show_original"] = splitOutside(inner, ",");
      if (!over || !of) usage(`'${one.name}' needs a relation and a property there: ${one.name}:rollup(<relation>, <property>, sum)`, PROPERTY_HELP.slice(1, 2));
      return { rollup: { relation_property_name: self?.properties.some((entry) => same(entry.name) === same(over)) ? property(self, over).name : over, rollup_property_name: of, function: how.toLowerCase().replace(/[ -]/g, "_") } };
    }
    default:
      return { [type]: {} };
  }
}
export const groupName = (text: string): string => (/^to/i.test(text) ? "To-do" : /^in/i.test(text) ? "In progress" : "Complete");

/** A rollup can only be made once its relation is there, and a relation to itself only once the data source is. */
export const later = (one: Wanted): boolean => one.type === "rollup" || (one.type === "relation" && /^(self|itself|this)\b/i.test(one.inner));
export const shown = (one: Wanted): string => `${one.name} (${one.type}${one.inner ? `: ${one.inner}` : ""})`;
