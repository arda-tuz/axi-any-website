import { readFile } from "node:fs/promises";
import { at as pick, defineWrite, dict, dicts, fail, flagBool, flagList, flagString, plural, str, usage, type Command, type Dict, type State, type WriteStep } from "axi-site-kit";
import { link, parseRef, short } from "../../ids.ts";
import { plain, readRecords, titleOf, transaction, type Change } from "../../records.ts";
import { toolAnswer } from "../../tools.ts";
import { currentWorkspace } from "../../workspace.ts";
import { resolve } from "../../target.ts";
import { api } from "./api.ts";
import { asJson, BIN, coverValue, DATABASE, iconText, iconValue, pieces, place, SOURCE, targetText } from "./common.ts";
import { changedOptions } from "./options.ts";
import { databaseTitle, detailOf, forget, locate, property, same, type Source } from "./place.ts";
import { splitNames } from "./filter.ts";
import { config, later, PROPERTY_HELP, shown, splitOutside, wanted, type Wanted } from "./schema.ts";

const text = (value: string): Dict[] => pieces(value);
const fromFile = async (given: string): Promise<string> => (given.startsWith("@") ? readFile(given.slice(1), "utf8").catch(() => fail("IO_ERROR", `could not read ${given.slice(1)}`)) : given);

const LOOK = [
  { name: "description", type: "string", value: "<text>", desc: "What stands below the title; empty clears it" },
  { name: "icon", type: "string", value: "<emoji|url|name_color|none>", desc: "Its icon: 🚀, rocket_blue or a picture's address" },
  { name: "cover", type: "string", value: "<url|none>", desc: "Its cover" },
] as const;

/** The state of a database as `db edit` and its relatives show it. */
const lookOf = (block: Dict, source: Dict | undefined): State => ({
  title: databaseTitle(block, dicts(pick(block, "format.collection_pointers")).length > 1 ? undefined : source, plain(source?.name) || "Untitled"),
  ...(source?.name ? { data_source: plain(source.name) } : {}),
  description: plain(source?.description) || "(none)",
  icon: iconText(source) || iconText(block) || "(none)",
  cover: str(pick(source, "cover"), str(pick(block, "format.page_cover"))) || "(none)",
  shown_as: block.type === "collection_view" ? "inline" : "a full page",
  locked: pick(block, "format.block_locked") === true ? "yes" : "no",
  in: str(block.parent_id) ? short(str(block.parent_id)) : "",
  in_trash: block.alive === false ? "yes" : "no",
});
const readLook = async (database: string, source: string): Promise<State> => {
  const [block, collection] = await readRecords([{ table: "block", id: database }, { table: "collection", id: source }]);
  return lookOf(block ?? fail("NOT_FOUND", "the database is gone"), collection);
};

/** The parts of a row's page from top to bottom, and what stands beside the text. */
async function layoutOf(source: Source): Promise<string> {
  const [record] = await readRecords([{ table: "collection", id: source.id }]);
  const id = str(pick(record, "format.layout_pointer.id"));
  const [layout] = id ? await readRecords([{ table: "layout", id }]) : [];
  const parts = (key: string): string => dicts(pick(layout, `modules.${key}`)).map((one) => {
    const pinned = (Array.isArray(one.propertyIds) ? one.propertyIds : []).map((entry) => source.properties.find((candidate) => candidate.id === entry)?.name ?? str(entry));
    return `${str(one.type).replace("titleWithIcon", "title").replace("editor", "text")}${pinned.length ? ` (${pinned.join(", ")})` : ""}`;
  }).join(", ");
  return layout ? [parts("page_layout_schema"), parts("page_info_layout_schema")].filter(Boolean).join(" | beside: ") : "the usual one";
}

// ---- make one ----

