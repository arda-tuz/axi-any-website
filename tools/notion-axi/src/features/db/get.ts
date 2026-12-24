import { asOf, at as pick, count, dict, dicts, empty, flagBool, flagInt, flagList, flagString, head, list, moves, noteRows, place as placeInList, str, truncate, fullHint, view, type Command, type Dict, type Output } from "axi-site-kit";
import { short } from "../../ids.ts";
import { plain, readRecords } from "../../records.ts";
import { site } from "../../site.ts";
import { api } from "./api.ts";
import { address, BIN, DATABASE, iconText, SOURCE } from "./common.ts";
import { columnsOf, countRows, rowOf, telling } from "./query.ts";
import { detailOf, locate, property, rememberRows, type Source } from "./place.ts";

/** The names of what relations and rollups point at, in one request. */
export async function relatedNames(source: Source): Promise<Map<string, string>> {
  const ids = [...new Set(source.properties.filter((one) => one.type === "relation").map((one) => str(one.raw.collection_id, str(pick(one.raw, "collection_pointer.id")))))].filter((id) => id && id !== source.id);
  const names = new Map<string, string>();
  const take = (id: string, record: Dict | undefined): void => {
    if (record) names.set(id, `'${plain(record.name) || "Untitled"}'`);
    for (const [key, one] of Object.entries(dict(record?.schema))) names.set(`${id}/${key}`, `'${str(dict(one).name)}'`);
  };
  take(source.id, { name: [[source.name]], schema: Object.fromEntries(source.properties.map((one) => [one.id, { name: one.name }])) });
  if (ids.length) (await readRecords(ids.map((id) => ({ table: "collection", id })))).forEach((record, i) => take(ids[i] as string, record));
  return names;
}

export const viewType = (record: Dict | undefined): string => str(record?.type).replace("form_editor", "form");

const FEATURES: Record<string, string> = { "notion://tasks_collection": "tasks", "notion://projects_collection": "projects", "notion://sprints_collection": "sprints", "notion://docs_collection": "docs", "notion://wiki_collection": "wiki", "notion://meetings_collection": "meetings", "notion://skills_collection": "skills" };

