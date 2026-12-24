import { randomUUID } from "node:crypto";
import { asOf, at as pick, defineWrite, dict, dicts, empty, flagBool, flagList, flagString, head, list, moves, str, usage, type Command, type Dict, type State, type WriteStep, view } from "axi-site-kit";
import { parseRef, short } from "../../ids.ts";
import { plain, readRecords } from "../../records.ts";
import { valueText } from "../../props.ts";
import { api } from "./api.ts";
import { address, asJson, BIN, DATABASE, place, SOURCE, targetText } from "./common.ts";
import { pageFilter, where } from "./filter.ts";
import { recurrenceOf, repeatText, REPEAT_HELP } from "./repeat.ts";
import { forget, locate, same, sourceOf, type Place, type Source } from "./place.ts";
import { splitOutside } from "./schema.ts";
import { assignments, rowValues } from "./values.ts";

/** The page that set an automation off, or on which its button was pressed. The keys stand in this order: the site compares the text. */
const THIS_PAGE = JSON.stringify({ global: "button_page", source: "global" });

interface Automation {
  id: string;
  name: string;
  record: Dict;
  actions: Dict[];
  /** The property of a button. */
  button?: string;
}
/** Data sources that rows are added to, by id, for the names in what an action does. */
const others = new Map<string, Source>();

async function automationsOf(source: Source, fresh = false): Promise<Automation[]> {
  const [record = {}] = fresh ? await readRecords([{ table: "collection", id: source.id }]) : [{ ...source.record, schema: Object.fromEntries(source.properties.map((one) => [one.id, one.raw])) }];
  const buttons = Object.values(dict(record.schema)).map(dict).filter((one) => one.type === "button" && one.automation_id);
  const ids = [...list(pick(record, "format.automation_ids")).map(String), ...buttons.map((one) => str(one.automation_id))];
  const records = await readRecords(ids.map((id) => ({ table: "automation", id })));
  const alive = records.filter((one): one is Dict => one !== undefined && one.alive !== false);
  const actionIds = alive.flatMap((one) => list(one.action_ids).map(String));
  const actions = await readRecords(actionIds.map((id) => ({ table: "automation_action", id })));
  const targets = [...new Set(actions.map((one) => str(pick(one, "config.collection.id"))))].filter((id) => id && id !== source.id && !others.has(id));
  (await readRecords(targets.map((id) => ({ table: "collection", id })))).forEach((one) => one && others.set(str(one.id), sourceOf(one)));
  return alive.map((one) => {
    const button = buttons.find((entry) => entry.automation_id === one.id);
    return { id: str(one.id), name: button ? str(button.name) : str(pick(one, "properties.name")), record: one, actions: list(one.action_ids).map((id) => actions[actionIds.indexOf(String(id))]).filter((entry): entry is Dict => entry !== undefined), ...(button ? { button: str(button.name) } : {}) };
  });
}

// ---- in words ----

/** The page calls a paused one "disabled". */
const said = (status: unknown): string => (status === "disabled" ? "paused" : str(status));
const kept = (state: string | undefined): string | undefined => (state === "paused" ? "disabled" : state);

const nameOf = (source: Source, id: string): string => source.properties.find((one) => one.id === id)?.name ?? id;
const conditionText = (source: Source, one: Dict): string => {
  const filter = dict(one.filter);
  const operator = str(filter.operator);
  const values = (Array.isArray(filter.value) ? filter.value : [filter.value]).map((entry) => (typeof entry === "object" && entry !== null ? str(dict(entry).value) : str(entry))).filter(Boolean).join(", ");
  return operator === "changes_to_any" ? `${nameOf(source, str(one.property))} is edited` : `${nameOf(source, str(one.property))} ${operator.replace(/^(status|enum|string|number|date|person|relation|checkbox)_/, "").replace(/_/g, " ")}${values ? ` ${values}` : ""}`;
};
export function triggerText(trigger: Dict, source: Source): string {
  if (trigger.type === "button") return "its button is pressed";
  if (trigger.type === "recurrence") return repeatText(dict(trigger.recurrence));
  const event = dict(trigger.event);
  const edited = dict(event.pagePropertiesEdited);
  const kind = str(edited.type);
  return [...(event.pagesAdded ? ["a row is added"] : []), ...(kind === "any" ? ["any property is edited"] : kind === "some" || kind === "all" ? [dicts(edited[kind]).map((one) => conditionText(source, one)).join(kind === "all" ? " and " : " or ")] : [])].join(" or ") || "never";
}
const setText = (config: Dict, source: Source | undefined): string =>
  list(config.properties).map((id) => {
    const change = dict(dict(config.values)[str(id)]);
    const value = dict(change.value);
    const mark = change.action === "append" ? "+=" : change.action === "remove" ? "-=" : "=";
    return `${source ? nameOf(source, str(id)) : str(id)}${mark}${value.type === "simple" ? plain(value.value) : value.type ? `<${str(value.type)}>` : ""}`;
  }).join("; ");