const isSql = (given: string): boolean => /^\s*create\s+table\b/i.test(given);
export const create: Command = defineWrite(api, {
  spec: {
    path: "db create",
    summary: "Make a database with its properties",
    positionals: [{ name: "title", desc: "Its title", required: true }],
    flags: [
      { name: "parent", type: "string", value: "<page>", desc: "The page it goes on (default: private in the workspace)" },
      { name: "property", short: "p", type: "repeat", value: "<name:type(...)>", desc: "A property; repeat for more (default: a title called Name)" },
      { name: "schema", type: "string", value: "<sql|@file>", desc: "All properties at once: the short form with ; or new lines between, or CREATE TABLE" },
      { name: "type", type: "string", value: "tasks|projects|skills", choices: ["tasks", "projects", "skills"], desc: "One of Notion's own kinds, with its properties" },
      ...LOOK,
      { name: "inline", type: "boolean", desc: "Shown in its page, not as a page of its own" },
    ],
    needs: ["parent"],
    notes: PROPERTY_HELP,
    examples: [`${BIN} db create "Tasks" --parent "Work" --property "Name:title" --property "Status:status(Open, Doing, Done)" --property "Due:date" --property "Project:relation(Projects, two-way Tasks)"`, `${BIN} db create "Tasks" --parent "Work" --type tasks`],
  },
  noDiff: "a new database has no state before it",
  plan: async (parsed) => {
    const title = parsed.positionals[0] as string;
    const parent = flagString(parsed, "parent") ? await resolve(flagString(parsed, "parent") as string, "page") : undefined;
    const schema = flagString(parsed, "schema") === undefined ? "" : (await fromFile(flagString(parsed, "schema") as string)).trim();
    const type = flagString(parsed, "type");
    const sql = isSql(schema);
    const props = [...flagList(parsed, "property"), ...(sql ? [] : splitOutside(schema, ";\n"))].map(wanted);
    if (type && (props.length || sql)) usage("--type brings its own properties", [`Make it first, then add yours: \`${BIN} db property <database> --add "<name>:<type>"\``]);
    if (props.filter((one) => one.type === "title").length > 1) usage("a database has one title property only");
    const all = props.some((one) => one.type === "title") || sql || type ? props : [{ name: "Name", type: "title", inner: "" } as Wanted, ...props];
    const buttons = all.filter((one) => one.type === "button");
    if (buttons.length) usage("a button comes after the database", [`\`${BIN} db property <database> --add "${buttons[0]?.name}:button"\``]);
    const description = flagString(parsed, "description");
    const icon = flagString(parsed, "icon");
    const cover = flagString(parsed, "cover");
    const inline = flagBool(parsed, "inline");
    const look = { ...(description === undefined ? {} : { description: text(description) }), ...(icon === undefined ? {} : { icon: iconValue(icon) }), ...(cover === undefined ? {} : { cover: coverValue(cover) }) };
    const steps: WriteStep[] = [];
    // The id of the database and of its data source, from the answer of the first step.
    const ids = (answers: unknown[]): { database: string; source: string } => {
      const first = answers[0];
      if (dict(first).object) return idsOf(first);
      const said = str(toolAnswer(first).result, str(toolAnswer(first).text));
      return { database: parseRef(/<database url="([^"]+)"/.exec(said)?.[1] ?? "")?.id ?? "", source: /collection:\/\/([0-9a-f-]{36})/.exec(said)?.[1] ?? "" };
    };
    const place_ = parent ? { type: "page_id", page_id: parent.id } : { type: "workspace", workspace: true };
    if (sql) {
      steps.push({ says: `make the database '${title}'`, operation: "mcp-create-database", input: { body: { title, ...(parent ? { parent: { page_id: parent.id } } : {}), schema, ...(inline ? { is_inline: true } : {}), ...(description ? { description } : {}) } } });
      if (icon !== undefined || cover !== undefined) {
        const { description: _, ...rest } = look as Dict;
        steps.push({ says: "set its icon and cover", operation: "rest-database-update", input: { path: { id: "(the id of the new database)" }, body: rest }, from: (answers) => ({ path: { id: ids(answers).database }, body: rest }) });
      }
    } else {
      const now = all.filter((one) => !later(one));
      const properties = Object.fromEntries(await Promise.all(now.map(async (one) => [one.name, await config(one)] as const)));
      steps.push({ says: `make the database '${title}'`, operation: "rest-database-create", input: { body: { parent: place_, title: text(title), ...look, ...(inline ? { is_inline: true } : {}), ...(type ? { database_type: type } : { initial_data_source: { properties } }) } } });
      for (const wave of [all.filter((one) => later(one) && one.type === "relation"), all.filter((one) => one.type === "rollup")]) {
        if (!wave.length) continue;
        const configs = Object.fromEntries(await Promise.all(wave.map(async (one) => [one.name, await config(one)] as const)));
        const body = (source: string): Dict => ({ properties: Object.fromEntries(Object.entries(configs).map(([name, one]) => [name, one.relation ? { relation: { ...dict(one.relation), data_source_id: source } } : one])) });
        steps.push({ says: `add ${wave.map((one) => `'${one.name}'`).join(", ")}`, operation: "rest-source-update", input: { path: { id: "(the id of its data source)" }, body: body("(the id of its data source)") }, from: (answers) => ({ path: { id: ids(answers).source }, body: body(ids(answers).source) }) });
      }
    }
    const first = steps[0] as WriteStep;
    const plan = { target: parent ? `page${parent.title ? ` '${parent.title}'` : ""} ${link(parent.id)}` : "the workspace, private", effect: `a new database '${title}'${type ? ` of ${type}` : all.length ? ` with ${all.map(shown).join(", ")}` : ""}`, done: `made the database '${title}'`, whole: true };
    const state = (one: { database: string; source: string }): State => ({ id: short(one.database), data_source: short(one.source), page: link(one.database), title, ...(all.length ? { properties: all.map((entry) => `${entry.name} (${entry.type})`).join(", ") } : {}) });
    if (steps.length === 1) return { ...plan, operation: first.operation, input: first.input, after: (answer) => state(ids([answer])) };
    // The last step answers with the data source or the database: both name the other.
    return { ...plan, steps, after: (answer) => state(idsOf(answer)) };
  },
});
/** A data source names its database, and a database its data sources. */
const idsOf = (answer: unknown): { database: string; source: string } => {
  const one = dict(answer);
  return one.object === "database" ? { database: str(one.id), source: str(pick(dicts(one.data_sources)[0], "id")) } : { database: str(pick(one, "parent.database_id")), source: str(one.id) };
};

// ---- change the database itself ----

