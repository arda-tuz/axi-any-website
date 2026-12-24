import { asOf, defineWrite, dict, dicts, empty, flagBool, flagString, head, list, moves, plural, str, usage, view as named, type Command, type Dict, type Group, type Output, type State, type WriteStep } from "axi-site-kit";
import { link, short, uuid } from "../../ids.ts";
import { readRecords, transaction } from "../../records.ts";
import { resolve } from "../../target.ts";
import { toolAnswer } from "../../tools.ts";
import { DATABASE, place, SOURCE, targetText } from "../db/common.ts";
import { forget, sourceIn, type Place, type Source } from "../db/place.ts";
import { query as rows } from "../db/query.ts";
import { swap } from "../db/templates.ts";
import { api } from "./api.ts";
import { configureOf, restOf, SETTINGS, TYPES } from "./language.ts";
import { BIN, inWords, namedViews, readView, readViews, settingsText, viewAddress, viewsIn, type View } from "./read.ts";

const VIEW = [
  { name: "view", desc: "Its id or link (with ?v=); or the database, and then the name of the view", required: true },
  { name: "name", desc: "The name of the view, after its database", required: false },
];

const lineOf = (one: View): Dict => {
  const { name, type, filter, quick_filters, sort, group, icon } = inWords(one);
  return { id: one.id, name: `${icon && !/_/.test(icon) ? `${icon} ` : ""}${name}`, type, filter: [filter, quick_filters && `quick: ${quick_filters}`].filter(Boolean).join("; "), sort, group };
};
const cutNames = (names: string[]): string => names.join(", ");

const listed: Command = {
  spec: { path: "view list", summary: "The views of a database: type, filter, order, grouping", positionals: [DATABASE], examples: [`${BIN} view Tasks`], screen: "list" },
  run: async (parsed): Promise<Output> => {
    const at = await place(parsed);
    // A link to one view asks for that one.
    if (at.view) return show(at, await readView(at.view));
    const all = await readViews(at.database);
    const id = short(at.database);
    return {
      ...head(named(`views of '${at.title}'`), { page: link(at.database) }),
      count: all.length,
      views: all.length ? all.map(lineOf) : empty("view", "in this database"),
      open: `${BIN} view get <id>`,
      as_of: asOf(),
      ...moves([
        { action: "run one", command: `${BIN} view query <id>` },
        { action: "add one", command: `${BIN} view create ${id} --type board --name "<name>" --group-by "<property>"` },
        { action: "change one", command: `${BIN} view set <id> --where "<filter>" --sort "<property> desc"` },
      ]),
    };
  },
};

function show(at: Place, one: View): Output {
  const words = inWords(one);
  const settings = settingsText(words.settings);
  return {
    ...head(named(`view '${words.name}' of '${at.title}'`), { page: viewAddress(at, one.id) }),
    id: one.id,
    type: words.type,
    ...(words.icon ? { icon: words.icon } : {}),
    ...(words.source && (at.sources.length > 1 || !at.sources.some((source) => source.id === words.source)) ? { data_source: at.sources.find((source) => source.id === words.source)?.name ?? short(words.source) } : {}),
    filter: words.filter || "none",
    ...(words.quick_filters ? { quick_filters: words.quick_filters } : {}),
    sort: words.sort || "none",
    ...(words.group ? { group: words.group } : {}),
    ...(words.shows.length ? { shows: cutNames(words.shows) } : {}),
    ...(settings ? { settings } : {}),
    as_of: asOf(),
    ...moves([
      ...(words.type === "dashboard" ? [{ action: "add a widget", command: `${BIN} view create ${short(at.database)} --dashboard ${one.id} --type chart --chart number --total count` }] : [{ action: "run it", command: `${BIN} view query ${one.id}` }]),
      { action: "change it", command: `${BIN} view set ${one.id} --where "<filter>" --show "<names>"` },
      ...(words.type === "form" ? [{ action: "see its questions", command: `${BIN} db form ${short(at.database)} ${one.id}` }] : []),
    ]),
  };
}

const get: Command = {
  spec: { path: "view get", summary: "One view with all of its settings", positionals: VIEW, examples: [`${BIN} view get Tasks "By status"`], screen: "item" },
  run: async (parsed) => {
    const { at, ids } = await namedViews(parsed.positionals);
    return show(at, await readView(uuid(ids[0] as string)));
  },
};

/** What a change is compared in: the words `view get` uses. */
const stateOf = (one: View): State => {
  const words = inWords(one);
  return { id: one.id, name: words.name, type: words.type, icon: words.icon || "none", filter: words.filter || "none", quick_filters: words.quick_filters || "none", sort: words.sort || "none", group: words.group || "none", shows: cutNames(words.shows) || "everything", settings: settingsText(words.settings) || "none" };
};

