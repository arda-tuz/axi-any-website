import { at, dict, dicts, list, str, usage, type Dict } from "axi-site-kit";
import { api } from "./api.ts";
import { parseRef, short } from "./ids.ts";
import { callTool } from "./tools.ts";
import { plain } from "./names.ts";

/** The values of database properties, as the official API writes them, to and from the one text a person would type. */

export const richText = (value: unknown): string => dicts(value).map((piece) => str(piece.plain_text, str(at(piece, "text.content")))).join("");

const day = (value: unknown): string => {
  const date = dict(value);
  return [str(date.start), str(date.end)].filter(Boolean).join(" to ") + (date.time_zone ? ` ${str(date.time_zone)}` : "");
};

/** What a cell of the table shows. */
export function valueText(property: unknown): string {
  const one = dict(property);
  const type = str(one.type);
  const value = one[type];
  switch (type) {
    case "title":
    case "rich_text":
      return richText(value);
    case "select":
    case "status":
      return str(dict(value).name);
    case "multi_select":
      return dicts(value).map((option) => str(option.name)).join(", ");
    case "date":
      return value ? day(value) : "";
    case "people":
      return dicts(value).map((person) => str(person.name, str(person.id))).join(", ");
    case "created_by":
    case "last_edited_by":
      return str(dict(value).name, str(dict(value).id));
    case "relation":
      return dicts(value).map((page) => short(str(page.id))).join(", ") + (one.has_more ? ", ..." : "");
    case "files":
      return dicts(value).map((file) => str(file.name)).join(", ");
    case "checkbox":
      return value ? "yes" : "no";
    case "formula":
    case "rollup": {
      const inner = dict(value);
      if (inner.type === "array") return list(inner.array).map((entry) => valueText(entry)).filter(Boolean).join(", ");
      if (inner.type === "date") return inner.date ? day(inner.date) : "";
      if (inner.type === "boolean") return inner.boolean ? "yes" : "no";
      return str(inner[str(inner.type)]);
    }
    case "unique_id":
      return [str(dict(value).prefix), str(dict(value).number)].filter(Boolean).join("-");
    case "verification":
      return str(dict(value).state);
    case "place":
      return str(dict(value).name, str(dict(value).address));
    case "button":
      return "";
    default:
      return typeof value === "object" && value !== null ? JSON.stringify(value) : str(value);
  }
}

/** A page's properties as `name: text`, the title first, without empty ones unless `all`. */
export function propertyTexts(properties: unknown, all = false): Record<string, string> {
  const entries = Object.entries(dict(properties)).sort(([, a], [, b]) => Number(dict(b).type === "title") - Number(dict(a).type === "title"));
  return Object.fromEntries(entries.map(([name, value]) => [name, valueText(value)] as const).filter(([, text]) => all || text !== ""));
}

/** A long text goes in pieces: the site takes at most 2000 characters in one. */
export const textPieces = (text: string): Dict[] => (text ? (text.match(/[\s\S]{1,2000}/g) ?? []).map((content) => ({ type: "text", text: { content } })) : []);

const bad = (name: string, text: string, wanted: string): never => usage(`'${text}' is no value for '${name}': ${wanted}`);

/** People and bots of the workspace, kept for a day. */
export async function users(): Promise<Array<{ id: string; name: string; email: string; type: string }>> {
  const all: Dict[] = [];
  let cursor: string | undefined;
  do {
    // The official API lists people for connections of a workspace only, not for a personal token; the MCP server does.
    const answer = await callTool("mcp-users", { page_size: 100, ...(cursor ? { start_cursor: cursor } : {}) });
    all.push(...dicts(answer.results));
    cursor = answer.has_more ? str(answer.next_cursor) : undefined;
  } while (cursor);
  return all.map((one) => ({ id: str(one.id), name: str(one.name), email: str(one.email), type: str(one.type) }));
}

/** A person named by id, email, name or `me`. */
export async function userId(text: string): Promise<string> {
  const ref = parseRef(text);
  if (ref) return ref.id;
  const { currentUser } = await import("./workspace.ts");
  if (text.toLowerCase() === "me") return (await currentUser()).id;
  const all = await users();
  const low = plain(text.replace(/^@/, ""));
  const hits = all.filter((one) => plain(one.email) === low || plain(one.name) === low);
  if (hits.length === 1) return (hits[0] as { id: string }).id;
  return usage(hits.length ? `${hits.length} people are called '${text}'` : `nobody in this workspace is called '${text}'`, (hits.length ? hits : all.filter((one) => one.type === "person")).slice(0, 12).map((one) => `${short(one.id)}  ${one.name} ${one.email}`));
}