export const get: Command = {
  spec: {
    path: "db get",
    summary: "A database at a glance: data sources, properties with types and options, views, number of rows, the first rows",
    positionals: [DATABASE],
    flags: [
      { name: "rows", type: "int", value: "<n>", desc: "How many of the first rows to show (default 5; 0 for none)" },
      { name: "columns", short: "c", type: "repeat", value: "<names>", desc: "The columns of those rows" },
      { name: "property", type: "string", value: "<name>", desc: "One property only, with everything about it" },
      SOURCE,
      { name: "full", type: "boolean", desc: "Every option, and the whole description" },
    ],
    examples: [`${BIN} db Tasks`, `${BIN} db get https://app.notion.com/p/4403...?v=... --rows 0`],
    screen: "item",
  },
  run: async (parsed): Promise<Output> => {
    const source = flagString(parsed, "source");
    const at = await locate(parsed.positionals[0] as string, { fresh: true, ...(source ? { source } : {}) });
    const full = flagBool(parsed, "full");
    const id = short(at.database);
    const wanted = flagString(parsed, "property");
    const actions = (more: Array<{ action: string; command: string }> = []): Output =>
      moves([
        { action: "read rows", command: `${BIN} db query ${id} --where "<filter>" --columns "<names>"` },
        { action: "add a row", command: `${BIN} db add ${id} "<property>=<value>"` },
        { action: "change properties", command: `${BIN} db property ${id} --add "<name>:<type>"` },
        ...more,
      ]);
    if (wanted !== undefined) {
      const one = property(at.source, wanted);
      const names = await relatedNames(at.source);
      return { ...head(view(`property '${one.name}' of '${at.source.name}'`), { page: address(at) }), id: one.id, type: one.type, about: detailOf({ ...one, description: "" }, at.source, names), ...(one.description ? { description: one.description } : {}), ...(one.options ? { options: one.options } : {}), ...actions([{ action: "rows per value", command: `${BIN} db query ${id} --group-by "${one.name}"` }]) };
    }
    const most = Math.min(flagInt(parsed, "rows") ?? 5, 100);
    const chosen = flagList(parsed, "columns");
    const columns = chosen.length ? columnsOf(chosen, at.source) : telling(at.source);
    const viewIds = list(at.block.view_ids).map(String);
    const [rows, total, views, names] = await Promise.all([
      most ? api.call("rest-rows", { path: { id: at.source.id }, query: { filter_properties: columns.map((one) => one.id) }, body: { page_size: most } }).then((answer) => dicts(dict(answer).results)) : [],
      countRows(at),
      readRecords(viewIds.map((one) => ({ table: "collection_view", id: one }))),
      relatedNames(at.source),
    ]);
    rememberRows(rows.map((row) => str(row.id)), at.source.id);
    const record = at.source.record;
    const format = dict(record.format);
    const about = truncate(plain(record.description), full ? 1e6 : 400);
    const kinds = { inline: at.block.type === "collection_view", locked: pick(at.block, "format.block_locked") === true };
    const about_ = (text: string): string => (full ? text : truncate(text, 300).text);
    const properties = at.source.properties.map((one) => ({ name: one.name, type: one.type, about: about_(detailOf(one, at.source, names)) }));
    const table = rows.map((row) => rowOf(row, columns));
    const shown = view(`database '${at.title}'`);
    if (table.length) noteRows(shown, table, `${BIN} db query ${id}`);
    const templates = list(record.template_pages).length;
    const automations = list(format.automation_ids).length;
    const link = (key: string): string => at.source.properties.find((one) => one.id === format[key])?.name ?? "";
    return {
      ...head(shown, { page: address(at) }),
      ...placeInList(site, id),
      id,
      ...(iconText(record) ? { icon: iconText(record) } : {}),
      ...(about.text ? { description: about.text } : {}),
      in: at.block.parent_table === "space" ? "the workspace" : `${str(at.block.parent_table) === "block" ? "page" : str(at.block.parent_table)} ${short(str(at.block.parent_id))}`,
      shown_as: `${kinds.inline ? "inline in its page" : "a full page"}${kinds.locked ? ", locked" : ""}${at.block.alive === false ? ", in the trash" : ""}`,
      ...(FEATURES[str(format.app_config_uri)] ? { kind: `a database of ${FEATURES[str(format.app_config_uri)]}` } : {}),
      ...(at.sources.length > 1 || at.source.name !== at.title ? { data_sources: at.sources.map((one) => ({ id: short(one.id), name: one.name, properties: one.properties.length, below: one.id === at.source.id ? "described here" : `--source ${short(one.id)}` })) } : { data_source: short(at.source.id) }),
      properties,
      ...(link("subitem_property") ? { sub_items: `on, in '${link("subitem_property")}'` } : {}),
      ...(link("collection_default_arrows_by") ? { dependencies: `on, in '${link("collection_default_arrows_by")}'` } : {}),
      views: views.length ? views.map((one, i) => ({ id: short(viewIds[i] as string), name: str(one?.name), type: viewType(one) })) : empty("view", "in this database"),
      ...(templates ? { templates: `${templates}: \`${BIN} db templates ${id}\`` } : {}),
      ...(automations ? { automations: `${automations}: \`${BIN} db automations ${id}\`` } : {}),
      count: most && (total === undefined || total >= rows.length) ? count(rows.length, total, "row") : total === undefined ? "the number of rows is not known" : `${total} rows`,
      ...(most ? { rows: table.length ? table : empty("row", "in this data source") } : {}),
      as_of: asOf(),
      ...actions([{ action: "see its views", command: `${BIN} view ${id}` }, { action: "change the database itself", command: `${BIN} db edit ${id} --title "<title>"` }]),
      ...(about.truncated ? { help: [fullHint(`${BIN} db ${id} --full`, "description", about.total)] } : {}),
    };
  },
};
