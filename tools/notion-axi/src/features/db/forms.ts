import { asOf, at as pick, defineWrite, dict, dicts, empty, flagList, head, moves, str, usage, view, type Command, type Dict } from "axi-site-kit";
import { link, short } from "../../ids.ts";
import { plain, readRecords, recordsOf } from "../../records.ts";
import { api } from "./api.ts";
import { BIN, DATABASE, place } from "./common.ts";
import { viewId } from "./query.ts";
import { rememberRows, sourceOf, type Place, type Source } from "./place.ts";
import { assignments, rowValues } from "./values.ts";
import { pageValue } from "./automations.ts";

const FORM = { name: "form", desc: "The name or id of the form, in a database with several", required: false } as const;

interface Form {
  /** The block that holds the questions: what people open. */
  id: string;
  view: string;
  name: string;
  closed: boolean;
  anonymous: boolean;
  questions: Array<{ property: string; question: string; type: string; required: boolean; options: string; hint: string }>;
  source: Source;
  spaceId: string;
}

async function formOf(at: Place, given: string | undefined): Promise<Form> {
  const ids = (Array.isArray(at.block.view_ids) ? at.block.view_ids : []).map(String);
  const views = (await readRecords(ids.map((id) => ({ table: "collection_view", id })))).filter((one): one is Dict => one?.type === "form_editor");
  const wanted = given ? await viewId(at, given) : at.view;
  const one = views.find((entry) => entry.id === wanted) ?? (given || views.length !== 1 ? undefined : views[0]);
  if (!one) return usage(views.length ? `'${at.title}' has ${views.length} forms: name one` : `'${at.title}' has no form`, views.length ? views.map((entry) => `${short(str(entry.id))}  ${str(entry.name)}`) : [`Make one: \`${BIN} view create ${short(at.database)} --type form --name "<title>"\``]);
  const id = str(pick(one, "format.form_block_pointer.id"));
  const spaceId = str(one.space_id);
  const answer = dict(await api.call("form-data", { body: { formId: id, spaceId } }));
  const source = sourceOf({ id: str(answer.collectionId), name: at.source.record.name, schema: answer.collectionSchema });
  const asked = recordsOf(answer.recordMap, "form_question");
  const order = dicts(pick(recordsOf(answer.recordMap, "layout").find((entry) => entry.id === answer.layoutId), "modules.form_layout_schema")).map((entry) => str(entry.formQuestionId));
  asked.sort((a, b) => order.indexOf(str(a.id)) - order.indexOf(str(b.id)));
  return {
    id,
    view: str(one.id),
    name: str(one.name),
    closed: pick(one, "format.form_config.is_form_closed") === true,
    anonymous: pick(one, "format.form_config.anonymous_submissions") === true,
    questions: asked.filter((entry) => entry.alive !== false).map((entry) => {
      const config = dict(entry.config);
      const property = source.properties.find((candidate) => candidate.id === config.propertyId);
      return { property: property?.name ?? str(config.propertyId), question: config.shouldSyncQuestionNameToPropertyName ? (property?.name ?? plain(config.name)) : plain(config.name), type: property?.type ?? "", required: config.required === true, options: (property?.options ?? []).map((option) => option.name).join(", "), hint: plain(config.description) };
    }),
    source,
    spaceId,
  };
}

export const form: Command = {
  spec: { path: "db form", summary: "A form of a database: its questions, its address, open or closed", positionals: [DATABASE, FORM], examples: [`${BIN} db form Requests`], screen: "item" },
  run: async (parsed) => {
    const at = await place(parsed);
    const one = await formOf(at, parsed.positionals[1]);
    const id = short(at.database);
    return {
      ...head(view(`form '${one.name}' of '${at.title}'`), { page: link(one.id) }),
      id: short(one.view),
      open: one.closed ? "no: it takes no answers" : "yes",
      anonymous: one.anonymous ? "yes" : "no",
      questions: one.questions.length ? one.questions.map(({ property, question, type, required, options, hint }) => ({ property, question: question === property ? "" : question, type, required: required ? "yes" : "", about: [options, hint].filter(Boolean).join("; ") })) : empty("question", "in this form"),
      as_of: asOf(),
      ...moves([
        { action: "send an answer", command: `${BIN} db submit ${id} ${short(one.view)} --set "<property>=<value>"` },
        { action: one.closed ? "open it" : "close it", command: `${BIN} view set ${short(one.view)} --configure "FORM ${one.closed ? "OPEN" : "CLOSE"}"` },
        { action: "read the answers", command: `${BIN} db query ${id}` },
      ]),
    };
  },
};

export const submit: Command = defineWrite(api, {
  spec: {
    path: "db submit",
    summary: "Fill in a form and send it",
    positionals: [DATABASE, FORM],
    flags: [{ name: "set", type: "repeat", value: "<property=value>", desc: "The answer to a question, by the name of its property", required: true }],
    notes: ["A file is given as a web address; one from the disk goes up with `notion-axi file upload` first and into the row afterwards"],
    examples: [`${BIN} db submit Requests --set "Name=Broken lamp" --set "Priority=High"`],
  },
  noDiff: "an answer is a new row",
  plan: async (parsed) => {
    const at = await place(parsed);
    const one = await formOf(at, parsed.positionals[1]);
    const given = assignments(flagList(parsed, "set"), one.source);
    const values = await rowValues(given);
    return {
      target: `form '${one.name}' of '${at.title}' ${link(one.id)}`,
      effect: `an answer: ${given.map((entry) => `${entry.property.name}=${entry.text}`).join("; ")}`,
      operation: "form-submit",
      input: { body: { formId: one.id, spaceId: one.spaceId, blockProperties: Object.fromEntries(given.map((entry) => [entry.property.id, pageValue(values[entry.property.name] as Dict)])), filePropertyIdToTokens: {} } },
      done: `sent an answer to '${one.name}'`,
      whole: true,
      after: (answer) => {
        const row = str(dict(answer).submissionBlockId);
        if (row) rememberRows([row], at.source.id);
        return { row: short(row), page: link(row) };
      },
    };
  },
});