/** One value for a property of this type, made from the text a person typed; an empty text clears the property. */
export async function propertyValue(name: string, type: string, text: string): Promise<Dict> {
  const parts = text.split(",").map((part) => part.trim()).filter(Boolean);
  switch (type) {
    case "title":
    case "rich_text":
      return { [type]: textPieces(text) };
    case "number": {
      if (text === "") return { number: null };
      const number = Number(text.replace(/\s/g, ""));
      return Number.isFinite(number) ? { number } : bad(name, text, "it is a number, with a point before the decimals");
    }
    case "select":
    case "status":
      return { [type]: text === "" ? null : { name: text } };
    case "multi_select":
      return { multi_select: parts.map((option) => ({ name: option })) };
    case "checkbox": {
      const yes = /^(yes|true|1|x|on|done|evet)$/i.test(text);
      return yes || /^(no|false|0|off|hayır|)$/i.test(text) ? { checkbox: yes } : bad(name, text, "it is a checkbox: yes or no");
    }
    case "date": {
      if (text === "") return { date: null };
      const [start, end] = text.split(/\s+(?:to|\.\.|->)\s+|\.\./).map((part) => part.trim());
      const form = /^\d{4}-\d{2}-\d{2}(?:[T ]\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:?\d{2})?)?$/;
      if (!start || !form.test(start) || (end && !form.test(end))) return bad(name, text, "it is a date: 2026-05-01, 2026-05-01T14:30+03:00, or two of them with ' to ' between");
      const zone = (one: string): string => one.replace(" ", "T");
      const local = [start, end].some((one) => one && /[T ]\d{2}:\d{2}/.test(one) && !/(Z|[+-]\d{2}:?\d{2})$/.test(one));
      return { date: { start: zone(start), ...(end ? { end: zone(end) } : {}), ...(local ? { time_zone: Intl.DateTimeFormat().resolvedOptions().timeZone } : {}) } };
    }
    case "people":
      return { people: await Promise.all(parts.map(async (person) => ({ id: await userId(person) }))) };
    case "relation": {
      const { resolve } = await import("./target.ts");
      return { relation: await Promise.all(parts.map(async (page) => ({ id: (await resolve(page, "page")).id }))) };
    }
    case "url":
    case "email":
    case "phone_number":
      return { [type]: text === "" ? null : text };
    case "files":
      return { files: parts.map((address) => (/^https?:/.test(address) ? { name: decodeURIComponent(address.split("/").pop() || address).slice(0, 100), type: "external", external: { url: address } } : { type: "file_upload", file_upload: { id: parseRef(address)?.id ?? bad(name, address, "a file is a web address or the id that `notion-axi file upload` prints") } })) };
    default:
      return usage(`'${name}' is a ${type}: Notion works it out itself, nobody can set it`);
  }
}

/** `--set "Status=Done"` against the types of the properties, by name; capitals do not count. */
export async function propertyValues(given: string[], types: Record<string, string>): Promise<Record<string, Dict>> {
  const names = Object.keys(types);
  const pairs = given.map((item) => {
    // A name may hold `=` itself: the longest name that fits wins.
    const known = names.filter((name) => plain(item).startsWith(`${plain(name)}=`)).sort((a, b) => b.length - a.length)[0];
    if (known) return [known, item.slice(known.length + 1)] as const;
    const at = item.indexOf("=");
    const title = names.find((name) => types[name] === "title");
    if (at > 0 && /^title$/i.test(item.slice(0, at)) && title) return [title, item.slice(at + 1)] as const;
    return usage(at < 1 ? `'${item}' is not <property>=<value>` : `no property is called '${item.slice(0, at)}'`, [`The properties are: ${names.map((name) => `${name} (${types[name]})`).join(", ")}`]);
  });
  return Object.fromEntries(await Promise.all(pairs.map(async ([name, text]) => [name, await propertyValue(name, types[name] as string, text.trim())] as const)));
}

/** The type of every property, by name, of a data source or of a page. */
export const typesOf = (properties: unknown): Record<string, string> => Object.fromEntries(Object.entries(dict(properties)).map(([name, one]) => [name, str(dict(one).type)]));
