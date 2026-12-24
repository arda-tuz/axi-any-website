import { asOf, at as pick, defineWrite, dict, dicts, empty, flagBool, flagList, flagString, head, list, moves, str, usage, type Command, type Dict, type State, type WriteStep, view } from "axi-site-kit";
import { parseRef, short } from "../../ids.ts";
import { plain, readRecords, transaction, type Change } from "../../records.ts";
import { contentOf } from "../../target.ts";
import { toolAnswer } from "../../tools.ts";
import { currentWorkspace } from "../../workspace.ts";
import { api } from "./api.ts";
import { address, BIN, DATABASE, iconText, iconValue, place, SOURCE, targetText } from "./common.ts";
import { recurrenceOf, repeatText, REPEAT_HELP } from "./repeat.ts";
import { forget, same, titleProperty, type Source } from "./place.ts";
import { assignments, rowValues } from "./values.ts";

interface Template {
  id: string;
  name: string;
  block: Dict;
  isDefault: boolean;
  automation?: string;
  repeats: string;
}

/** The templates of a data source with what makes them repeat: two requests, the second only when one repeats. */
async function templatesIn(source: Source, fresh = false): Promise<Template[]> {
  const [record = source.record] = fresh ? await readRecords([{ table: "collection", id: source.id }]) : [];
  const ids = list(record.template_pages).map(String);
  const preset = str(pick(record, "format.collection_default_template.template_page_id"));
  const blocks = await readRecords(ids.map((id) => ({ table: "block", id })));
  const alive = ids.flatMap((id, i) => (blocks[i] && blocks[i]?.alive !== false ? [{ id, block: blocks[i] as Dict }] : []));
  const automations = alive.map((one) => str(pick(one.block, "format.automation_id")));
  const wanted = automations.filter(Boolean);
  const records = wanted.length ? await readRecords(wanted.map((id) => ({ table: "automation", id }))) : [];
  return alive.map(({ id, block }, i) => {
    const automation = records[wanted.indexOf(automations[i] as string)];
    const recurrence = dict(pick(automation, "trigger.recurrence"));
    return { id, block, name: plain(pick(block, "properties.title")) || "Untitled", isDefault: id === preset, ...(automations[i] && automation && automation.alive !== false ? { automation: automations[i] as string } : {}), repeats: recurrence.frequency && automation?.alive !== false ? `${repeatText(recurrence)}${automation?.status === "active" ? "" : `, ${str(automation?.status)}`}` : "" };
  });
}

export const templates: Command = {
  spec: { path: "db templates", summary: "The templates of a database: which is the default, and which make a row by themselves", positionals: [DATABASE], flags: [SOURCE], examples: [`${BIN} db templates Tasks`], screen: "list" },
  run: async (parsed) => {
    const at = await place(parsed);
    const all = await templatesIn(at.source, true);
    const id = short(at.database);
    return {
      ...head(view(`templates of '${at.source.name}'`), { page: address(at) }),
      count: all.length,
      templates: all.length ? all.map((one) => ({ id: short(one.id), name: `${iconText(one.block)} ${one.name}`.trim(), default: one.isDefault ? "yes" : "", repeats: one.repeats })) : empty("template", "in this data source"),
      open: `${BIN} page <id>`,
      as_of: asOf(),
      ...moves([
        { action: "add one", command: `${BIN} db template ${id} --add "<title>" --file <markdown file>` },
        ...(all.length ? [{ action: "start a row from one", command: `${BIN} db add ${id} --template "${all[0]?.name}" "<property>=<value>"` }, { action: "make one repeat", command: `${BIN} db template ${id} "${all[0]?.name}" --repeat "weekly on Mon at 09:00"` }, { action: "read or change its content", command: `${BIN} page ${short((all[0] as Template).id)}` }] : []),
      ]),
    };
  },
};

function find(all: Template[], given: string, source: Source): Template {
  const id = parseRef(given)?.id;
  const hits = all.filter((one) => (id ? one.id === id : same(one.name) === same(given)));
  return hits.length === 1 ? (hits[0] as Template) : usage(hits.length ? `${hits.length} templates are called '${given}': name one by its id` : `'${source.name}' has no template '${given}'`, all.map((one) => `${short(one.id)}  ${one.name}`));
}

