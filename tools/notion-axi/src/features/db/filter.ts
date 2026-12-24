import { dict, dicts, list, str, usage, type Dict } from "axi-site-kit";
import { parseRef } from "../../ids.ts";
import { userId } from "../../props.ts";
import { api } from "./api.ts";
import { formulaType, property, rawType, same, titleProperty, type Property, type Source } from "./place.ts";

/**
 * The small language of `--where`, read against the properties of the data source: `Status = Done and (Due < today or not Tags contains "a b")`.
 * It becomes a filter of the official API; `pageFilter` turns that into the page's own form, for counts and groups.
 */
export const WHERE_HELP = [
  "--where: <property> <operator> <value>, joined with `and`, `or`, `not`, ( ); several --where are joined with and",
  "Operators: = != > >= < <= ~ (contains) !~ `starts` `ends` `empty` `not empty` `in (a, b)` `not in (a, b)`; for dates also `before` `after` `on or before` `on or after`; a checkbox may stand alone (`Done`, `not Done`)",
  "Dates: 2026-05-01, today, tomorrow, yesterday, `3 days ago`, `in 2 weeks`; whole ranges with =: `this week`, `past month`, `next year`, `past 30 days`, `next 2 weeks`, `this month`, `this year`",
  "People: me, a name, an email or an id. Relations: a title, id or link. A status takes an option or a group. `created` and `edited` are the times of the row itself. A rollup that shows many values: `any <rollup> ~ x`, `every ...`, `none ...`",
  "Quote a value that holds ` and `, ` or ` or a bracket: Name = \"salt and pepper\"",
];

const TEXT = new Set(["title", "rich_text", "url", "email", "phone_number"]);
const NUMBER = new Set(["number", "unique_id"]);
const DATE = new Set(["date", "created_time", "last_edited_time", "last_visited_time"]);
const PERSON = new Set(["people", "created_by", "last_edited_by"]);

type Op = "=" | "!=" | ">" | ">=" | "<" | "<=" | "~" | "!~" | "starts" | "ends" | "empty" | "not empty";
const OPS: Array<[RegExp, Op]> = [
  [/^(is\s+)?not\s+empty\b/i, "not empty"],
  [/^(is\s+)?empty\b/i, "empty"],
  [/^(!=|<>|≠)/, "!="],
  [/^(>=|≥|on\s+or\s+after\b)/i, ">="],
  [/^(<=|≤|on\s+or\s+before\b)/i, "<="],
  [/^(!~|(does\s+)?not\s+contains?\b)/i, "!~"],
  [/^(~|contains\b)/i, "~"],
  [/^(>|(is\s+)?after\b)/i, ">"],
  [/^(<|(is\s+)?before\b)/i, "<"],
  [/^starts(\s+with)?\b/i, "starts"],
  [/^ends(\s+with)?\b/i, "ends"],
  [/^is\s+not\b/i, "!="],
  [/^(==?|is\b|within\b)/i, "="],
];
const OPPOSITE: Partial<Record<Op, Op>> = { "=": "!=", "!=": "=", ">": "<=", ">=": "<", "<": ">=", "<=": ">", "~": "!~", "!~": "~", empty: "not empty", "not empty": "empty" };

const both = (word: "and" | "or", parts: Dict[]): Dict => {
  // The site takes two levels of groups: groups of the same kind inside each other are one.
  const flat = parts.flatMap((part) => (Array.isArray(part[word]) ? (part[word] as Dict[]) : [part]));
  return flat.length === 1 ? (flat[0] as Dict) : { [word]: flat };
};
export const allOf = (parts: Dict[]): Dict | undefined => (parts.length ? both("and", parts) : undefined);

// ---- dates ----