export const edit: Command = defineWrite(api, {
  spec: {
    path: "db edit",
    summary: "Change title, description, icon, cover, place, lock or page layout of a database",
    positionals: [DATABASE],
    flags: [
      { name: "title", type: "string", value: "<text>", desc: "Its new title" },
      ...LOOK,
      { name: "inline", type: "string", value: "yes|no", choices: ["yes", "no"], desc: "Shown in its page, or as a page of its own" },
      { name: "lock", type: "string", value: "yes|no", choices: ["yes", "no"], desc: "Locked: nobody changes views and properties by accident" },
      { name: "to", type: "string", value: "<page|workspace>", desc: "Move it to another page" },
      { name: "source-title", type: "string", value: "yes|no", choices: ["yes", "no"], desc: "Show the title of the data source above its views" },
      { name: "layout", type: "string", value: "<json|@file|default>", desc: "How the pages of its rows look: `notion-axi raw guide database-page-layouts` has the form" },
      { name: "pin", type: "string", value: "<names>", desc: "The properties below the title of a row's page, and the rest beside the text (a short way to a --layout)" },
      SOURCE,
    ],
    examples: [`${BIN} db edit Tasks --title "Work" --icon 🗂 --lock yes`, `${BIN} db edit Tasks --pin "Status, Due"`],
  },
  plan: async (parsed) => {
    const at = await place(parsed);
    const given = (name: string): string | undefined => flagString(parsed, name);
    const body: Dict = {};
    const sets: State = {};
    const title = given("title");
    if (title !== undefined) Object.assign(body, { title: text(title) }), (sets.title = title || "Untitled");
    const description = given("description");
    if (description !== undefined) Object.assign(body, { description: text(description) }), (sets.description = description || "(none)");
    const icon = given("icon");
    if (icon !== undefined) body.icon = iconValue(icon);
    const cover = given("cover");
    const picture = cover === undefined ? undefined : coverValue(cover);
    if (picture) body.cover = picture;
    if (cover !== undefined) sets.cover = picture ? cover : "(none)";
    const inline = given("inline");
    if (inline) Object.assign(body, { is_inline: inline === "yes" }), (sets.shown_as = inline === "yes" ? "inline" : "a full page");
    const lock = given("lock");
    if (lock) Object.assign(body, { is_locked: lock === "yes" }), (sets.locked = lock);
    if (given("source-title")) body.show_data_source_title = given("source-title") === "yes";
    const to = given("to");
    if (to !== undefined) {
      const page = to === "workspace" ? undefined : await resolve(to, "page");
      body.parent = page ? { type: "page_id", page_id: page.id } : { type: "workspace", workspace: true };
      sets.in = short(page?.id ?? (await currentWorkspace()).id);
    }
    let layout: Dict | undefined;
    const pin = given("pin");
    if (given("layout") !== undefined) layout = given("layout") === "default" ? { main: [{ type: "title" }, { type: "properties" }, { type: "discussions" }, { type: "editor" }] } : asJson(await fromFile(given("layout") as string), "--layout");
    else if (pin !== undefined) layout = { main: [{ type: "title", pinnedProperties: splitNames(pin, at.source).map((name) => property(at.source, name).name) }, { type: "editor" }, { type: "discussions" }], sidebar: [{ type: "properties" }] };
    const steps: WriteStep[] = [];
    if (Object.keys(body).length) steps.push({ says: `change ${Object.keys(body).join(", ")}`, operation: "rest-database-update", input: { path: { id: at.database }, body } });
    // The official API can set a cover but not take it away.
    if (picture === null) steps.push({ says: "take the cover away", operation: "transact", input: { body: await transaction([{ table: "collection", id: at.source.id, path: ["cover"], command: "set", args: null }, { table: "block", id: at.database, path: ["format"], command: "update", args: { page_cover: null } }]) } });
    if (layout) steps.push({ says: "set the page layout", operation: "mcp-update-source", input: { body: { data_source_id: at.source.id, page_layout: layout } } });
    if (!steps.length) usage("nothing to change", ["Say what: --title, --description, --icon, --cover, --inline, --lock, --to, --source-title, --layout or --pin"]);
    const only = steps[0] as WriteStep;
    return {
      target: targetText(at),
      effect: [...Object.entries(sets).map(([key, value]) => `${key} becomes '${value}'`), ...(icon === undefined ? [] : [`icon becomes ${icon || "none"}`]), ...(body.show_data_source_title === undefined ? [] : [`the title of the data source is ${body.show_data_source_title ? "shown" : "hidden"}`]), ...(layout ? ["a new layout for the pages of its rows"] : [])].join("; "),
      ...(steps.length === 1 ? { operation: only.operation, input: only.input } : { steps }),
      done: `changed '${at.title}'`,
      sets,
      whole: false,
      ...(layout ? { first: { ...(await readLook(at.database, at.source.id)), row_page: await layoutOf(at.source) } } : {}),
      read: async () => {
        forget();
        return { ...(await readLook(at.database, at.source.id)), ...(layout ? { row_page: await layoutOf(at.source) } : {}) };
      },
      check: `${BIN} db get ${short(at.database)} --rows 0`,
    };
  },
});

// ---- properties ----

/** What the named properties are now, for "before" and "after". */
async function describe(source: Source, names: string[]): Promise<State> {
  const ones = names.map((name) => source.properties.find((entry) => same(entry.name) === same(name)));
  // The prefix of an id is the one thing that the page's record of the data source does not hold.
  const official = ones.some((one) => one?.type === "unique_id") ? dict(dict(await api.call("rest-source-now", { path: { id: source.id } })).properties) : {};
  return Object.fromEntries(names.map((name, i) => {
    const one = ones[i];
    const prefix = one ? str(pick(official[one.name], "unique_id.prefix")) : "";
    return [name, one ? [one.type, detailOf(one, source), prefix && `prefix ${prefix}`].filter(Boolean).join(": ") : "(none)"];
  }));
}
/** Name and rest of `<property><mark>rest`, where the name may hold the mark itself. */
const splitName = (given: string, source: Source, marks: RegExp): { name: string; mark: string; rest: string } => {
  const known = source.properties.map((one) => one.name).filter((name) => same(given.slice(0, name.length)) === same(name) && marks.test(given.slice(name.length))).sort((a, b) => b.length - a.length)[0];
  const after = known === undefined ? given : given.slice(known.length);
  const found = marks.exec(after) ?? new RegExp(marks.source.replace(/^\^/, "")).exec(given);
  if (!found) return usage(`'${given}' names no property and what to do with it`);
  return known === undefined ? { name: given.slice(0, found.index).trim(), mark: (found[1] as string).trim(), rest: given.slice(found.index + found[0].length).trim() } : { name: known, mark: (found[1] as string).trim(), rest: after.slice(found[0].length).trim() };
};