const actionText = (action: Dict, source: Source): string => {
  const config = dict(action.config);
  if (action.type === "update_pages") return `set ${setText(config, source)}${str(pick(config, "target.id")) === THIS_PAGE ? "" : " in other rows"}`;
  if (action.type === "create_page") {
    const to = str(pick(config, "collection.id"));
    const other = to === source.id ? source : others.get(to);
    return `add to ${to === source.id ? "this database" : other ? `'${other.name}'` : short(to)}: ${setText(config, other)}`;
  }
  return str(action.type).replace(/_/g, " ");
};

export const automations: Command = {
  spec: { path: "db automations", summary: "The automations and buttons of a database: when, what they do, on or off", positionals: [DATABASE], flags: [{ name: "raw", type: "boolean", desc: "Trigger and actions as the site keeps them, for --actions and --trigger" }, SOURCE], examples: [`${BIN} db automations Tasks`], screen: "list" },
  run: async (parsed) => {
    const at = await place(parsed);
    const all = await automationsOf(at.source, true);
    const id = short(at.database);
    return {
      ...head(view(`automations of '${at.source.name}'`), { page: address(at) }),
      count: all.length,
      automations: all.length ? all.map((one) => ({ id: short(one.id), name: one.name || "(no name)", state: said(one.record.status), when: triggerText(dict(one.record.trigger), at.source), do: one.actions.map((action) => actionText(action, at.source)).join("; then ") || "nothing yet", ...(flagBool(parsed, "raw") ? { trigger: one.record.trigger, actions: one.actions.map(({ type, config }) => ({ type, config })) } : {}) })) : empty("automation", "in this data source"),
      open: `${BIN} db automation ${short(at.database)} "<name>"`,
      as_of: asOf(),
      ...moves([{ action: "add one", command: `${BIN} db automation ${id} --add "<name>" --when "Status = Done" --do "set <property>=<value>"` }, ...(all.length ? [{ action: "pause one", command: `${BIN} db automation ${id} ${short((all[0] as Automation).id)} --state paused` }] : [])]),
    };
  },
};

// ---- from words ----

async function triggerOf(texts: string[], source: Source, spaceId: string): Promise<Dict> {
  const base = { id: randomUUID() };
  const [only = ""] = texts;
  if (texts.length === 1 && /^(every|daily|weekly|monthly|yearly|weekdays)\b/i.test(only)) return { ...base, type: "recurrence", recurrence: recurrenceOf(only) };
  let pagesAdded = false;
  let any = false;
  const conditions: Dict[] = [];
  let together: "some" | "all" = "some";
  for (const text of texts) {
    if (/^(a )?(row|page)?\s*(is\s+)?added$/i.test(text.trim())) pagesAdded = true;
    else if (/^(any( property)?|a row)?\s*(is\s+)?edited$/i.test(text.trim())) any = true;
    else {
      const edited = /^(.+?)\s+(is\s+)?(edited|changes)$/i.exec(text.trim());
      const names = edited ? splitOutside(edited[1] as string, ",") : [];
      if (edited) {
        for (const name of names) conditions.push({ property: (source.properties.find((one) => same(one.name) === same(name)) ?? usage(`no property of '${source.name}' is called '${name}'`, [`The properties are: ${source.properties.map((one) => one.name).join(", ")}`])).id, filter: { operator: "changes_to_any" } });
        continue;
      }
      const made = pageFilter(await where([text], source));
      const parts = dicts(made?.filters);
      if (!made || parts.some((one) => one.filters)) return usage(`'${text}' cannot set an automation off`, ['"added", "edited", "Status is edited", "Status = Done", conditions joined by all `and` or all `or`, or when it repeats', REPEAT_HELP]);
      if (made.operator === "and" && parts.length > 1) together = "all";
      conditions.push(...parts);
    }
  }
  return { ...base, type: "event", event: { source: { type: "collection", pointer: { table: "collection", id: source.id, spaceId } }, pagesAdded, pagePropertiesEdited: any ? { type: "any" } : conditions.length ? { type: together, [together]: conditions } : { type: "none" } } };
}