const day = (date: Date): string => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
function shifted(count: number, unit: string): string {
  const date = new Date();
  if (unit === "day") date.setDate(date.getDate() + count);
  if (unit === "week") date.setDate(date.getDate() + 7 * count);
  if (unit === "month") date.setMonth(date.getMonth() + count);
  if (unit === "year") date.setFullYear(date.getFullYear() + count);
  return day(date);
}
const NATIVE: Record<string, string> = { today: "today", tomorrow: "tomorrow", yesterday: "yesterday", "one week ago": "one_week_ago", "1 week ago": "one_week_ago", "one week from now": "one_week_from_now", "one month ago": "one_month_ago", "1 month ago": "one_month_ago", "one month from now": "one_month_from_now" };
const NATIVE_RANGE = new Set(["this_week", "past_week", "past_month", "past_year", "next_week", "next_month", "next_year"]);

function dateOf(text: string, name: string): string {
  const low = text.toLowerCase().replace(/_/g, " ").replace(/\s+/g, " ").trim();
  if (NATIVE[low]) return NATIVE[low];
  const ago = /^(\d+|a|an|one) (day|week|month|year)s? (ago|from now)$/.exec(low) ?? /^(?:in) (\d+|a|an|one) (day|week|month|year)s?$/.exec(low);
  if (ago) return shifted((/^\d/.test(ago[1] as string) ? Number(ago[1]) : 1) * (ago[3] === "ago" ? -1 : 1), ago[2] as string);
  if (/^\d{4}-\d{2}-\d{2}([T ]\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:?\d{2})?)?$/i.test(text)) return text.replace(" ", "T");
  return usage(`'${text}' is no date for '${name}'`, ["Dates: 2026-05-01, 2026-05-01T14:30+03:00, today, tomorrow, yesterday, `3 days ago`, `in 2 weeks`; with =: `this week`, `past month`, `past 30 days`, `next 2 weeks`, `this month`, `this year`"]);
}
/** The first and last day of a range said in words. */
function rangeOf(text: string): { native?: string; from: string; to: string } | undefined {
  const low = text.toLowerCase().replace(/_/g, " ").replace(/\s+/g, " ").replace(/^the /, "").trim();
  const found = /^(this|past|last|next) (?:(\d+) )?(day|week|month|year)s?$/.exec(low);
  if (!found) return undefined;
  const [, side, count, unit] = found as unknown as [string, string, string | undefined, string];
  if (side === "this") {
    const now = new Date();
    if (unit === "day") return { from: day(now), to: day(now) };
    if (unit === "week") {
      const monday = new Date(now);
      monday.setDate(now.getDate() - ((now.getDay() + 6) % 7));
      const sunday = new Date(monday);
      sunday.setDate(monday.getDate() + 6);
      return { native: "this_week", from: day(monday), to: day(sunday) };
    }
    if (unit === "month") return { from: day(new Date(now.getFullYear(), now.getMonth(), 1)), to: day(new Date(now.getFullYear(), now.getMonth() + 1, 0)) };
    return { from: `${now.getFullYear()}-01-01`, to: `${now.getFullYear()}-12-31` };
  }
  const native = count === undefined ? `${side === "last" ? "past" : side}_${unit}` : undefined;
  const n = Number(count ?? 1);
  const far = shifted(side === "next" ? n : -n, unit);
  const edges = side === "next" ? { from: day(new Date()), to: far } : { from: far, to: day(new Date()) };
  return { ...(native && NATIVE_RANGE.has(native) ? { native } : {}), ...edges };
}

// ---- one condition ----