export const propertyCommand: Command = defineWrite(api, {
  spec: {
    path: "db property",
    summary: "Add, rename, retype, describe, order or remove properties, and change their options",
    positionals: [DATABASE],
    flags: [
      { name: "add", type: "repeat", value: "<name:type(...)>", desc: "A new property" },
      { name: "rename", type: "repeat", value: "<old=new>", desc: "A new name" },
      { name: "type", type: "repeat", value: "<name:type(...)>", desc: "Another type, formula, number format, relation or rollup for a property" },
      { name: "options", type: "repeat", value: "<name+=option=color>", desc: '"Status+=Waiting=yellow", "Status+=In progress: Waiting", "Tags-=old", "Tags=a, b=red" (exactly these), "Tags: old -> new" (rename, rows keep it)' },
      { name: "describe", type: "repeat", value: "<name=text>", desc: "What a property is for" },
      { name: "order", type: "string", value: "<names>", desc: "These first, in this order, on the page of a row" },
      { name: "remove", type: "repeat", value: "<name>", desc: "Delete a property with all its values" },
      { name: "ddl", type: "string", value: "<sql>", desc: 'Statements in SQL instead: ADD COLUMN "Tags" MULTI_SELECT(\'a\', \'b\'); DROP COLUMN "Old"' },
      SOURCE,
    ],
    notes: [...PROPERTY_HELP, "Everything given goes in one command: first --ddl, --remove, --rename, --type and --add, then options, descriptions and order, which take the new names"],
    examples: [`${BIN} db property Tasks --add "Effort:select(S, M, L)" --rename "Due=Deadline"`, `${BIN} db property Tasks --options "Status+=In progress: Blocked=red"`],
  },
  plan: async (parsed) => {
    const at = await place(parsed);
    const source = at.source;
    const steps: WriteStep[] = [];
    const touched = new Set<string>();
    const says: string[] = [];
    const ddl = flagString(parsed, "ddl");
    if (ddl) {
      steps.push({ says: `run ${ddl}`, operation: "mcp-update-source", input: { body: { data_source_id: source.id, statements: ddl } } });
      says.push(ddl);
      for (const found of ddl.matchAll(/COLUMN\s+"([^"]+)"(?:\s+TO\s+"([^"]+)")?/gi)) touched.add((found[2] ?? found[1]) as string);
    }
    const properties: Dict = {};
    const renamed = new Map<string, string>();
    for (const name of flagList(parsed, "remove")) {
      const one = property(source, name);
      properties[one.name] = null;
      touched.add(one.name);
      says.push(`'${one.name}' goes, with its values`);
    }
    for (const given of flagList(parsed, "rename")) {
      const { name, rest } = splitName(given, source, /^\s*(=|->)\s*/);
      const one = property(source, name);
      properties[one.name] = { name: rest || usage(`the new name of '${name}' is missing`) };
      renamed.set(one.name, rest);
      touched.add(one.name).add(rest);
      says.push(`'${one.name}' becomes '${rest}'`);
    }
    const waves: Dict[] = [];
    for (const given of flagList(parsed, "type")) {
      const one = wanted(given);
      const old = property(source, one.name);
      properties[old.name] = { ...dict(properties[old.name]), ...(await config({ ...one, name: old.name }, source)) };
      touched.add(renamed.get(old.name) ?? old.name);
      says.push(`'${old.name}' becomes ${one.type}${one.inner ? ` (${one.inner})` : ""}`);
    }
    const added = flagList(parsed, "add").map(wanted);
    const twice = added.find((one) => source.properties.some((entry) => same(entry.name) === same(one.name) && properties[entry.name] === undefined));
    if (twice) usage(`'${source.name}' has a property '${twice.name}' already`, [`Change it with --type "${twice.name}:${twice.type}" or --options`]);
    const buttons = added.filter((one) => one.type === "button");
    const fresh = added.filter((one) => one.type !== "button");
    const newRelations = fresh.filter((one) => one.type === "relation").map((one) => same(one.name));
    for (const one of fresh) {
      const made = await config(one, source);
      touched.add(one.name);
      // A rollup over a relation of the same command has to wait for it.
      if (one.type === "rollup" && newRelations.includes(same(splitOutside(one.inner, ",")[0] ?? ""))) waves.push({ [one.name]: made });
      else properties[one.name] = made;
    }
    if (added.length) says.push(`new: ${added.map(shown).join(", ")}`);
    for (const wave of [...(Object.keys(properties).length ? [properties] : []), ...(waves.length ? [Object.assign({}, ...waves) as Dict] : [])]) steps.push({ says: `change ${Object.keys(wave).map((name) => `'${name}'`).join(", ")}`, operation: "rest-source-update", input: { path: { id: source.id }, body: { properties: wave } } });

    // The rest goes to the page's record of the data source, in one transaction.
    const changes: Change[] = [];
    const schema = (path: string[], args: Dict): Change => ({ table: "collection", id: source.id, path: ["schema", ...path], command: "updateCollectionPropertySchema", args: { primitiveOp: { command: "update", args } } });
    const original = (name: string): ReturnType<typeof property> => property(source, [...renamed].find(([, now]) => same(now) === same(name))?.[0] ?? name);
    const held = new Map<string, Dict>();
    for (const given of flagList(parsed, "options")) {
      const arrow = given.includes("->");
      const { name, mark, rest } = splitName(given, { ...source, properties: [...source.properties, ...[...renamed].map(([old, now]) => ({ ...property(source, old), name: now }))] }, arrow ? /^\s*(:)\s*/ : /^\s*(\+=|-=|=)\s*/);
      const one = original(name);
      const grouped = one.groups && !arrow ? /^([^:,]+):\s*(.*)$/s.exec(rest) : null;
      const now = held.get(one.id) ?? one.raw;
      const next = changedOptions(one, now, arrow ? "->" : (mark as "=" | "+=" | "-="), grouped ? (grouped[2] as string) : rest, grouped?.[1]?.trim());
      held.set(one.id, { ...now, ...next });
      touched.add(renamed.get(one.name) ?? one.name);
      says.push(`options of '${one.name}': ${arrow ? rest : `${mark} ${rest}`}`);
    }
    for (const [id, one] of held) changes.push(schema([id], { options: one.options, ...(one.groups ? { groups: one.groups } : {}) }));
    for (const given of flagList(parsed, "describe")) {
      const { name, rest } = splitName(given, source, /^\s*(=)\s*/);
      const one = original(name);
      changes.push(schema([one.id], { description: rest }));
      touched.add(renamed.get(one.name) ?? one.name);
      says.push(`'${one.name}' is described as '${rest}'`);
    }
    const order = flagString(parsed, "order");
    if (order !== undefined) {
      const first = splitNames(order, source).map((name) => original(name).id);
      const now = dicts(pick(source.record, "format.collection_page_properties"));
      const all = [...now.map((one) => str(one.property)), ...source.properties.map((one) => one.id)].filter((id, i, ids) => ids.indexOf(id) === i && id !== "title" && !first.includes(id) && source.properties.some((one) => one.id === id && properties[one.name] !== null));
      const visible = (id: string): boolean => now.find((one) => one.property === id)?.visible !== false;
      changes.push({ table: "collection", id: source.id, path: ["format"], command: "update", args: { collection_page_properties: [...first.filter((id) => id !== "title"), ...all].map((id) => ({ property: id, visible: visible(id) })) } });
      says.push(`first on a row's page: ${order}`);
    }
    const buttonIds = buttons.map((one) => ({ one, id: Math.random().toString(36).slice(2, 6).padEnd(4, "x") }));
    for (const { one, id } of buttonIds) {
      changes.push(schema([], { [id]: { name: one.name, type: "button" } }));
      touched.add(one.name);
    }
    if (changes.length) steps.push({ says: "change options, descriptions, order and buttons", operation: "transact", input: { body: await transaction(changes) } });
    const spaceId = str(at.block.space_id, str(source.record.space_id));
    for (const { one, id } of buttonIds) steps.push({ says: `give the button '${one.name}' its automation`, operation: "automation-button", input: { body: { collectionId: source.id, propertyId: id, spaceId } } });
    if (!steps.length) usage("nothing to change", ["Say what: --add, --rename, --type, --options, --describe, --order, --remove or --ddl"]);
    const only = steps[0] as WriteStep;
    const names = [...touched];
    return {
      target: targetText(at),
      effect: says.join("; "),
      ...(steps.length === 1 ? { operation: only.operation, input: only.input } : { steps }),
      done: `changed ${plural(names.length || 1, "property", "properties")} of '${source.name}'`,
      whole: true,
      first: { ...(await describe(source, names)), ...(order === undefined ? {} : { order: orderOf(source) }) },
      read: async () => {
        forget();
        const now = (await locate(source.id, { fresh: true })).source;
        return { ...(await describe(now, names)), ...(order === undefined ? {} : { order: orderOf(now) }) };
      },
      check: `${BIN} db get ${short(at.database)} --rows 0`,
      ...(buttons.length ? { help: [`What a button does: \`${BIN} db automation ${short(at.database)} "${buttons[0]?.name}" --do "set <property>=<value>"\``] } : {}),
    };
  },
});
const orderOf = (source: Source): string => dicts(pick(source.record, "format.collection_page_properties")).flatMap((one) => source.properties.find((entry) => entry.id === one.property)?.name ?? []).slice(0, 12).join(", ") || "(none set)";

