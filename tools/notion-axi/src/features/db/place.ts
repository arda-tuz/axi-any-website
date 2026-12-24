import { at, cachePath, dict, dicts, fail, isAxiError, list, readJson, str, usage, writeJsonAtomic, type Command, type Dict, type Parsed } from "axi-site-kit";
import { parseRef, short, uuid, type Ref } from "../../ids.ts";
import { plain, readRecords, titleOf } from "../../records.ts";
import { site } from "../../site.ts";
import { resolve } from "../../target.ts";
import { plain as same } from "../../names.ts";

/**
 * What a word on the command line means here: a database, the data source in it, and its properties. All three come from the records of
 * the page (a block, a `collection`, a `collection_view`), read by id in one request, whatever kind of id it was.
 */

export interface Option {
  id: string;
  name: string;
  color: string;
  group?: string;
}
export interface Property {
  id: string;
  name: string;
  /** The type by its name in the official API. */
  type: string;
  description: string;
  options?: Option[];
  groups?: string[];
  /** The whole property as the page's record has it: number format, formula, target of a relation or rollup. */
  raw: Dict;
}
export interface Source {
  id: string;
  name: string;
  properties: Property[];
  /** The record without its properties: description, icon, templates, automations, layout. */
  record: Dict;
}
export interface Place {
  /** The block that shows the data; for a linked database not the one that owns it. */
  database: string;
  title: string;
  /** The block's record. */
  block: Dict;
  sources: Source[];
  /** The data source that was named, or the one of the named view, or the first one. */
  source: Source;
  view?: string;
}

const REST_TYPES: Record<string, string> = { text: "rich_text", person: "people", file: "files", auto_increment_id: "unique_id" };
export const restType = (raw: string): string => REST_TYPES[raw] ?? raw;
export const rawType = (rest: string): string => Object.entries(REST_TYPES).find(([, name]) => name === rest)?.[0] ?? rest;

function propertyOf(id: string, raw: Dict): Property {
  const groups = dicts(raw.groups);
  const options = dicts(raw.options).map((one) => {
    const group = groups.find((entry) => list(entry.optionIds).includes(one.id));
    return { id: str(one.id), name: str(one.value), color: str(one.color, "default"), ...(group ? { group: str(group.name) } : {}) };
  });
  return { id, name: str(raw.name), type: restType(str(raw.type)), description: plain(raw.description) || str(raw.description), ...(options.length || raw.options ? { options } : {}), ...(groups.length ? { groups: groups.map((one) => str(one.name)) } : {}), raw };
}

/** The page puts the title first and the others in the order of a view; a record has no order, so the names decide. */
export function sourceOf(record: Dict): Source {
  const { schema, ...rest } = record;
  const properties = Object.entries(dict(schema)).map(([id, raw]) => propertyOf(id, dict(raw)));
  properties.sort((a, b) => Number(b.type === "title") - Number(a.type === "title") || a.name.localeCompare(b.name, "tr"));
  return { id: str(record.id), name: plain(record.name) || "Untitled", properties, record: rest };
}

export { same };

// ---- what was read is kept for ten minutes, because every command on rows needs it first ----

const KEEP_MS = 600_000;
interface Kept {
  places: Record<string, { at: number; place: Place }>;
  /** Which data source a row that was printed is from, so that a change of it needs no read first. */
  rows: Record<string, { at: number; source: string }>;
}
const file = (): string => cachePath(site, "databases.json");
const kept = (): Kept => {
  const now = Date.now();
  const read = readJson<Kept>(file()) ?? { places: {}, rows: {} };
  const young = <T extends { at: number }>(all: Record<string, T>): Record<string, T> => Object.fromEntries(Object.entries(all).filter(([, one]) => now - one.at < KEEP_MS));
  return { places: young(read.places), rows: young(read.rows) };
};
const keep = (change: (all: Kept) => void): void => {
  const all = kept();
  change(all);
  writeJsonAtomic(file(), all);
};
let usedKept = false;
let forceFresh = process.env.NOTION_AXI_FRESH === "1" || process.argv.includes("--fresh");

/** The properties or data sources of something have changed: nothing that was read before counts any more. */
export const forget = (): void => {
  forceFresh = true;
  writeJsonAtomic(file(), { places: {}, rows: {} });
};
export function rememberRows(ids: string[], source: string): void {
  if (!ids.length) return;
  keep((all) => {
    for (const id of ids.slice(0, 1000)) all.rows[id] = { at: Date.now(), source };
  });
}

const isDatabase = (block: Dict | undefined): boolean => /^collection_view/.test(str(block?.type));
const collectionsOf = (block: Dict): string[] => {
  const pointers = [...dicts(at(block, "format.collection_pointers")), dict(at(block, "format.collection_pointer"))].map((one) => str(one.id));
  return [...new Set([...pointers, str(block.collection_id)].filter(Boolean))];
};