/** What a property is compared as: its own type, or the type a formula or rollup gives. */
function comparedAs(one: Property): { type: string; wrap: (condition: Dict, quantifier?: string) => Dict } {
  const plain = { type: one.type, wrap: (condition: Dict): Dict => ({ property: one.id, [one.type]: condition }) };
  if (one.type === "formula") {
    const result = formulaType(one.raw);
    const kind = result === "number" || result === "date" || result === "checkbox" ? result : "string";
    return { type: kind === "string" ? "rich_text" : kind, wrap: (condition) => ({ property: one.id, formula: { [kind]: condition } }) };
  }
  if (one.type === "rollup") {
    const how = str(one.raw.aggregation, "show_original");
    const of = restOf(str(one.raw.target_property_type, "rich_text"));
    if (/^show_/.test(how)) {
      const type = of === "title" || of === "url" || of === "email" || of === "phone_number" ? "rich_text" : of === "created_by" || of === "last_edited_by" ? "people" : of === "created_time" || of === "last_edited_time" ? "date" : of === "formula" ? "rich_text" : of;
      return { type, wrap: (condition, quantifier = "any") => ({ property: one.id, rollup: { [quantifier]: { [type]: condition } } }) };
    }
    const type = /^(earliest_date|latest_date|date_range)$/.test(how) || (/^(min|max)$/.test(how) && of === "date") ? "date" : "number";
    return { type, wrap: (condition) => ({ property: one.id, rollup: { [type]: condition } }) };
  }
  return plain;
}
const restOf = (raw: string): string => ({ text: "rich_text", person: "people", file: "files", auto_increment_id: "unique_id" })[raw] ?? raw;

const numberOf = (text: string, name: string): number => {
  const n = Number(text.replace(/^[A-Za-z][\w-]*-(?=\d+$)/, "").replace(/\s/g, ""));
  return Number.isFinite(n) && text !== "" ? n : usage(`'${text}' is no number for '${name}'`);
};

/** The rows of the related data source with these titles, all in one request. */
export async function relatedRows(one: Property, titles: string[]): Promise<Map<string, string>> {
  const ids = new Map<string, string>();
  const words = [...new Set(titles)].filter((title) => {
    const ref = parseRef(title);
    if (ref) ids.set(title, ref.id);
    return !ref;
  });
  if (!words.length) return ids;
  const to = str(one.raw.collection_id, str(dict(one.raw.collection_pointer).id));
  for (let at = 0; at < words.length; at += 50) {
    const part = words.slice(at, at + 50);
    const answer = dict(await api.call("rest-rows", { path: { id: to }, query: { filter_properties: ["title"] }, body: { page_size: 100, filter: { or: part.map((title) => ({ property: "title", title: { equals: title } })) } } }));
    const rows = dicts(answer.results).map((row) => ({ id: str(row.id), title: Object.values(dict(row.properties)).map((value) => dicts(dict(value).title).map((piece) => str(piece.plain_text)).join("")).join("") }));
    for (const title of part) {
      const hits = rows.filter((row) => same(row.title) === same(title));
      if (hits.length === 1) ids.set(title, (hits[0] as { id: string }).id);
      else usage(hits.length ? `${hits.length} rows that '${one.name}' can point to are called '${title}': name one by its id` : `'${one.name}' points to rows of another data source, and none there is called '${title}'`, hits.length ? hits.map((row) => `${row.id.replace(/-/g, "")}  ${row.title}`) : [`Look there: \`notion-axi db query ${to.replace(/-/g, "")} --where "title ~ <words>"\``]);
    }
  }
  return ids;
}