const NEW = "(the id of the new view)";
/** The id in the answer of a request that made a view, whichever way made it. */
const madeId = (answer: unknown): string => {
  const own = dict(answer);
  if (own.object === "view") return str(own.id);
  const said = toolAnswer(answer);
  const text = str(said.result, str(said.text));
  return /view:\/\/([0-9a-f-]{36})/.exec(text)?.[1] ?? "";
};

const create: Command = defineWrite(api, {
  spec: {
    path: "view create",
    summary: "Add a view of any type to a database, to a page or to a dashboard",
    positionals: [DATABASE],
    flags: [
      { name: "type", type: "string", value: TYPES.join("|"), choices: TYPES, desc: "Its type (default: table)" },
      { name: "name", type: "string", value: "<text>", desc: "Its name (default: that of the type)" },
      { name: "on", type: "string", value: "<page>", desc: "Put it at the end of a page instead, as a linked view" },
      { name: "dashboard", type: "string", value: "<view>", desc: "Put it into a dashboard instead, as a widget" },
      { name: "no-title", type: "boolean", desc: "With --on: do not show the title of the data source above it" },
      ...SETTINGS,
      SOURCE,
    ],
    notes: ["A board, chart, calendar, timeline or map that is told no property takes the first that fits", "Whether charts, maps and dashboards can be made depends on the workspace's plan"],
    examples: [`${BIN} view create Tasks --type board --name "By status" --group-by Status --where "Owner = me" --sort "Due"`, `${BIN} view create Tasks --type chart --chart column --group-by Status --total sum:Hours`],
  },
  plan: async (parsed) => {
    const at = await place(parsed);
    const type = flagString(parsed, "type") ?? "table";
    const name = flagString(parsed, "name") ?? `${type[0]?.toUpperCase()}${type.slice(1)}`;
    const page = flagString(parsed, "on") ? await resolve(flagString(parsed, "on") as string, "page") : undefined;
    const dashboard = flagString(parsed, "dashboard") ? uuid((await namedViews(await wordsOf(flagString(parsed, "dashboard") as string, at))).ids[0] as string) : undefined;
    if (page && dashboard) usage("--on or --dashboard, not both");
    if (flagBool(parsed, "no-title") && !page) usage("--no-title goes with --on");
    const configure = configureOf(parsed, at.source, type, true);
    const rest = await restOf(parsed, at.source);
    const input = { body: { data_source_id: at.source.id, name, type, ...(page ? { parent_page_id: page.id, ...(flagBool(parsed, "no-title") ? { show_data_source_title: false } : {}) } : dashboard ? { dashboard_view_id: dashboard } : { database_id: at.database }), ...(configure ? { configure } : {}) } };
    const target = page ? `page ${link(page.id)}` : dashboard ? `dashboard ${viewAddress(at, dashboard)}` : targetText(at);
    let id = "";
    const plan = { target, effect: `a new ${type} '${name}'${configure ? `: ${configure}` : ""}${Object.keys(rest).length ? `; ${Object.keys(rest).join(", ")} as asked` : ""}`, done: `added the ${type} '${name}'`, whole: true };
    // The answer has the view as it is, but not that of a form.
    const after = (answer: unknown): State => {
      id ||= madeId(answer);
      const [one] = viewsIn(str(toolAnswer(answer).result, str(toolAnswer(answer).text)));
      const { icon: _, ...words } = one ? stateOf(one) : ({ id: short(id) || "made", name, type } as State);
      return { ...Object.fromEntries(Object.entries(words).filter(([, value]) => value !== "none" && value !== "everything")), ...(id && !page ? { page: viewAddress(at, id) } : {}) };
    };
    forget();
    // For a form the site says only that it is made: its id is the one that was not there before.
    const had = type === "form" && !page ? (await orderOf(at.database)).ids : undefined;
    const fresh = async (): Promise<string> => (id = (await orderOf(at.database)).ids.find((one) => !had?.includes(one)) ?? "");
    if (!Object.keys(rest).length) return { ...plan, operation: "mcp-create-view", input, ...(had ? { read: async (): Promise<State> => ((await fresh()) ? { id: short(id), name, type, page: viewAddress(at, id) } : {}) } : { after }) };
    if (had) usage("a form has no filter and no order");
    return {
      ...plan,
      steps: [
        { says: `make the ${type} '${name}'`, operation: "mcp-create-view", input },
        { says: `set its ${Object.keys(rest).join(", ").replace(/_/g, " ")}`, operation: "rest-view-update", input: { path: { id: NEW }, body: rest }, from: (answers) => ({ path: { id: (id = madeId(answers[0])) }, body: rest }) },
      ],
      // Before the request there is no view to read: --diff then shows everything as new.
      read: async (): Promise<State> => (id ? { ...stateOf(await readView(id)), page: viewAddress(at, id) } : {}),
    };
  },
});
/** A view named on its own by a flag: an id, a link, or a name in the database at hand. */
const wordsOf = async (text: string, at: Place): Promise<string[]> => (/[0-9a-f]{32}|[0-9a-f-]{36}/i.test(text) ? [text] : [short(at.database), text]);