export const template: Command = defineWrite(api, {
  spec: {
    path: "db template",
    summary: "Add a template, make one the default, let one repeat, or delete it",
    positionals: [DATABASE, { name: "template", desc: "Its name or id, for everything but --add", required: false }],
    flags: [
      { name: "add", type: "string", value: "<title>", desc: "A new template" },
      { name: "set", type: "repeat", value: "<property=value>", desc: "Values the new template gives" },
      { name: "file", type: "string", value: "<path|->", desc: "Content of the new template as Markdown" },
      { name: "text", type: "string", value: "<markdown>", desc: "The same, short enough for the command line" },
      { name: "icon", type: "string", value: "<emoji|url|name_color>", desc: "Its icon" },
      { name: "default", type: "string", value: "yes|no", choices: ["yes", "no"], desc: "New rows start from it" },
      { name: "repeat", type: "string", value: "<when|off>", desc: '"weekly on Mon at 09:00" makes a row from it by itself; off stops that' },
      { name: "delete", type: "boolean", desc: "Move it to the trash" },
      SOURCE,
    ],
    notes: [REPEAT_HELP, "Name, properties and content of a template change like those of a page: `notion-axi page edit <id>`, `notion-axi db set <id>`"],
    examples: [`${BIN} db template Tasks --add "Weekly report" --file report.md --repeat "weekly on Fri at 16:00"`, `${BIN} db template Tasks "Weekly report" --default yes`],
  },
  plan: async (parsed) => {
    const at = await place(parsed);
    const { source } = at;
    const title = flagString(parsed, "add");
    const named = parsed.positionals[1];
    const repeat = flagString(parsed, "repeat");
    const preset = flagString(parsed, "default");
    const [all, space, content] = await Promise.all([templatesIn(source, true), currentWorkspace(), contentOf(parsed)]);
    if ((title === undefined) === (named === undefined)) usage(title === undefined ? "name the template, or --add one" : "--add makes a new template: name no other", all.map((one) => `${short(one.id)}  ${one.name}`));
    const old = named === undefined ? undefined : find(all, named, source);
    const label = title ?? (old as Template).name;
    if (old && (content !== undefined || flagList(parsed, "set").length || flagString(parsed, "icon") !== undefined)) usage("a template that is there changes like a page", [`\`${BIN} db set ${short(old.id)} "<property>=<value>"\``, `\`${BIN} page append ${short(old.id)} --file <markdown file>\``]);
    const steps: WriteStep[] = [];
    const says: string[] = [];
    let id = old?.id ?? "";
    const made = (answers: unknown[]): string => (id ||= str(dicts(toolAnswer(answers[0]).pages)[0]?.id));
    const idOr = (text: string): string => id || text;
    if (title !== undefined) {
      says.push(`a new template '${title}'`);
      steps.push({ says: `add the template '${title}'`, operation: "mcp-create-rows", input: { body: { parent: { type: "data_source_id", data_source_id: source.id }, pages: [{ as_template: true, properties: { [titleProperty(source).name]: title }, ...(content === undefined ? {} : { content }) }] } } });
      const values = await rowValues(assignments(flagList(parsed, "set"), source));
      const icon = flagString(parsed, "icon");
      const body = { ...(Object.keys(values).length ? { properties: values } : {}), ...(icon === undefined ? {} : { icon: iconValue(icon) }) };
      if (Object.keys(body).length) steps.push({ says: "set its properties and icon", operation: "rest-page-update", input: { path: { id: "(the id of the new template)" }, body }, from: (answers) => ({ path: { id: made(answers) }, body }) });
    }
    if (flagBool(parsed, "delete")) {
      says.push("into the trash");
      steps.push({ says: `move '${label}' to the trash`, operation: "rest-page-update", input: { path: { id }, body: { in_trash: true } } });
    }
    if (preset) {
      says.push(preset === "yes" ? "new rows start from it" : "new rows do not start from it any more");
      const change = (of: string): Change[] => [{ table: "collection", id: source.id, path: ["format"], command: "update", args: { collection_default_template: preset === "yes" ? { template_page_id: of } : null } }];
      const body = await transaction(change(idOr("(the id of the new template)")));
      steps.push({ says: "set the default", operation: "transact", input: { body }, ...(id ? {} : { from: (answers) => ({ body: swap(body, "(the id of the new template)", made(answers)) }) }) });
    }
    if (repeat !== undefined) {
      const off = repeat === "off";
      if (off && !old?.automation) usage(`'${label}' does not repeat`);
      says.push(off ? "it stops repeating" : `a new row from it ${repeatText(recurrenceOf(repeat))}`);
      const body = (of: string): Dict => ({ action: off ? "delete" : old?.automation ? "update" : "create", ...(off ? {} : { recurrence: recurrenceOf(repeat) }), spaceId: space.id, templatePageId: of, ...(old?.automation ? { automationId: old.automation } : {}) });
      steps.push({ says: off ? "stop repeating" : "let it repeat", operation: "template-repeat", input: { body: body(idOr("(the id of the new template)")) }, ...(id ? {} : { from: (answers) => ({ body: body(made(answers)) }) }) });
    }
    if (!steps.length) usage("nothing to change", ["Say what: --add, --default, --repeat or --delete"]);
    const state = (now: Template[]): State => {
      const one = now.find((entry) => (id ? entry.id === id : false));
      return one ? { id: short(one.id), name: one.name, default: one.isDefault ? "yes" : "no", repeats: one.repeats || "no" } : { id: old ? short(old.id) : "", name: "(none)", default: "", repeats: "" };
    };
    const only = steps[0] as WriteStep;
    return {
      target: `${targetText(at)}${old ? `, template '${old.name}'` : ""}`,
      effect: says.join("; "),
      ...(steps.length === 1 ? { operation: only.operation, input: only.input } : { steps }),
      done: title !== undefined ? `added the template '${title}'` : flagBool(parsed, "delete") ? `moved the template '${label}' to the trash` : `changed the template '${label}'`,
      whole: true,
      ...(old ? { first: state(all) } : {}),
      read: async () => {
        forget();
        const now = await templatesIn(source, true);
        // With a single step nothing has named the new one yet: it is the one that was not there.
        if (!id) id = now.find((one) => !all.some((entry) => entry.id === one.id))?.id ?? "";
        return state(now);
      },
      check: `${BIN} db templates ${short(at.database)}`,
    };
  },
});

/** The same body with a real id where the plan had a placeholder. */
export const swap = (body: Dict, from: string, to: string): Dict => JSON.parse(JSON.stringify(body).replaceAll(JSON.stringify(from), JSON.stringify(to))) as Dict;