async function condition(one: Property, op: Op, values: string[], negated: boolean, quantifier?: string): Promise<Dict> {
  const { type, wrap } = comparedAs(one);
  const say = (inner: Dict): Dict => wrap(inner, quantifier);
  const bad = (): never => usage(`'${one.name}' (${one.type}) cannot be compared with '${op}'${negated ? " and `not`" : ""}`, WHERE_HELP.slice(0, 3));
  if (negated) {
    const range = DATE.has(type) && op === "=" && values.length === 1 ? rangeOf(values[0] as string) : undefined;
    if (range) return both("or", [say({ before: range.from }), say({ after: range.to })]);
    const other = OPPOSITE[op];
    if (!other) return bad();
    return condition(one, other, values, false, quantifier);
  }
  if (op === "empty" || op === "not empty") {
    if (type === "checkbox") return say({ equals: op === "not empty" });
    if (type === "verification") return say(op === "empty" ? { status: "none" } : { does_not_equal: "none" });
    return say({ [op === "empty" ? "is_empty" : "is_not_empty"]: true });
  }
  const value = values[0] ?? "";
  if (value === "" && (op === "=" || op === "!=") && type !== "checkbox") return condition(one, op === "=" ? "empty" : "not empty", [], false, quantifier);
  // Several values: any of them, or with a "not" none of them.
  const each = async (make: (text: string) => Promise<Dict> | Dict): Promise<Dict> => both(op === "!=" || op === "!~" ? "and" : "or", await Promise.all(values.map(make)));
  if (TEXT.has(type)) {
    const names: Partial<Record<Op, string>> = { "=": "equals", "!=": "does_not_equal", "~": "contains", "!~": "does_not_contain", starts: "starts_with", ends: "ends_with" };
    const name = names[op] ?? bad();
    return each((text) => say({ [name]: text }));
  }
  if (NUMBER.has(type)) {
    const names: Partial<Record<Op, string>> = { "=": "equals", "!=": "does_not_equal", ">": "greater_than", ">=": "greater_than_or_equal_to", "<": "less_than", "<=": "less_than_or_equal_to" };
    const name = names[op] ?? bad();
    return each((text) => say({ [name]: numberOf(text, one.name) }));
  }
  if (DATE.has(type)) {
    if (op === "=" || op === "!=") {
      const range = rangeOf(value);
      if (range && op === "!=") return both("or", [say({ before: range.from }), say({ after: range.to })]);
      if (range) return range.native ? say({ [range.native]: {} }) : both("and", [say({ on_or_after: range.from }), say({ on_or_before: range.to })]);
      if (op === "!=") return both("or", [say({ before: dateOf(value, one.name) }), say({ after: dateOf(value, one.name) })]);
    }
    const names: Partial<Record<Op, string>> = { "=": "equals", ">": "after", ">=": "on_or_after", "<": "before", "<=": "on_or_before" };
    const name = names[op] ?? bad();
    return each((text) => say({ [name]: dateOf(text, one.name) }));
  }
  if (type === "checkbox") {
    if (op !== "=" && op !== "!=") return bad();
    const yes = /^(yes|true|1|x|on|done|checked|evet|)$/i.test(value) || (!/^(no|false|0|off|unchecked|hayır)$/i.test(value) && usage(`'${value}' is no value for the checkbox '${one.name}': yes or no`));
    return say({ equals: op === "=" ? yes : !yes });
  }
  const no = op === "!=" || op === "!~";
  if (op !== "=" && op !== "~" && !no) return bad();
  if (type === "select" || type === "status" || type === "multi_select") {
    const names = one.options?.map((option) => option.name);
    const known = (text: string): string => names?.find((name) => name === text) ?? names?.find((name) => same(name) === same(text)) ?? "";
    const groups = values.map((text) => (!known(text) ? one.groups?.find((group) => same(group).replace(/\W/g, "") === same(text).replace(/\W/g, "")) : undefined));
    if (groups.every(Boolean) && groups.length) return say({ [no ? "group_does_not_equal" : "group_equals"]: groups.length === 1 ? groups[0] : groups });
    if (one.type === type) for (const text of values) if (!known(text)) usage(`'${one.name}' has no option '${text}'`, [`Its options are: ${names?.join(", ")}`, ...(one.groups ? [`Its groups are: ${one.groups.join(", ")}`] : [])]);
    const chosen = values.map((text) => known(text) || text);
    return say({ [type === "multi_select" ? (no ? "does_not_contain" : "contains") : no ? "does_not_equal" : "equals"]: chosen.length === 1 ? chosen[0] : chosen });
  }
  const contains = no ? "does_not_contain" : "contains";
  if (PERSON.has(type)) return each(async (text) => say({ [contains]: same(text) === "me" ? "me" : await userId(text) }));
  if (type === "relation") {
    const ids = await relatedRows(one, values);
    return each((text) => say({ [contains]: ids.get(text) as string }));
  }
  if (type === "verification") return say(no ? { does_not_equal: value } : { status: value });
  return bad();
}