async function read(ref: Ref, called: string): Promise<Place> {
  const [block, collection, ownView, linkedView] = await readRecords([
    { table: "block", id: ref.id },
    { table: "collection", id: ref.id },
    { table: "collection_view", id: ref.id },
    ...(ref.view ? [{ table: "collection_view", id: ref.view }] : []),
  ]);
  const view = ownView ?? linkedView;
  const next = async (id: string, more: Partial<Ref> = {}): Promise<Place> => read({ id, ...more }, called);
  if (ownView && !block && !collection) return next(str(ownView.parent_id), { view: str(ownView.id) });
  if (collection) {
    const [parent] = await readRecords([{ table: "block", id: str(collection.parent_id) }]);
    const place = parent ? await fromBlock(parent) : undefined;
    const source = place?.sources.find((one) => one.id === ref.id) ?? sourceOf(collection);
    return { database: str(collection.parent_id), title: place?.title ?? source.name, block: parent ?? {}, sources: place?.sources ?? [source], source };
  }
  if (!block) return fail("NOT_FOUND", `no database, data source or view has the id ${short(ref.id)}, or this account cannot open it`, ['Run `notion-axi search "<words>"` to find it by its words']);
  if (isDatabase(block)) {
    const place = await fromBlock(block);
    const wanted = view ? str(at(view, "format.collection_pointer.id")) : "";
    return { ...place, source: wanted ? await sourceIn(place, wanted) : place.source, ...(view ? { view: str(view.id) } : {}) };
  }
  // A row names the data source it is in.
  if (block.parent_table === "collection") return next(str(block.parent_id));
  // The address of a page often stands for the one database on it.
  const inside = (await readRecords(list(block.content).map((id) => ({ table: "block", id: str(id) })))).filter((one): one is Dict => isDatabase(one));
  if (inside.length === 1) return fromBlock(inside[0] as Dict);
  if (!inside.length) return usage(`'${called}' is a page, and there is no database directly on it`, [`Read it with \`notion-axi page ${short(ref.id)}\``, "Make one on it: `notion-axi db create \"<title>\" --parent " + short(ref.id) + "`"]);
  const named = await Promise.all(inside.map(async (one) => `${short(str(one.id))}  ${(await fromBlock(one)).title}`));
  return usage(`'${called}' is a page with ${inside.length} databases on it: name one by its id`, named);
}

/** A data source of this database, or one of another that a view here shows. */
export async function sourceIn(place: Place, id: string): Promise<Source> {
  const own = place.sources.find((one) => one.id === id);
  if (own) return own;
  const [record] = await readRecords([{ table: "collection", id }]);
  return record ? sourceOf(record) : fail("NOT_FOUND", `the data source ${short(id)} is gone, or this account cannot open it`);
}

/**
 * A database with one data source of its own is called what that one is called, and a title its block still has from a time with several is
 * an old one. A database with several, or one that only shows another's data, has a title of its own.
 */
export function databaseTitle(block: Dict, only: Dict | undefined, name: string): string {
  const own = titleOf(block);
  return own === "Untitled" || (only && only.parent_id === block.id) ? name : own;
}

async function fromBlock(block: Dict): Promise<Place> {
  const records = await readRecords(collectionsOf(block).map((id) => ({ table: "collection", id })));
  const sources = records.filter((one): one is Dict => one !== undefined).map(sourceOf);
  const first = sources[0] ?? fail("NOT_FOUND", `the database ${short(str(block.id))} has no data source this account can open`, ["Its data source may be in the trash: `notion-axi trash`"]);
  const { crdt_data: _, ...rest } = block;
  return { database: str(block.id), title: databaseTitle(block, sources.length === 1 ? first.record : undefined, first.name), block: rest, sources, source: first };
}

/** The database a word names: an id with or without dashes, any link (also of a view, a data source, a page that holds one), or a title. */
export async function locate(text: string, options: { fresh?: boolean; source?: string | undefined } = {}): Promise<Place> {
  const ref = parseRef(text);
  const key = ref ? `${ref.id}${ref.view ?? ""}` : same(text);
  const held = options.fresh || forceFresh ? undefined : kept().places[key]?.place;
  if (held) usedKept = true;
  const place = held ?? (await read(ref ?? (await resolve(text, "database")), text));
  if (!held) keep((all) => void (all.places[key] = { at: Date.now(), place }));
  return options.source === undefined ? place : { ...place, source: pickSource(place, options.source) };
}

function pickSource(place: Place, wanted: string): Source {
  const id = parseRef(wanted)?.id;
  return place.sources.find((one) => (id ? one.id === id : same(one.name) === same(wanted))) ?? usage(`'${place.title}' has no data source '${wanted}'`, place.sources.map((one) => `${short(one.id)}  ${one.name}`));
}

