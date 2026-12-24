import { readFile } from "node:fs/promises";
import { at, dict, dicts, fail, flagList, flagString, isDict, list, str, usage, type Dict, type Parsed } from "axi-site-kit";
import { link, parseRef } from "../../ids.ts";
import { propertyValues, richText, typesOf } from "../../props.ts";
import { readRecords, titleOf } from "../../records.ts";
import { resolve } from "../../target.ts";
import { api as base } from "../../api.ts";
import { api } from "./api.ts";
import { same } from "../../names.ts";
import { wordsOf } from "../../words.ts";

/** An icon as a person names it: an emoji, one of Notion's own (`pizza` or `pizza:blue`), a custom emoji (`:name:`), an address, an upload, or `none`. */
export async function iconValue(text: string): Promise<Dict | null> {
  if (/^none$/i.test(text) || text === "") return null;
  if (/^https?:/.test(text)) return { type: "external", external: { url: text } };
  const custom = /^:([^:]+):$/.exec(text)?.[1];
  if (custom) {
    const all: Dict[] = [];
    let start_cursor: string | undefined;
    do {
      const part = dict(await api.call("rest-custom-emojis", { query: { page_size: 100, ...(start_cursor ? { start_cursor } : {}) } }));
      all.push(...dicts(part.results));
      start_cursor = part.has_more ? str(part.next_cursor) : undefined;
    } while (start_cursor);
    const hit = all.find((one) => same(str(one.name), custom));
    if (!hit) fail("NOT_FOUND", `this workspace has no emoji called ':${custom}:'`, all.length ? [`It has: ${all.slice(0, 40).map((one) => `:${str(one.name)}:`).join(" ")}`] : ["It has none of its own"]);
    return { type: "custom_emoji", custom_emoji: { id: str(hit.id) } };
  }
  const upload = parseRef(text);
  if (upload) return { type: "file_upload", file_upload: { id: upload.id } };
  const own = /^(?:icons\/)?([a-z][a-z0-9-]*)(?:[:_](gray|lightgray|brown|yellow|orange|green|blue|purple|pink|red))?$/.exec(text);
  if (own) return { type: "icon", icon: { name: own[1], ...(own[2] ? { color: own[2] } : {}) } };
  return { type: "emoji", emoji: text };
}

export function coverValue(text: string): Dict | null {
  if (/^none$/i.test(text) || text === "") return null;
  if (/^https?:/.test(text)) return { type: "external", external: { url: text } };
  const upload = parseRef(text);
  return upload ? { type: "file_upload", file_upload: { id: upload.id } } : usage(`'${text}' is no cover: it is a web address, the id that \`notion-axi file upload\` prints, or none`);
}

export interface Parent {
  kind: "page" | "source" | "teamspace" | "private" | "memory" | "draft";
  id?: string;
  title: string;
  /** Types of the properties, of a data source. */
  types?: Record<string, string>;
  /** The database block of a data source. */
  database?: string;
}

/** Where a page goes: a page, a database or one of its sources, a teamspace (each by id, link or title), or `private`, `memory`, `draft`. */
export async function parentOf(text: string | undefined, needTypes = false): Promise<Parent> {
  const word = (text ?? "private").toLowerCase();
  if (/^(private|workspace)$/.test(word)) return { kind: "private", title: "the private pages" };
  if (word === "memory" || word === "draft") return { kind: word, title: word === "memory" ? "Notion's memory" : "the private pages, as a draft" };
  const ref = await resolve(text as string);
  const [block, collection, team] = await readRecords(["block", "collection", "team"].map((table) => ({ table, id: ref.id })));
  if (team) return { kind: "teamspace", id: ref.id, title: `teamspace '${str(team.name)}'` };
  let source = collection ? ref.id : undefined;
  if (block && /^collection_view/.test(str(block.type))) {
    const pointers = [...new Set([str(block.collection_id), str(at(block, "format.collection_pointer.id")), ...dicts(at(block, "format.collection_pointers")).map((one) => str(one.id))].filter(Boolean))];
    if (pointers.length > 1) usage(`this database has ${pointers.length} data sources: name one of them`, pointers.map((id) => `collection://${id}`));
    source = pointers[0];
  }
  if (!source) {
    if (!block) fail("NOT_FOUND", `there is no page, database or teamspace ${link(ref.id)}, or this account cannot open it`, ['Run `notion-axi search "<words>"` to find it']);
    return { kind: "page", id: ref.id, title: `page '${titleOf(block)}'` };
  }
  const read = needTypes || !collection ? dict(await base.call("rest-data-source", { path: { id: source } })) : {};
  return { kind: "source", id: source, title: `database '${collection ? titleOf(collection) : richText(read.title) || "Untitled"}'`, types: typesOf(read.properties), ...(block ? { database: ref.id } : {}) };
}