/** The time of the row itself, when no property has that name. */
const TIMES: Record<string, string> = { created: "created_time", edited: "last_edited_time" };

// ---- reading the text ----

export async function where(texts: string[], source: Source): Promise<Dict | undefined> {
  const parts: Dict[] = [];
  for (const text of texts) if (text.trim()) parts.push(await parse(text, source));
  return allOf(parts);
}

async function parse(text: string, source: Source): Promise<Dict> {
  let at = 0;
  const rest = (): string => text.slice(at);
  const space = (): void => {
    while (/\s/.test(text[at] ?? "")) at++;
  };
  const word = (pattern: RegExp): string | undefined => {
    space();
    const found = pattern.exec(rest());
    if (!found) return undefined;
    at += found[0].length;
    return found[0];
  };
  const stop = (what: string): never => usage(`--where: ${what} at '${rest().slice(0, 40) || "the end"}'`, WHERE_HELP);
  const quoted = (): string | undefined => {
    space();
    const mark = text[at];
    if (mark !== '"' && mark !== "'") return undefined;
    let out = "";
    for (let i = at + 1; i < text.length; i++) {
      if (text[i] === "\\" && i + 1 < text.length) out += text[++i];
      else if (text[i] === mark) {
        at = i + 1;
        return out;
      } else out += text[i];
    }
    return stop("a quote that is not closed");
  };
  const ends = (index: number): boolean => index >= text.length || !/[\p{L}\p{N}_]/u.test(text[index] as string);
  /** The longest of these names that stands here. */
  const longest = (names: string[]): string | undefined => {
    space();
    const hit = names.filter((name) => name && same(text.slice(at, at + name.length)) === same(name) && ends(at + name.length)).sort((a, b) => b.length - a.length)[0];
    if (hit) at += hit.length;
    return hit;
  };

  const anyOf = async (not: boolean): Promise<Dict> => {
    const parts = [await everyOf(not)];
    while (word(/^(or\b|\|\|)/i)) parts.push(await everyOf(not));
    return both(not ? "and" : "or", parts);
  };
  const everyOf = async (not: boolean): Promise<Dict> => {
    const parts = [await single(not)];
    while (word(/^(and\b|&&)/i)) parts.push(await single(not));
    return both(not ? "or" : "and", parts);
  };
  const single = async (not: boolean): Promise<Dict> => {
    // A property may be called "Not ..." itself.
    const before = at;
    const name = longest(source.properties.map((one) => one.name));
    at = before;
    if (!name && word(/^(not\b|!(?!=|~))/i)) return single(!not);
    if (word(/^\(/)) {
      const inner = await anyOf(not);
      if (!word(/^\)/)) stop("a bracket that is not closed");
      return inner;
    }
    return compare(not);
  };
  const compare = async (not: boolean): Promise<Dict> => {
    space();
    const start = at;
    let quantifier: string | undefined;
    if (!longest(source.properties.map((one) => one.name))) quantifier = word(/^(any|every|none)\b/i)?.toLowerCase();
    else at = start;
    const inQuotes = quoted();
    const name = inQuotes ?? longest([...source.properties.map((one) => one.name), "title", ...Object.keys(TIMES)]);
    if (name === undefined) {
      const said = /^[^=!<>~()]+?(?=\s*(?:[=!<>~()]|\b(?:is|contains|starts|ends|empty|not|in|before|after)\b|$))/i.exec(rest())?.[0] ?? rest();
      property(source, said.trim());
    }
    const time = TIMES[same(name as string)];
    const own = source.properties.some((one) => same(one.name) === same(name as string));
    const subject = time && !own ? undefined : property(source, name as string);
    const run = async (op: Op, values: string[]): Promise<Dict> => {
      if (subject) return condition(subject, op, values, not, quantifier);
      const made = await condition({ id: time as string, name: name as string, type: time as string, description: "", raw: {} }, op, values, not);
      const stamped = (one: Dict): Dict => (one.property ? { timestamp: time, [time as string]: one[time as string] } : Object.fromEntries(Object.entries(one).map(([key, inner]) => [key, dicts(inner).map(stamped)])));
      return stamped(made);
    };
    const listed = word(/^(is\s+)?(not\s+)?in\s*(?=\()/i);
    if (listed) {
      word(/^\(/);
      const values: string[] = [];
      do values.push(valueHere(subject, true));
      while (word(/^,/));
      if (!word(/^\)/)) stop("a list that is not closed");
      return run(/not/i.test(listed) ? "!=" : "=", values);
    }
    space();
    const op = OPS.find(([pattern]) => pattern.test(rest()));
    if (!op) {
      if (subject && comparedAs(subject).type === "checkbox" && (at >= text.length || /^(and\b|or\b|\)|&&|\|\|)/i.test(rest()))) return run("=", ["yes"]);
      return stop(`an operator is missing after '${name}'`);
    }
    at += (op[0].exec(rest()) as RegExpExecArray)[0].length;
    if (op[1] === "empty" || op[1] === "not empty") return run(op[1], []);
    const values = [valueHere(subject, false)];
    // `Status = Done, Doing`: only options can be listed without brackets, because a text may hold a comma.
    if (subject?.options) while (word(/^,/)) values.push(valueHere(subject, false));
    return run(op[1], values);
  };
  function valueHere(subject: Property | undefined, inList: boolean): string {
    const inQuotes = quoted();
    if (inQuotes !== undefined) return inQuotes;
    const option = subject?.options ? longest([...subject.options.map((one) => one.name), ...(subject.groups ?? [])]) : undefined;
    if (option) return option;
    space();
    const end = (inList ? /\s*(?:,|\)|$)/ : subject?.options ? /\s*(?:,|\)|$|\s(?:and|or)\s|&&|\|\|)/i : /\s*(?:\)|$|\s(?:and|or)\s|&&|\|\|)/i).exec(rest()) as RegExpExecArray;
    const value = rest().slice(0, end.index).trim();
    at += end.index;
    return value;
  }

  const made = await anyOf(false);
  space();
  if (at < text.length) stop("something is left over");
  return made;
}