// ---- data sources of a database ----

export const sourceCommand: Command = defineWrite(api, {
  spec: {
    path: "db source",
    summary: "Data sources of a database: add one, show one of another database, rename, move, remove",
    positionals: [DATABASE],
    flags: [
      { name: "add", type: "string", value: "<title>", desc: "A new data source in this database" },
      { name: "property", short: "p", type: "repeat", value: "<name:type(...)>", desc: "Its properties, with --add" },
      { name: "link", type: "string", value: "<database>", desc: "Show the data of another database here, in a new view" },
      { name: "rename", type: "string", value: "<title>", desc: "A new title for the data source" },
      { name: "icon", type: "string", value: "<emoji|url|name_color|none>", desc: "Its icon" },
      { name: "to", type: "string", value: "<database>", desc: "Move the data source to another database" },
      { name: "remove", type: "boolean", desc: "Move the data source to the trash, with its rows" },
      SOURCE,
    ],
    notes: ["--rename, --icon, --to and --remove act on the data source that --source names (default: the first)", ...PROPERTY_HELP],
    examples: [`${BIN} db source Tasks --add "Archive" --property "Name:title"`, `${BIN} db source Tasks --source Archive --to "Old things"`],
  },
  plan: async (parsed) => {
    const at = await place(parsed);
    const given = (name: string): string | undefined => flagString(parsed, name);
    const chosen = ["add", "link", "to"].filter((name) => given(name) !== undefined).concat(flagBool(parsed, "remove") ? ["remove"] : []);
    const changesIt = given("rename") !== undefined || given("icon") !== undefined;
    if (chosen.length > 1) usage(`one at a time: --${chosen.join(" or --")}`);
    const now = async (): Promise<State> => {
      forget();
      const [block] = await readRecords([{ table: "block", id: at.database }]);
      const ids = dicts(pick(block, "format.collection_pointers")).map((one) => str(one.id));
      const records = await readRecords((ids.length ? ids : [str(block?.collection_id)]).map((id) => ({ table: "collection", id })));
      return { data_sources: records.filter((one) => one && one.alive !== false).map((one) => `${iconText(one)} ${plain(one?.name) || "Untitled"}`.trim()).join(", ") };
    };
    const base = { target: targetText(at), whole: true, read: now, check: `${BIN} db get ${short(at.database)} --rows 0`, first: { data_sources: at.sources.map((one) => `${iconText(one.record)} ${one.name}`.trim()).join(", ") } };
    const own = `the data source '${at.source.name}'`;
    if (given("add") !== undefined) {
      const props = flagList(parsed, "property").map(wanted);
      const all = props.some((one) => one.type === "title") ? props : [{ name: "Name", type: "title", inner: "" }, ...props];
      const icon = given("icon");
      return { ...base, effect: `a new data source '${given("add")}' with ${all.map(shown).join(", ")}`, operation: "rest-source-create", input: { body: { parent: { type: "database_id", database_id: at.database }, title: text(given("add") as string), properties: Object.fromEntries(await Promise.all(all.map(async (one) => [one.name, await config(one)] as const))), ...(icon === undefined ? {} : { icon: iconValue(icon) }) } }, done: `added the data source '${given("add")}'` };
    }
    if (given("link") !== undefined) {
      const other = (await locate(given("link") as string)).source;
      return { ...base, effect: `a view of '${other.name}' in this database`, operation: "mcp-create-view", input: { body: { database_id: at.database, data_source_id: other.id, name: other.name, type: "table" } }, done: `'${other.name}' shows here too`, read: undefined as never, first: undefined as never, after: (answer) => ({ view: short(/view:\/\/([0-9a-f-]{36})/.exec(str(toolAnswer(answer).result))?.[1] ?? "") || "made", shows: other.name }) };
    }
    if (given("to") !== undefined) {
      const other = await locate(given("to") as string);
      return { ...base, effect: `${own} moves to '${other.title}'`, operation: "rest-source-update", input: { path: { id: at.source.id }, body: { parent: { type: "database_id", database_id: other.database } } }, done: `moved ${own} to '${other.title}'` };
    }
    if (flagBool(parsed, "remove")) return { ...base, effect: `${own} goes to the trash`, operation: "rest-source-update", input: { path: { id: at.source.id }, body: { in_trash: true } }, done: `moved ${own} to the trash`, help: [`Back again: \`${BIN} db restore ${short(at.source.id)}\``] };
    if (!changesIt) usage("nothing to change", ["Say what: --add, --link, --rename, --icon, --to or --remove"]);
    const title = given("rename");
    const icon = given("icon");
    return { ...base, effect: [...(title === undefined ? [] : [`${own} becomes '${title}'`]), ...(icon === undefined ? [] : [`its icon becomes ${icon}`])].join("; "), operation: "rest-source-update", input: { path: { id: at.source.id }, body: { ...(title === undefined ? {} : { title: text(title) }), ...(icon === undefined ? {} : { icon: iconValue(icon) }) } }, done: `changed ${own}` };
  },
});