/** The same values in the form the MCP server reads: flat names, `__YES__`, a date in three parts. */
export function flatProperties(values: Record<string, Dict>): Dict {
  const out: Dict = {};
  for (const [given, value] of Object.entries(values)) {
    const name = /^(id|url)$/i.test(given) ? `userDefined:${given}` : given;
    const [type = "", one] = Object.entries(value)[0] ?? [];
    if (type === "title" || type === "rich_text") out[name] = richText(one);
    else if (type === "select" || type === "status") out[name] = one ? str(dict(one).name) : null;
    else if (type === "multi_select") out[name] = JSON.stringify(dicts(one).map((option) => str(option.name)));
    else if (type === "checkbox") out[name] = one ? "__YES__" : "__NO__";
    else if (type === "people" || type === "relation") out[name] = dicts(one).map((entry) => str(entry.id));
    else if (type === "files") out[name] = dicts(one).map((file) => (file.type === "external" ? str(at(file, "external.url")) : file));
    else if (type === "date") {
      const date = dict(one);
      out[`date:${given}:start`] = date.start ?? null;
      if (date.end) out[`date:${given}:end`] = date.end;
      if (date.start) out[`date:${given}:is_datetime`] = str(date.start).includes("T") ? 1 : 0;
    } else out[name] = one ?? null;
  }
  return out;
}

export interface Wanted {
  title: string;
  content: string;
  icon?: string;
  cover?: string;
  template?: string;
  set: string[];
}

/** `--pages <file>`: a JSON list of `{ title, content, icon, cover, template, properties: { name: text } }`. */
export async function pagesIn(file: string): Promise<Wanted[]> {
  const text = file === "-" ? await (await import("axi-site-kit")).readStdinText() : await readFile(file, "utf8").catch(() => fail("IO_ERROR", `could not read ${file}`));
  let read: unknown;
  try {
    read = JSON.parse(text);
  } catch (error) {
    usage(`${file} is not JSON: ${(error as Error).message}`);
  }
  const rows = Array.isArray(read) ? read : list(dict(read).pages);
  if (!rows.length || !rows.every(isDict)) usage(`${file} holds no list of pages`, ['It is `[{"title": "A", "content": "<markdown>", "icon": "🌿", "properties": {"Status": "Done"}}]`']);
  return (rows as Dict[]).map((one) => ({ title: str(one.title), content: str(one.content, str(one.markdown)), ...(one.icon ? { icon: str(one.icon) } : {}), ...(one.cover ? { cover: str(one.cover) } : {}), ...(one.template ? { template: str(one.template) } : {}), set: Object.entries(dict(one.properties)).map(([name, value]) => `${name}=${Array.isArray(value) ? value.join(", ") : value === true ? "yes" : value === false ? "no" : str(value)}`) }));
}

export const wantedOf = (parsed: Parsed, content: string | undefined): Wanted => {
  const [icon, cover, template] = ["icon", "cover", "template"].map((name) => flagString(parsed, name));
  const { names, set } = wordsOf(parsed);
  if (names.length > 1) usage(`a page has one title, and '${names[1]}' is a second word`, ["Put the title in quotes; a property is `<name>=<value>`"]);
  return { title: names[0] ?? "", content: content ?? "", ...(icon ? { icon } : {}), ...(cover ? { cover } : {}), ...(template ? { template } : {}), set };
};

/** Notion takes a first `# heading` for the title and drops it, unless something stands above it: an empty line is enough. */
export const kept = (markdown: string): string => (/^\s*# /.test(markdown) ? `\n\n${markdown.trimStart()}` : markdown);

export const setValues = async (given: string[], parent: Parent): Promise<Record<string, Dict>> => (given.length ? (parent.kind === "source" ? propertyValues(given, parent.types ?? {}) : usage("only a page in a database has properties", ["Name the database with `--in <database>`"])) : {});