const set: Command = defineWrite(api, {
  spec: {
    path: "view set",
    summary: "Change a view: name, filter, order, grouping, shown properties, layout",
    positionals: VIEW,
    flags: [{ name: "name", type: "string", value: "<text>", desc: "Its new name" }, ...SETTINGS],
    notes: ["--where, --quick, --sort and --group-by replace what is there; `none` takes it away", "Another type: `view create` with the same settings, then `view delete`"],
    examples: [`${BIN} view set Tasks "By status" --where "Owner = me" --show "Name, Due, Status"`, `${BIN} view set 4403... --sort none --configure "CLEAR FILTER"`],
  },
  plan: async (parsed) => {
    const { at, ids } = await namedViews(parsed.positionals);
    const id = uuid(ids[0] as string);
    const before = await readView(id);
    const words = inWords(before);
    const source: Source = words.source ? await sourceIn(at, words.source) : at.source;
    const configure = configureOf(parsed, source, words.type);
    const rest = await restOf(parsed, source);
    const name = flagString(parsed, "name");
    const steps: WriteStep[] = [];
    if (configure || (name !== undefined && !Object.keys(rest).length)) steps.push({ says: `set ${[...(name === undefined ? [] : [`the name '${name}'`]), ...(configure ? [configure] : [])].join(", ")}`, operation: "mcp-update-view", input: { body: { view_id: id, ...(name === undefined ? {} : { name }), ...(configure ? { configure } : {}) } } });
    else if (name !== undefined) rest.name = name;
    if (Object.keys(rest).length) steps.push({ says: `set ${Object.keys(rest).join(", ").replace(/_/g, " ")}`, operation: "rest-view-update", input: { path: { id }, body: rest } });
    if (!steps.length) usage("nothing to change", ["Say what: --name, --where, --sort, --group-by, --show, --hide, --icon ... or --configure"]);
    const only = steps[0] as WriteStep;
    return {
      target: `view '${words.name}' ${viewAddress(at, id)}`,
      effect: steps.map((step) => step.says).join("; "),
      ...(steps.length === 1 ? { operation: only.operation, input: only.input } : { steps }),
      done: `changed the view '${name ?? words.name}'`,
      ...(name === undefined ? {} : { sets: { name } }),
      whole: true,
      first: stateOf(before),
      read: async () => stateOf(await readView(id)),
      check: `${BIN} view get ${short(id)}`,
    };
  },
});

const orderOf = async (database: string): Promise<{ ids: string[]; names: string[] }> => {
  const [block] = await readRecords([{ table: "block", id: database }]);
  const ids = list(block?.view_ids).map(String);
  return { ids, names: (await readRecords(ids.map((id) => ({ table: "collection_view", id })))).map((one) => str(one?.name, "(no name)")) };
};

const order: Command = defineWrite(api, {
  spec: { path: "view order", summary: "Put views of a database first, in this order", positionals: [DATABASE, { name: "views", desc: "Names or ids; the others follow as they stand", required: true, variadic: true }], examples: [`${BIN} view order Tasks "By status" Calendar`] },
  plan: async (parsed) => {
    const at = await place(parsed);
    const { ids } = await namedViews([short(at.database), ...parsed.positionals.slice(1)]);
    const now = await orderOf(at.database);
    const wanted = [...new Set(ids.map(uuid))];
    const next = [...wanted, ...now.ids.filter((id) => !wanted.includes(id))];
    const text = next.map((id) => now.names[now.ids.indexOf(id)] ?? short(id)).join(", ");
    return {
      target: targetText(at),
      effect: `the views stand as ${text}`,
      operation: "transact",
      input: { body: await transaction([{ table: "block", id: at.database, path: ["view_ids"], command: "set", args: next }]) },
      done: "ordered the views",
      sets: { views: text },
      first: { views: now.names.join(", ") },
      read: async () => {
        forget();
        return { views: (await orderOf(at.database)).names.join(", ") };
      },
      check: `${BIN} view ${short(at.database)}`,
    };
  },
});