// ---- whole databases: trash, back, gone, copy ----

const MANY = { ...DATABASE, variadic: true };
interface Named {
  table: "block" | "collection";
  id: string;
  title: string;
}
/** Databases and data sources by id, link or title; what is in the trash is found by its id only. */
async function namedOnes(given: string[]): Promise<Named[]> {
  return Promise.all(
    given.map(async (one) => {
      const ref = parseRef(one) ?? (await resolve(one, "database"));
      const [block, collection] = await readRecords([{ table: "block", id: ref.id }, { table: "collection", id: ref.id }]);
      if (collection) return { table: "collection" as const, id: ref.id, title: plain(collection.name) || "Untitled" };
      if (!block) return fail("NOT_FOUND", `there is no database ${one}, or it is gone for good`);
      if (!/^collection_view/.test(str(block.type))) return usage(`'${titleOf(block)}' is a ${str(block.type)}, not a database`, [`For pages and rows: \`${BIN} page delete ${short(ref.id)}\``]);
      const pointers = dicts(pick(block, "format.collection_pointers"));
      const [source] = await readRecords([{ table: "collection", id: str(pick(block, "format.collection_pointer.id"), str(block.collection_id, str(pointers[0]?.id))) }]);
      return { table: "block" as const, id: ref.id, title: databaseTitle(block, pointers.length > 1 ? undefined : source, plain(source?.name) || "Untitled") };
    }),
  );
}
const aliveOf = async (ones: Named[]): Promise<State> => {
  forget();
  const records = await readRecords(ones.map(({ table, id }) => ({ table, id })));
  return Object.fromEntries(ones.map((one, i) => [`${one.title} ${short(one.id)}`, !records[i] ? "gone for good" : records[i]?.alive === false ? "in the trash" : "there"]));
};
const stateFor = (ones: Named[], state: string): State => Object.fromEntries(ones.map((one) => [`${one.title} ${short(one.id)}`, state]));
const said = (ones: Named[]): string => ones.map((one) => `${one.table === "collection" ? "data source" : "database"} '${one.title}' ${one.table === "block" ? link(one.id) : short(one.id)}`).join(", ");
const steps_ = (steps: WriteStep[]): { operation: string; input: WriteStep["input"] } | { steps: WriteStep[] } => (steps.length === 1 ? { operation: (steps[0] as WriteStep).operation, input: (steps[0] as WriteStep).input } : { steps });