// ---- the page's own form ----

const PAGE_OPS: Record<string, Record<string, string>> = {
  string: { equals: "string_is", does_not_equal: "string_is_not", contains: "string_contains", does_not_contain: "string_does_not_contain", starts_with: "string_starts_with", ends_with: "string_ends_with" },
  number: { equals: "number_equals", does_not_equal: "number_does_not_equal", greater_than: "number_greater_than", less_than: "number_less_than", greater_than_or_equal_to: "number_greater_than_or_equal_to", less_than_or_equal_to: "number_less_than_or_equal_to" },
  date: { equals: "date_is", before: "date_is_before", after: "date_is_after", on_or_before: "date_is_on_or_before", on_or_after: "date_is_on_or_after" },
  checkbox: { equals: "checkbox_is", does_not_equal: "checkbox_is_not" },
  select: { equals: "enum_is", does_not_equal: "enum_is_not" },
  multi_select: { contains: "enum_contains", does_not_contain: "enum_does_not_contain" },
  status: { equals: "status_is", does_not_equal: "status_is_not", group_equals: "status_is", group_does_not_equal: "status_is_not" },
  person: { contains: "person_contains", does_not_contain: "person_does_not_contain" },
  relation: { contains: "relation_contains", does_not_contain: "relation_does_not_contain" },
};
const family = (type: string): string => (TEXT.has(type) || type === "string" ? "string" : NUMBER.has(type) ? "number" : DATE.has(type) ? "date" : PERSON.has(type) ? "person" : type);
const PAGE_RANGE: Record<string, string> = { this_week: "this_week", past_week: "the_past_week", past_month: "the_past_month", past_year: "the_past_year", next_week: "the_next_week", next_month: "the_next_month", next_year: "the_next_year" };
const RELATIVE = new Set(Object.values(NATIVE));