/** The value of a property as the page's rows hold it. */
export function pageValue(value: Dict): unknown[] {
  const [type = "", held] = Object.entries(value).find(([key]) => key !== "type") ?? [];
  const mark = (kind: string, id: unknown): unknown => ["‣", [[kind, id]]];
  const between = (all: unknown[]): unknown[] => all.flatMap((one, i) => (i ? [[","], one] : [one]));
  if (type === "people") return between(dicts(held).map((one) => mark("u", one.id)));
  if (type === "relation") return between(dicts(held).map((one) => mark("p", one.id)));
  if (type === "checkbox") return [[held ? "Yes" : "No"]];
  if (type === "multi_select") return [[dicts(held).map((one) => str(one.name)).join(",")]];
  if (type === "date") {
    const date = dict(held);
    if (!date.start) return [];
    const [day, time] = str(date.start).split("T");
    const [endDay, endTime] = str(date.end).split("T");
    return [mark("d", { type: `date${time ? "time" : ""}${endDay ? "range" : ""}`, start_date: day, ...(time ? { start_time: time.slice(0, 5), time_zone: str(date.time_zone, Intl.DateTimeFormat().resolvedOptions().timeZone) } : {}), ...(endDay ? { end_date: endDay, ...(endTime ? { end_time: endTime.slice(0, 5) } : {}) } : {}) })];
  }
  const text = type === "title" || type === "rich_text" ? dicts(held).map((piece) => str(pick(piece, "text.content"))).join("") : valueText({ type, ...value });
  return text ? [[text]] : [];
}

async function valuesOf(texts: string[], source: Source): Promise<Dict> {
  const given = assignments(texts, source);
  const values = await rowValues(given.map((one) => ({ ...one, how: "=" as const })));
  return {
    properties: given.map((one) => one.property.id),
    values: Object.fromEntries(given.map((one) => [one.property.id, { action: one.how === "+=" ? "append" : one.how === "-=" ? "remove" : "replace", value: { type: "simple", value: pageValue(values[one.property.name] as Dict) } }])),
  };
}

/** `set Status=Done; Done on=2026-01-01`, `add to Log: Name=Done`. */
async function actionOf(text: string, at: Place, spaceId: string): Promise<{ type: string; config: Dict }> {
  const set = /^set\s+([\s\S]+)$/i.exec(text.trim());
  if (set) return { type: "update_pages", config: { target: { type: "variable", id: THIS_PAGE }, ...(await valuesOf(splitOutside(set[1] as string, ";"), at.source)) } };
  const add = /^add\s+(?:a\s+row\s+)?to\s+(.+?):\s*([\s\S]+)$/i.exec(text.trim());
  if (add) {
    const to = /^(self|this|itself|this database)$/i.test(add[1] as string) ? at.source : (await locate((add[1] as string).replace(/^"(.*)"$/, "$1"))).source;
    others.set(to.id, to);
    return { type: "create_page", config: { collection: { table: "collection", id: to.id, spaceId }, ...(await valuesOf(splitOutside(add[2] as string, ";"), to)) } };
  }
  return usage(`'${text}' is nothing an automation does here`, ['"set <property>=<value>; <property>=<value>" changes the row, "add to <database>: <property>=<value>" adds one', "Everything else the page offers (mails, webhooks, Slack, variables): --actions with the JSON that `notion-axi db automations <database> --raw` prints"]);
}