export const remove: Command = defineWrite(api, {
  spec: { path: "db delete", summary: "Move databases or data sources to the trash", positionals: [MANY], examples: [`${BIN} db delete Tasks "Old projects"`] },
  plan: async (parsed) => {
    const ones = await namedOnes(parsed.positionals);
    const blocks = ones.filter((one) => one.table === "block");
    const steps: WriteStep[] = [];
    for (let i = 0; i < blocks.length; i += 20) steps.push({ says: `move ${said(blocks.slice(i, i + 20))} to the trash`, operation: "mcp-delete-databases", input: { body: { database_ids: blocks.slice(i, i + 20).map((one) => one.id), user_confirmed: true } } });
    for (const one of ones) if (one.table === "collection") steps.push({ says: `move ${said([one])} to the trash`, operation: "rest-source-update", input: { path: { id: one.id }, body: { in_trash: true } } });
    return { target: said(ones), effect: "into the trash, with all rows", ...steps_(steps), done: `moved ${plural(ones.length, "database")} to the trash`, sets: stateFor(ones, "in the trash"), read: () => aliveOf(ones), help: [`Back again: \`${BIN} db restore ${ones.map((one) => short(one.id)).join(" ")}\``] };
  },
});

export const restore: Command = defineWrite(api, {
  spec: { path: "db restore", summary: "Bring databases or data sources back from the trash", positionals: [{ ...MANY, desc: "Its id or link, as `notion-axi trash` lists it" }], examples: [`${BIN} db restore 4403...`] },
  plan: async (parsed) => {
    const [ones, space] = await Promise.all([namedOnes(parsed.positionals), currentWorkspace()]);
    return { target: said(ones), effect: "out of the trash, to where it was", ...steps_(ones.map((one) => ({ says: `restore ${said([one])}`, operation: "db-restore", input: { body: { pointer: { table: one.table, id: one.id, spaceId: space.id } } } }))), done: `restored ${plural(ones.length, "database")}`, sets: stateFor(ones, "there"), read: () => aliveOf(ones), check: `${BIN} db get ${short((ones[0] as Named).id)}` };
  },
});

export const purge: Command = defineWrite(api, {
  spec: { path: "db purge", summary: "Delete databases or data sources for good, in the trash or not", positionals: [MANY], notes: ["Nothing brings them back"], examples: [`${BIN} db purge 4403...`] },
  plan: async (parsed) => {
    const [ones, space] = await Promise.all([namedOnes(parsed.positionals), currentWorkspace()]);
    return { target: said(ones), effect: "gone for good, with all rows", operation: "db-purge", input: { body: { records: ones.map(({ table, id }) => ({ table, id, spaceId: space.id })), permanentlyDelete: true } }, done: `deleted ${plural(ones.length, "database")} for good`, sets: stateFor(ones, "gone for good"), read: () => aliveOf(ones) };
  },
});

export const duplicate: Command = defineWrite(api, {
  spec: { path: "db duplicate", summary: "Copy a database with its rows and views, beside it", positionals: [DATABASE], flags: [{ name: "title", type: "string", value: "<text>", desc: "The title of the copy" }], examples: [`${BIN} db duplicate Tasks --title "Tasks, copy"`] },
  noDiff: "a copy has no state before it",
  plan: async (parsed) => {
    const at = await place(parsed);
    const title = flagString(parsed, "title");
    let copy = "";
    const idOf = (answer: unknown): string => (copy = str(toolAnswer(answer).page_id, parseRef(str(toolAnswer(answer).page_url))?.id ?? copy));
    const first: WriteStep = { says: `copy '${at.title}'`, operation: "mcp-db-duplicate", input: { body: { page_id: at.database } } };
    const base = { target: targetText(at), effect: `a copy${title ? ` called '${title}'` : ""}`, done: `copied '${at.title}'`, whole: true, help: ["Notion fills the copy a moment later: its rows can still be on their way"] };
    if (!title) return { ...base, operation: first.operation, input: first.input, after: (answer) => ({ id: short(idOf(answer)), page: link(copy) }) };
    return { ...base, steps: [first, { says: `call it '${title}'`, operation: "rest-database-update", input: { path: { id: "(the id of the copy)" }, body: { title: text(title) } }, from: (answers) => ({ path: { id: idOf(answers[0]) }, body: { title: text(title) } }) }], after: () => ({ id: short(copy), page: link(copy), title }) };
  },
});

// ---- what a database can do beyond a table ----

const KINDS: Record<string, { uri: string; block: string; fields: Record<string, { uri: string; type: string }> }> = {
  tasks: { uri: "notion://tasks_collection", block: "notion://tasks_block", fields: { status: { uri: "notion://tasks/status_property", type: "status" }, assignee: { uri: "notion://tasks/assign_property", type: "people" }, due: { uri: "notion://tasks/due_date_property", type: "date" } } },
};