/** The data source of rows named by id: from what was printed a moment ago, else from the rows themselves. */
export async function sourceOfRows(ids: string[]): Promise<Map<string, Source>> {
  const known = forceFresh ? {} : kept().rows;
  const missing = ids.filter((id) => !known[id]);
  const parents = new Map(ids.filter((id) => known[id]).map((id) => [id, (known[id] as { source: string }).source]));
  if (parents.size) usedKept = true;
  if (missing.length) {
    const blocks = await readRecords(missing.map((id) => ({ table: "block", id })));
    blocks.forEach((block, i) => {
      const id = missing[i] as string;
      if (!block) fail("NOT_FOUND", `no row has the id ${short(id)}, or this account cannot open it`);
      if (isDatabase(block)) usage(`${short(id)} is a database, not a row`, [`To change many rows of it: \`notion-axi db set ${short(id)} --where "<filter>" "<property>=<value>"\`, or \`--all\` for every one`]);
      if (block.parent_table !== "collection") usage(`${short(id)} is a page outside of a database: it has no properties but its title`, [`Run \`notion-axi page set ${short(id)} --title "<title>"\``]);
      parents.set(id, str(block.parent_id));
    });
  }
  const sources = new Map(await Promise.all([...new Set(parents.values())].map(async (id) => [id, (await locate(id)).source] as const)));
  return new Map(ids.map((id) => [id, sources.get(parents.get(id) as string) as Source]));
}

/**
 * Somebody may have changed the properties since they were read. When a command that worked with kept ones is refused, or does not find
 * a name in them, they are read again and it runs once more: nothing was written then, because the site takes a change as a whole or not.
 */
export function withFreshSchema(command: Command): Command {
  return {
    spec: command.spec,
    run: async (parsed: Parsed) => {
      usedKept = false;
      try {
        return await command.run(parsed);
      } catch (error) {
        const stale = isAxiError(error) && usedKept && /^(VALIDATION_ERROR|NOT_FOUND|NOTION_ERROR)$/.test(error.code) && !("fields" in error && dict(error.fields).outcome === "partial");
        if (!stale) throw error;
        forget();
        return command.run(parsed);
      }
    },
  };
}

// ---- properties by name ----

export function property(source: Source, name: string): Property {
  const wanted = same(name.replace(/^"(.*)"$/s, "$1"));
  return (
    source.properties.find((one) => one.name === name) ??
    source.properties.find((one) => same(one.name) === wanted || one.id === name) ??
    (wanted === "title" ? source.properties.find((one) => one.type === "title") : undefined) ??
    usage(`no property of '${source.name}' is called '${name}'`, [`The properties are: ${source.properties.map((one) => `${one.name} (${one.type})`).join(", ")}`])
  );
}
export const titleProperty = (source: Source): Property => source.properties.find((one) => one.type === "title") as Property;
export const typeMap = (source: Source): Record<string, string> => Object.fromEntries(source.properties.map((one) => [one.name, one.type]));

/** The text of a formula: its record holds references where the page shows `prop("Name")`. */
export function formulaText(raw: Dict): string {
  const code = list(at(raw, "formula2.code"));
  return code.map((piece) => {
    const [text, marks] = list(piece);
    if (text !== "‣") return str(text);
    const [kind, value] = list(list(marks)[0]);
    return kind === "fpp" ? `prop("${str(at(value, "name"))}")` : kind === "u" ? `user("${short(str(value))}")` : kind === "p" ? `page("${short(str(value))}")` : `[${str(kind)}]`;
  }).join("");
}
export const formulaType = (raw: Dict): string => str(at(raw, "formula2.result_type.type"), "text");

/** What a property is beyond its name and type, in the words `--add` takes. */
export function detailOf(one: Property, source: Source, names: Map<string, string> = new Map()): string {
  const parts: string[] = [];
  if (one.options) {
    const color = (option: Option): string => (option.color === "default" ? "" : `=${option.color}`);
    parts.push(one.groups ? one.groups.map((group) => `${group}: ${(one.options ?? []).filter((option) => option.group === group).map((option) => option.name + color(option)).join(", ") || "-"}`).join("; ") : one.options.map((option) => option.name + color(option)).join(", ") || "no options yet");
  }
  if (one.raw.number_format && one.raw.number_format !== "number") parts.push(str(one.raw.number_format));
  if (one.type === "formula") parts.push(`${formulaText(one.raw)} -> ${formulaType(one.raw)}`);
  if (one.type === "relation") {
    const to = str(one.raw.collection_id, str(at(one.raw, "collection_pointer.id")));
    parts.push(`to ${to === source.id ? "itself" : `${names.get(to) ?? ""} ${short(to)}`.trim()}${one.raw.property && one.raw.version ? ", two-way" : ""}${one.raw.limit ? `, at most ${str(one.raw.limit)}` : ""}`);
  }
  if (one.type === "rollup") {
    const over = source.properties.find((entry) => entry.id === one.raw.relation_property);
    parts.push(`${str(one.raw.aggregation, "show_original")} of ${names.get(`${str(over?.raw.collection_id)}/${str(one.raw.target_property)}`) ?? (one.raw.target_property === "title" ? "the title" : uuidless(str(one.raw.target_property)))} over ${over?.name ?? str(one.raw.relation_property)}`);
  }
  if (one.raw.prefix) parts.push(`prefix ${str(one.raw.prefix)}`);
  if (one.description) parts.push(`"${one.description}"`);
  return parts.join("; ");
}
const uuidless = (id: string): string => `property ${id}`;
export { uuid };