/** One comparison in the page's form, or undefined when it has none. */
function pageCondition(type: string, inner: Dict): Dict | undefined {
  const [name, value] = Object.entries(inner)[0] ?? [];
  if (!name) return undefined;
  if (name === "is_empty" || name === "is_not_empty") return { operator: name };
  const kind = family(type);
  if (kind === "date" && PAGE_RANGE[name]) return { operator: "date_is_within", value: { type: "relative", value: PAGE_RANGE[name] } };
  const operator = PAGE_OPS[kind]?.[name];
  if (!operator) return undefined;
  const one = (entry: unknown): Dict | undefined => {
    if (kind === "date") {
      const text = str(entry);
      if (RELATIVE.has(text)) return { type: "relative", value: text };
      // A time of day has a form of its own on the page; counts with one are made from the rows.
      return /T/.test(text) ? undefined : { type: "exact", value: { type: "date", start_date: text } };
    }
    if (kind === "status") return { type: name.startsWith("group") ? "is_group" : "is_option", value: entry };
    if (kind === "person") return entry === "me" ? { type: "relative", value: "me" } : { type: "exact", value: { id: entry, table: "notion_user" } };
    return { type: "exact", value: entry };
  };
  const values = Array.isArray(value) ? value.map(one) : one(value);
  return values === undefined || (Array.isArray(values) && values.includes(undefined)) ? undefined : { operator, value: values };
}

/** The same filter for the page's `queryCollection`, or undefined when a part of it has no such form: the caller then counts the rows. */
export function pageFilter(filter: Dict | undefined): Dict | undefined {
  if (!filter) return { operator: "and", filters: [] };
  const turn = (one: Dict): Dict | undefined => {
    for (const word of ["and", "or"]) {
      if (!Array.isArray(one[word])) continue;
      const parts = dicts(one[word]).map(turn);
      return parts.includes(undefined) ? undefined : { operator: word, filters: parts };
    }
    if (typeof one.property !== "string") return undefined;
    const [type, inner] = Object.entries(one).find(([key]) => key !== "property" && key !== "type") ?? [];
    if (!type || type === "rollup" || type === "formula" || type === "verification") return undefined;
    const made = pageCondition(type, dict(inner));
    return made && { property: one.property, filter: made };
  };
  const made = turn(filter);
  return made && (made.filters ? made : { operator: "and", filters: [made] });
}

// ---- order ----

/** `Due desc, Name`: the order as the official API takes it. */
export function sorts(texts: string[], source: Source): Dict[] {
  return texts.flatMap((text) => splitNames(text, source)).map((part) => {
    const found = /^(.*?)(?:\s+|:)(asc|desc|ascending|descending)$/i.exec(part) ?? /^(-)(.+)$/.exec(part);
    const down = found?.[1] === "-" || /^desc/i.test(found?.[2] ?? "");
    const name = found ? (found[1] === "-" ? (found[2] as string) : (found[1] as string)) : part;
    const direction = down ? "descending" : "ascending";
    const time = TIMES[same(name)];
    if (time && !source.properties.some((one) => same(one.name) === same(name))) return { timestamp: time, direction };
    return { property: property(source, name).id, direction };
  });
}

/** A list of names split at its commas, but not inside a name that holds one. */
export function splitNames(text: string, source: Source): string[] {
  const out: string[] = [];
  let rest = text.trim();
  while (rest) {
    const known = source.properties.map((one) => one.name).filter((name) => name.includes(",") && same(rest.slice(0, name.length)) === same(name)).sort((a, b) => b.length - a.length)[0];
    const end = known ? rest.indexOf(",", known.length) : rest.indexOf(",");
    const part = (end < 0 ? rest : rest.slice(0, end)).trim();
    if (part) out.push(part);
    rest = end < 0 ? "" : rest.slice(end + 1).trim();
  }
  return out;
}

export { rawType, titleProperty, list };