export const features: Command = defineWrite(api, {
  spec: {
    path: "db features",
    summary: "Turn a database into a task database, or sub-items and dependencies on and off",
    positionals: [DATABASE],
    flags: [
      { name: "sub-items", type: "string", value: "on|off|<relation>", desc: "Rows inside rows; `on` makes the two properties, or name the relation that holds the sub-items" },
      { name: "dependencies", type: "string", value: "on|off|<relation>", desc: "Rows that block each other; or name the relation that says what a row blocks" },
      { name: "tasks", type: "string", value: "on|off", choices: ["on", "off"], desc: "A task database: its rows show in everybody's My tasks" },
      { name: "status", type: "string", value: "<property>", desc: "For --tasks: the status property (default: the first one)" },
      { name: "assignee", type: "string", value: "<property>", desc: "For --tasks: the people property (default: the first one)" },
      { name: "due", type: "string", value: "<property>", desc: "For --tasks: the date property (default: the first one)" },
      SOURCE,
    ],
    examples: [`${BIN} db features Tasks --sub-items on --dependencies on`, `${BIN} db features Tasks --tasks on --due Deadline`],
  },
  plan: async (parsed) => {
    const at = await place(parsed);
    const { source } = at;
    const steps: WriteStep[] = [];
    const says: string[] = [];
    const relations = (now: Source, key: string): string => now.properties.find((one) => one.id === dict(now.record.format)[key])?.name ?? "off";
    const state = (now: Source): State => ({ sub_items: relations(now, "subitem_property"), dependencies: relations(now, "collection_default_arrows_by"), tasks: dict(now.record.format).app_config_uri === KINDS.tasks?.uri ? "on" : "off" });
    const format: Dict = {};
    const wantedPairs: Array<{ key: string; one: string; other: string }> = [];
    for (const { flag, key, one, other } of [
      { flag: "sub-items", key: "subitem_property", one: "Parent item", other: "Sub-item" },
      { flag: "dependencies", key: "collection_default_arrows_by", one: "Blocked by", other: "Blocking" },
    ]) {
      const given = flagString(parsed, flag);
      if (given === undefined) continue;
      says.push(`${flag} ${given}`);
      if (given === "off") format[key] = null;
      else if (given !== "on") {
        const found = property(source, given);
        if (found.type !== "relation" || (found.raw.collection_id ?? pick(found.raw, "collection_pointer.id")) !== source.id) usage(`'${found.name}' is no relation of the database to itself`);
        format[key] = found.id;
      } else {
        const there = source.properties.find((entry) => entry.type === "relation" && same(entry.name) === same(other));
        if (there) format[key] = there.id;
        else wantedPairs.push({ key, one, other });
      }
    }
    if (wantedPairs.length) steps.push({ says: `add ${wantedPairs.map((pair) => `'${pair.one}' and '${pair.other}'`).join(", ")}`, operation: "rest-source-update", input: { path: { id: source.id }, body: { properties: Object.fromEntries(wantedPairs.map((pair) => [pair.one, { relation: { data_source_id: source.id, dual_property: { synced_property_name: pair.other } } }])) } } });
    const changes: Change[] = [];
    const tasks = flagString(parsed, "tasks");
    if (tasks) {
      says.push(`task database ${tasks}`);
      const kind = KINDS.tasks as (typeof KINDS)[string];
      const map = tasks === "off" ? null : Object.fromEntries(Object.entries(kind.fields).map(([name, field]) => {
        const given = flagString(parsed, name);
        const one = given ? property(source, given) : source.properties.find((entry) => entry.type === field.type);
        if (!one || one.type !== field.type) return usage(one ? `'${one.name}' is a ${one.type}, not a ${field.type}` : `a task database needs a ${field.type} property for --${name}`, [`Add one: \`${BIN} db property ${short(at.database)} --add "${name === "due" ? "Due" : name === "status" ? "Status" : "Assignee"}:${field.type}"\``]);
        return [field.uri, one.id];
      }));
      Object.assign(format, { app_config_uri: tasks === "off" ? null : kind.uri, app_uri_map: map });
      const { randomUUID } = await import("node:crypto");
      changes.push({ table: "block", id: at.database, path: ["format"], command: "update", args: tasks === "off" ? { app_id: null, app_config_uri: null, app_uri_map: null } : { app_id: randomUUID(), app_config_uri: kind.block, app_uri_map: { [kind.uri]: source.id, [kind.block]: at.database } } });
    }
    if (!says.length) usage("nothing to change", ["Say what: --sub-items, --dependencies or --tasks"]);
    const body = async (more: Dict): Promise<Dict> => transaction([{ table: "collection", id: source.id, path: ["format"], command: "update", args: { ...format, ...more } }, ...changes]);
    const plain_ = await body(Object.fromEntries(wantedPairs.map((pair) => [pair.key, `(the id of '${pair.other}')`])));
    steps.push({
      says: "turn it on or off",
      operation: "transact",
      input: { body: plain_ },
      ...(wantedPairs.length
        ? {
            // The ids of the two new properties are in the answer of the step before, web-encoded.
            from: (answers) => {
              const made = dict(dict(answers[0]).properties);
              const ids = Object.fromEntries(wantedPairs.map((pair) => [pair.key, decodeURIComponent(str(dict(made[pair.other]).id))]));
              const copy = structuredClone(plain_);
              const operation = dicts(dicts(copy.transactions)[0]?.operations)[0] as Dict;
              operation.args = { ...dict(operation.args), ...ids };
              return { body: copy };
            },
          }
        : {}),
    });
    return {
      target: targetText(at),
      effect: says.join("; "),
      ...steps_(steps),
      done: `changed what '${source.name}' can do`,
      whole: true,
      first: state(source),
      read: async () => {
        forget();
        return state((await locate(source.id, { fresh: true })).source);
      },
      check: `${BIN} db get ${short(at.database)} --rows 0`,
    };
  },
});