const stateOf = (one: Automation | undefined, source: Source): State => (one ? { id: short(one.id), name: one.name || "(no name)", state: said(one.record.status), when: triggerText(dict(one.record.trigger), source), do: one.actions.map((action) => actionText(action, source)).join("; then ") || "nothing" } : { id: "", name: "(none)", state: "", when: "", do: "" });

export const automation: Command = defineWrite(api, {
  spec: {
    path: "db automation",
    summary: "Add, change, pause, copy or delete an automation, or say what a button does",
    positionals: [DATABASE, { name: "automation", desc: "Its name or id, or the name of a button property; not with --add", required: false }],
    flags: [
      { name: "add", type: "string", value: "<name>", desc: "A new automation, on at once" },
      { name: "when", type: "repeat", value: "<event>", desc: '"added", "edited", "Status is edited", "Status = Done", or "weekly on Mon at 09:00"; several: any of them' },
      { name: "do", type: "repeat", value: "<action>", desc: '"set Status=Done; Tags+=new" in the row, "add to <database>: Name=..." ; several happen in order' },
      { name: "actions", type: "string", value: "<json>", desc: "A list of actions as `db automations --raw` prints them, for what --do has no words for" },
      { name: "trigger", type: "string", value: "<json>", desc: "The trigger in the same form" },
      { name: "name", type: "string", value: "<text>", desc: "A new name" },
      { name: "state", type: "string", value: "active|paused", choices: ["active", "paused"], desc: "Turn it on or off" },
      { name: "copy", type: "string", value: "<name>", desc: "Another one like it, under this name" },
      { name: "delete", type: "boolean", desc: "Delete it" },
      SOURCE,
    ],
    notes: [REPEAT_HELP, "Which triggers and actions Notion accepts depends on the workspace's plan"],
    examples: [`${BIN} db automation Tasks --add "Stamp" --when "Status = Done" --do "set Tags+=finished"`, `${BIN} db automation Tasks Stamp --state paused`, `${BIN} db automation Tasks "Start" --do "set Status=Doing"`],
  },
  plan: async (parsed) => {
    const at = await place(parsed);
    const { source } = at;
    const given = (name: string): string | undefined => flagString(parsed, name);
    const all = await automationsOf(source, true);
    const named = parsed.positionals[1];
    const fresh = given("add");
    if ((fresh === undefined) === (named === undefined)) usage(fresh === undefined ? "name the automation, or --add one" : "--add makes a new one: name no other", all.map((one) => `${short(one.id)}  ${one.name}`));
    const spaceId = str(source.record.space_id, str(at.block.space_id));
    const wantedId = named === undefined ? undefined : parseRef(named)?.id;
    const hits = named === undefined ? [] : all.filter((one) => (wantedId ? one.id === wantedId : same(one.name) === same(named)));
    if (named !== undefined && hits.length !== 1) usage(hits.length ? `${hits.length} automations are called '${named}': name one by its id` : `'${source.name}' has no automation '${named}'`, all.map((one) => `${short(one.id)}  ${one.name}`));
    const old = hits[0];
    const whens = flagList(parsed, "when");
    const dos = flagList(parsed, "do");
    const trigger = given("trigger") ? { ...asJson(given("trigger") as string, "--trigger"), id: randomUUID() } : whens.length ? await triggerOf(whens, source, spaceId) : undefined;
    const rawActions: unknown = given("actions") ? asJson(given("actions") as string, "--actions") : undefined;
    const actions = rawActions ? dicts(Array.isArray(rawActions) ? rawActions : [rawActions]).map(({ type, config }) => ({ type: str(type), config: dict(config) })) : dos.length ? await Promise.all(dos.map((text) => actionOf(text, at, spaceId))) : undefined;
    const numbered = (list_: Array<{ type: string; config: Dict }>): Dict[] => list_.map((one) => ({ ...one, sourceActionId: randomUUID() }));
    let id = old?.id ?? "";
    const steps: WriteStep[] = [];
    const says: string[] = [];
    const enable = (one: Automation, state: string): WriteStep => ({ says: `${state === "paused" ? "pause" : "turn on"} '${one.name}'`, operation: "automation-enable", input: { body: { automationId: one.id, spaceId, enabled: state === "active" } } });
    const create = (name: string, when: Dict, what: Array<{ type: string; config: Dict }>, state: string): void => void steps.push({ says: `add the automation '${name}'`, operation: "automation-create", input: { body: { collectionId: source.id, spaceId, name, status: state, trigger: when, actions: numbered(what) } } });
    if (fresh !== undefined) {
      if (!trigger || !actions) usage("a new automation needs --when and --do", ['--when "Status = Done" --do "set Tags+=finished"']);
      create(fresh, trigger as Dict, actions as Array<{ type: string; config: Dict }>, kept(given("state")) ?? "active");
      says.push(`a new automation '${fresh}': when ${triggerText(trigger as Dict, source)}, ${(actions as Dict[]).map((one) => actionText(one, source)).join("; then ")}`);
    } else if (old) {
      if (given("copy") !== undefined) {
        create(given("copy") as string, { ...dict(old.record.trigger), id: randomUUID() }, old.actions.map((one) => ({ type: str(one.type), config: dict(one.config) })), str(old.record.status, "active"));
        says.push(`another one like it, called '${given("copy")}'`);
        id = "";
      }
      if (flagBool(parsed, "delete")) {
        steps.push({ says: `delete '${old.name}'`, operation: "automation-delete", input: { body: { automationId: old.id, spaceId } } });
        says.push("deleted");
      }
      if (trigger || actions || given("name") !== undefined) {
        if (old.button && (trigger || given("name") !== undefined)) usage(`'${old.name}' is a button: it has no other trigger, and its name is that of the property`, [`\`${BIN} db property ${short(at.database)} --rename "${old.name}=<new name>"\``]);
        if (old.button) {
          // A button has no draft that is saved as a whole: its actions come and go one by one.
          for (const one of old.actions) steps.push({ says: `take away: ${actionText(one, source)}`, operation: "automation-action-delete", input: { body: { actionId: str(one.id), spaceId } } });
          for (const one of actions ?? []) steps.push({ says: `add: ${actionText(one, source)}`, operation: "automation-action-add", input: { body: { action: one, automationId: old.id, spaceId } } });
          if (given("state")) steps.push(enable(old, given("state") as string));
        } else {
        // An action keeps its record when one of its kind stood at its place.
        const list_ = (actions ?? old.actions.map((one) => ({ type: str(one.type), config: dict(one.config) }))).map((one, i) => ({ actionId: old.actions[i]?.type === one.type ? str(old.actions[i]?.id) : randomUUID(), blocks: [], type: one.type, config: one.config }));
        steps.push({ says: `change '${old.name}'`, operation: "automation-save", input: { body: { automationId: old.id, spaceId, name: given("name") ?? old.name, status: kept(given("state")) ?? str(old.record.status, "active"), trigger: trigger ?? old.record.trigger, actions: list_ } } });
        }
        if (trigger) says.push(`when ${triggerText(trigger, source)}`);
        if (actions) says.push(actions.map((one) => actionText(one, source)).join("; then "));
        if (given("name") !== undefined) says.push(`called '${given("name")}'`);
        if (given("state")) says.push(given("state") as string);
      } else if (given("state")) {
        steps.push(enable(old, given("state") as string));
        says.push(given("state") as string);
      }
    }
    if (!steps.length) usage("nothing to change", ["Say what: --when, --do, --name, --state, --copy or --delete"]);
    const only = steps[0] as WriteStep;
    return {
      target: `${targetText(at)}${old ? `, ${old.button ? "button" : "automation"} '${old.name}'` : ""}`,
      effect: says.join("; "),
      ...(steps.length === 1 ? { operation: only.operation, input: only.input } : { steps }),
      done: fresh !== undefined ? `added the automation '${fresh}'` : given("copy") !== undefined ? `copied '${old?.name}'` : flagBool(parsed, "delete") ? `deleted the automation '${old?.name}'` : `changed '${old?.name}'`,
      whole: true,
      ...(old && id ? { first: stateOf(old, source) } : {}),
      read: async () => {
        forget();
        const now = await automationsOf(source, true);
        return stateOf(now.find((one) => (id ? one.id === id : !all.some((entry) => entry.id === one.id))), source);
      },
      check: `${BIN} db automations ${short(at.database)}`,
    };
  },
});