const duplicate: Command = defineWrite(api, {
  spec: { path: "view duplicate", summary: "Copy a view with its settings, next to it", positionals: VIEW, flags: [{ name: "as", type: "string", value: "<name>", desc: "The name of the copy (default: the same with (1))" }], examples: [`${BIN} view duplicate Tasks "By status" --as "Mine"`] },
  noDiff: "a copy has no state before it",
  plan: async (parsed) => {
    const { at, ids } = await namedViews(parsed.positionals);
    const id = uuid(ids[0] as string);
    const saved = dict(await api.call("rest-view", { path: { id } }));
    if (saved.type === "form") usage("a form cannot be copied: its questions belong to it alone", [`Make another: \`${BIN} view create ${short(at.database)} --type form --name "<name>"\``]);
    const name = flagString(parsed, "as") ?? `${str(saved.name)} (1)`;
    const have = ["filter", "sorts", "quick_filters", "configuration"].filter((key) => saved[key] !== null && saved[key] !== undefined && !(Array.isArray(saved[key]) && !(saved[key] as unknown[]).length) && Object.keys(dict(saved[key])).length + dicts(saved[key]).length > 0);
    const now = await orderOf(at.database);
    const next = now.ids.flatMap((one) => (one === id ? [one, NEW] : [one]));
    const body = await transaction([{ table: "block", id: at.database, path: ["view_ids"], command: "set", args: next }]);
    let made = "";
    forget();
    return {
      target: `view '${str(saved.name)}' ${viewAddress(at, id)}`,
      effect: `a copy called '${name}' next to it`,
      steps: [
        { says: `make '${name}'`, operation: "rest-view-create", input: { body: { database_id: at.database, data_source_id: str(saved.data_source_id), name, type: str(saved.type), ...Object.fromEntries(have.map((key) => [key, saved[key]])) } } },
        { says: "put it next to the first one", operation: "transact", input: { body }, from: (answers) => ({ body: swap(body, NEW, (made = madeId(answers[0]))) }) },
      ],
      done: `copied the view '${str(saved.name)}'`,
      whole: true,
      after: () => ({ id: short(made), name, page: viewAddress(at, made) }),
    };
  },
});

const remove: Command = defineWrite(api, {
  spec: { path: "view delete", summary: "Delete views; the rows stay", positionals: [{ name: "views", desc: "Ids or links; or the database, and then names of its views", required: true, variadic: true }], examples: [`${BIN} view delete Tasks "Old board"`] },
  plan: async (parsed) => {
    const { at, ids } = await namedViews(parsed.positionals);
    const wanted = [...new Set(ids.map(uuid))];
    const now = await orderOf(at.database);
    const nameOf = (id: string): string => now.names[now.ids.indexOf(id)] ?? short(id);
    const steps = wanted.map((id) => ({ says: `delete the view '${nameOf(id)}'`, operation: "rest-view-delete", input: { path: { id } } }));
    const only = steps[0] as WriteStep;
    return {
      target: `${targetText(at)}, ${wanted.map((id) => `view '${nameOf(id)}'`).join(", ")}`,
      effect: "deleted; the rows stay",
      ...(steps.length === 1 ? { operation: only.operation, input: only.input } : { steps }),
      done: `deleted ${plural(wanted.length, "view")}`,
      whole: true,
      first: { views: now.names.join(", ") },
      sets: { views: now.names.filter((_, i) => !wanted.includes(now.ids[i] as string)).join(", ") },
      read: async () => {
        forget();
        return { views: (await orderOf(at.database)).names.join(", ") };
      },
      check: `${BIN} view ${short(at.database)}`,
    };
  },
});

const LEFT_OUT = new Set(["sql", "param", "view"]);
const run: Command = {
  spec: {
    ...rows.spec,
    path: "view query",
    summary: "The rows a view shows: its filter, order and columns",
    positionals: VIEW,
    flags: (rows.spec.flags ?? []).filter((one) => !LEFT_OUT.has(one.name)),
    notes: ["Everything `db query` takes narrows or replaces what the view says: --where, --sort, --columns, --count, --group-by, --csv"],
    examples: [`${BIN} view query Tasks "By status"`, `${BIN} view query "https://app.notion.com/p/4403...?v=..." --all --csv rows.csv`],
  },
  run: async (parsed) => {
    const { at, ids } = await namedViews(parsed.positionals);
    return rows.run({ ...parsed, positionals: [short(at.database)], flags: { ...parsed.flags, view: short(ids[0] as string) } });
  },
};

const view: Group = {
  name: "view",
  summary: "Views of a database: tables, boards, calendars, charts, forms, dashboards",
  subcommands: { list: listed, get, create, set, order, duplicate, delete: remove, query: run },
  fallback: "list",
};
export default view;
