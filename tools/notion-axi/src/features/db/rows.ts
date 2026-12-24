import { readFile } from "node:fs/promises";
import { asOf, defineWrite, dict, dicts, empty, fail, flagBool, flagList, flagString, isDict, plural, readStdinText, str, usage, type Dict, type FlagSpec, type Output, type Parsed, type State } from "axi-site-kit";
import { link, parseRef, short } from "../../ids.ts";
import { valueText } from "../../props.ts";
import { contentOf } from "../../target.ts";
import { toolAnswer } from "../../tools.ts";
import { wordsOf } from "../../words.ts";
import { api } from "./api.ts";
import { asJson, BIN, coverValue, DATABASE, FILTER, iconValue, orMany, place, runMany, SOURCE, targetText, WHERE, type Job } from "./common.ts";
import { allOf, where } from "./filter.ts";
import { forget, locate, property, rememberRows, same, sourceOfRows, titleProperty, withFreshSchema, type Source } from "./place.ts";
import { allRows } from "./query.ts";
import { assignments, cell, manyRowValues, newOptions, rowValues, toolValues, type Assignment } from "./values.ts";

const SET: FlagSpec = { name: "set", type: "repeat", value: "<property=value>", desc: 'A value: "Due=2026-05-01", "Tags=a, b", "Project=<title or id>", "Owner=me"; empty clears; += and -= add to and take from a list' };
const VALUE_NOTES = [
  "Values: a date 2026-05-01, 2026-05-01T14:30 or `<start> to <end>`; a checkbox yes or no; people me, a name, an email or an id; related rows by title or id, with ; between several titles; files as web addresses or ids of `file upload`; a place as `<name> @ <latitude>,<longitude>`",
  "A select or multi-select option that does not exist yet is made; `new_options` names it",
];

/** What the answer shows for the properties that were set: fields in the order they were given. */
const nowOf = (page: Dict, names: string[]): State => Object.fromEntries(names.map((name) => [name, cell(dict(page.properties)[name]) || "(empty)"]));
/** The same from what is sent, for the types whose text the answer repeats letter by letter. */
const PLAIN = new Set(["title", "rich_text", "number", "select", "status", "multi_select", "checkbox", "url", "email", "phone_number"]);
const asked = (source: Source, values: Record<string, Dict>): State =>
  Object.fromEntries(
    Object.entries(values).flatMap(([name, value]) => {
      const type = property(source, name).type;
      const text = type === "title" || type === "rich_text" ? dicts(value[type]).map((piece) => str(dict(piece.text).content)).join("") : valueText({ type, ...value });
      return PLAIN.has(type) ? [[name, text || "(empty)"]] : [];
    }),
  );
const optionNote = (made: string[]): Output => (made.length ? { new_options: made.join("; ") } : {});
const checkSettable = (row: Assignment[]): Assignment[] => {
  for (const { property: one } of row) if (["formula", "rollup", "created_time", "created_by", "last_edited_time", "last_edited_by", "unique_id", "button"].includes(one.type)) usage(`'${one.name}' is a ${one.type}: Notion works it out itself, nobody can set it`);
  return row;
};

/** What came in is read once: a command that runs again with new property names finds the stream empty. */
let piped: Promise<string> | undefined;
let body: Promise<string | undefined> | undefined;
const stdinOnce = (): Promise<string> => (piped ??= readStdinText());
const contentOnce = (parsed: Parsed): Promise<string | undefined> => (body ??= contentOf(parsed));

// ---- many rows from a file ----

/** RFC 4180: quotes around a cell that holds commas or lines, two quotes for one. A semicolon or tab separates when the first line has no comma. */
function csv(text: string): string[][] {
  const first = text.slice(0, text.search(/\r?\n|$/));
  const mark = first.includes(",") ? "," : first.includes("\t") ? "\t" : first.includes(";") ? ";" : ",";
  const lines: string[][] = [];
  let line: string[] = [];
  let value = "";
  let quoted = false;
  const push = (): void => void (line.push(value), (value = ""));
  for (let i = 0; i < text.length; i++) {
    const char = text[i] as string;
    if (quoted) {
      if (char !== '"') value += char;
      else if (text[i + 1] === '"') value += text[++i];
      else quoted = false;
    } else if (char === '"' && value === "") quoted = true;
    else if (char === mark) push();
    else if (char === "\n") {
      push();
      lines.push(line);
      line = [];
    } else if (char !== "\r") value += char;
  }
  if (value || line.length) {
    push();
    lines.push(line);
  }
  return lines.filter((cells) => cells.some((one) => one.trim()));
}

interface Row {
  set: Assignment[];
  content?: string;
  icon?: string;
  cover?: string;
}
const BESIDE = ["content", "icon", "cover"] as const;

async function rowsIn(file: string, source: Source): Promise<Row[]> {
  const text = (file === "-" ? await stdinOnce() : await readFile(file, "utf8").catch(() => fail("IO_ERROR", `could not read ${file}`))).replace(/^\uFEFF/, "").trim();
  if (!text) return usage(`${file === "-" ? "stdin" : file} is empty`);
  let entries: Array<Record<string, unknown>>;
  if (/^[[{]/.test(text)) {
    try {
      const read: unknown = JSON.parse(text);
      entries = (Array.isArray(read) ? read : [read]).filter(isDict);
    } catch {
      // One object per line is JSON too.
      entries = text.split(/\r?\n/).filter(Boolean).map((line, i) => asJson(line, `line ${i + 1}`));
    }
  } else {
    const [names = [], ...lines] = csv(text);
    entries = lines.map((cells) => Object.fromEntries(names.map((name, i) => [name.trim(), cells[i] ?? ""])));
  }
  if (!entries.length) return usage("there are no rows in it", ['JSON: [{"Name": "...", "Status": "Done"}, ...]; CSV: the names of the properties in the first line']);
  const written = (value: unknown): string => (Array.isArray(value) ? value.map(written).join(", ") : value === null || value === undefined ? "" : isDict(value) ? [str(value.start), str(value.end)].filter(Boolean).join(" to ") || JSON.stringify(value) : typeof value === "boolean" ? (value ? "yes" : "no") : String(value));
  // Rows that this tool printed have an `id` in front, which is no property of a new row.
  const skipped = (name: string): boolean => same(name) === "id" && !source.properties.some((one) => same(one.name) === "id");
  return entries.map((entry) => {
    const row: Row = { set: [] };
    for (const [name, value] of Object.entries(entry)) {
      if (skipped(name) || value === "" || value === null) continue;
      const beside = BESIDE.find((one) => one === name.toLowerCase());
      if (beside && !source.properties.some((one) => same(one.name) === beside)) row[beside] = written(value);
      else row.set.push({ property: property(source, name), how: "=", text: written(value) });
    }
    checkSettable(row.set);
    return row;
  });
}

const titleIn = (row: Record<string, Dict>, source: Source): string => dicts(row[titleProperty(source).name]?.title).map((piece) => str(dict(piece.text).content)).join("") || "(no title)";

async function template(source: Source, given: string | undefined): Promise<Dict | undefined> {
  if (given === undefined) return undefined;
  if (given === "none" || given === "default") return { type: given };
  const ref = parseRef(given);
  if (ref) return { type: "template_id", template_id: ref.id };
  const all = await templatesOf(source.id);
  const hits = all.filter((one) => same(one.name) === same(given));
  return hits.length === 1 ? { type: "template_id", template_id: (hits[0] as { id: string }).id } : usage(hits.length ? `${hits.length} templates are called '${given}'` : `'${source.name}' has no template '${given}'`, all.length ? all.map((one) => `${short(one.id)}  ${one.name}`) : [`Make one: \`${BIN} db template ${short(source.id)} --add "<title>"\``]);
}
export async function templatesOf(source: string): Promise<Array<{ id: string; name: string; isDefault: boolean }>> {
  const all: Dict[] = [];
  let cursor: string | undefined;
  do {
    const answer: Dict = dict(await api.call("rest-templates", { path: { id: source }, query: { page_size: 100, ...(cursor ? { start_cursor: cursor } : {}) } }));
    all.push(...dicts(answer.templates));
    cursor = answer.has_more ? str(answer.next_cursor) : undefined;
  } while (cursor);
  return all.map((one) => ({ id: str(one.id), name: str(one.name), isDefault: one.is_default === true }));
}

const addOne = defineWrite(api, {
  spec: {
    path: "db add",
    summary: "Add a row, or many from a JSON or CSV file",
    positionals: [{ ...DATABASE, desc: `${DATABASE.desc}, then the values: \`<property=value>\``, variadic: true }],
    flags: [
      SET,
      { name: "file", type: "string", value: "<path|->", desc: "The content of the row as Markdown" },
      { name: "text", type: "string", value: "<markdown>", desc: "The content, short enough for the command line" },
      { name: "template", type: "string", value: "<name|id|default|none>", desc: "Start from a template of the database" },
      { name: "icon", type: "string", value: "<emoji|url|name_color>", desc: "Its icon" },
      { name: "cover", type: "string", value: "<url>", desc: "Its cover" },
      { name: "rows", type: "string", value: "<path|->", desc: "Many rows: a JSON list of objects, one object per line, or CSV with the names in its first line; `content`, `icon` and `cover` count too" },
      SOURCE,
    ],
    notes: [...VALUE_NOTES, "--rows sends 100 rows in a request; what Notion refuses is named and the rest is added"],
    examples: [`${BIN} db add Tasks "Name=Write the report" "Status=Doing" "Due=2026-05-01"`, `${BIN} db add Tasks --rows tasks.csv`],
  },
  noDiff: "a new row has no state before it",
  plan: async (parsed) => {
    const at = await place(parsed);
    const given = checkSettable(assignments(wordsOf(parsed).set, at.source));
    const [values, content, from] = await Promise.all([rowValues(given), contentOnce(parsed), template(at.source, flagString(parsed, "template"))]);
    if (from && content !== undefined) usage("a row starts from a template or from content, not both", ['Add it with --template, then write into it with `notion-axi page edit <row> --append "<markdown>"`']);
    const icon = flagString(parsed, "icon");
    const cover = flagString(parsed, "cover");
    const made = newOptions(at.source, [values]);
    return {
      target: targetText(at),
      effect: `a new row '${titleIn(values, at.source)}'${made.length ? `, with new options: ${made.join("; ")}` : ""}`,
      operation: "rest-row-create",
      input: { body: { parent: { type: "data_source_id", data_source_id: at.source.id }, properties: values, ...(content === undefined ? {} : { markdown: content }), ...(from ? { template: from } : {}), ...(icon === undefined ? {} : { icon: iconValue(icon) }), ...(cover === undefined ? {} : { cover: coverValue(cover) }) } },
      done: `added '${titleIn(values, at.source)}'`,
      sets: asked(at.source, values),
      whole: true,
      after: (answer) => {
        const page = dict(answer);
        if (made.length) forget();
        rememberRows([str(page.id)], at.source.id);
        return { id: short(str(page.id)), page: link(str(page.id)), ...nowOf(page, Object.keys(values)), ...(made.length ? { new_options: made.join("; ") } : {}) };
      },
      ...(from && from.type !== "none" ? { help: ["Notion fills the row from the template a moment later"] } : {}),
    };
  },
});

const add = withFreshSchema(
  orMany(addOne, async (parsed) => {
    const file = flagString(parsed, "rows");
    if (file === undefined) return undefined;
    const at = await place(parsed);
    const [rows, common, from] = await Promise.all([rowsIn(file, at.source), Promise.resolve(checkSettable(assignments(wordsOf(parsed).set, at.source))), template(at.source, flagString(parsed, "template"))]);
    // What --set says holds for every row that does not say otherwise.
    const values = await manyRowValues(rows.map((row) => [...common.filter((one) => !row.set.some((own) => own.property === one.property)), ...row.set]));
    const parent = { type: "data_source_id", data_source_id: at.source.id };
    const icon = flagString(parsed, "icon");
    const jobs: Job[] = [];
    interface Fresh {
      name: string;
      row: Row;
      value: Record<string, Dict>;
    }
    const alone = ({ name, row, value }: Fresh): Job => ({ name, operation: "rest-row-create", input: { body: { parent, properties: value, ...(row.content ? { markdown: row.content } : {}), ...(from ? { template: from } : {}), ...(row.icon ?? icon ? { icon: iconValue((row.icon ?? icon) as string) } : {}), ...(row.cover ? { cover: coverValue(row.cover) } : {}) } } });
    const together: Array<{ fresh: Fresh; form: Dict }> = [];
    rows.forEach((row, i) => {
      const value = values[i] as Record<string, Dict>;
      const fresh = { name: titleIn(value, at.source), row, value };
      const form = row.content || row.icon || row.cover || icon || from ? undefined : toolValues(at.source, value);
      if (form) together.push({ fresh, form });
      else jobs.push(alone(fresh));
    });
    const packed = new Map<Job, Fresh[]>();
    // One request for one or two rows is no gain, and the official API answers with the rows as they are.
    if (together.length < 3) jobs.push(...together.map((one) => alone(one.fresh)));
    else
      for (let i = 0; i < together.length; i += 100) {
        const part = together.slice(i, i + 100);
        const job: Job = { name: plural(part.length, "row"), operation: "mcp-create-rows", input: { body: { parent, pages: part.map((one) => ({ properties: one.form })) } } };
        packed.set(job, part.map((one) => one.fresh));
        jobs.push(job);
      }
    const made = newOptions(at.source, values);
    return runMany(parsed, {
      target: targetText(at),
      effect: `${plural(rows.length, "new row")}${made.length ? `, with new options: ${made.join("; ")}` : ""}`,
      jobs,
      done: (n) => `added ${plural(n, "row")}`,
      rowsName: "added",
      weigh: (job) => packed.get(job)?.length ?? 1,
      // Notion takes a request with many rows as a whole or not at all: alone, the good ones get in and the bad ones get a name.
      apart: (job) => packed.get(job)?.map(alone),
      extra: optionNote(made),
      row: ({ job, answer }) => {
        const many = packed.get(job);
        const ids = many ? dicts(toolAnswer(answer).pages).map((one) => str(one.id)) : [str(dict(answer).id)];
        rememberRows(ids, at.source.id);
        return { rows: ids.map((id, i) => ({ id: short(id), title: many ? (many[i]?.name ?? "") : job.name })) };
      },
    });
  }),
);

// ---- change rows ----

const setOne = defineWrite(api, {
  spec: {
    path: "db set",
    summary: "Change properties of rows: one, several, or all that fit a filter",
    positionals: [{ name: "row", desc: "Rows by id or link, or the database with --where; then the values: `<property=value>`", required: true, variadic: true }],
    flags: [SET, WHERE, FILTER, { name: "all", type: "boolean", desc: "Every row of the database" }, SOURCE],
    notes: [...VALUE_NOTES, "Many rows go in parallel, at the 180 requests a minute Notion allows; what fails is named and the rest is done"],
    examples: [`${BIN} db set 4403... "Status=Done"`, `${BIN} db set Tasks --where "Status = Doing and Due < today" "Status=Late" "Tags+=overdue"`],
  },
  noDiff: "the answer has the new values; reading the row first would cost a second request",
  plan: async (parsed) => {
    const [id = ""] = rowIds(parsed);
    const source = (await sourceOfRows([id])).get(id) as Source;
    const given = checkSettable(assignments(givenSets(parsed), source));
    const now = given.some((one) => one.how !== "=") ? dict(dict(await api.call("rest-page", { path: { id } })).properties) : undefined;
    const values = await rowValues(given, now);
    const made = newOptions(source, [values]);
    return {
      target: `row ${link(id)} of '${source.name}'`,
      effect: `${given.map((one) => `${one.property.name} ${one.how} ${one.text || "(empty)"}`).join("; ")}${made.length ? `, with new options: ${made.join("; ")}` : ""}`,
      operation: "rest-page-update",
      input: { path: { id }, body: { properties: values } },
      done: `changed ${plural(Object.keys(values).length, "property", "properties")}`,
      sets: asked(source, values),
      whole: true,
      after: (answer) => {
        if (made.length) forget();
        return { ...nowOf(dict(answer), Object.keys(values)), ...(made.length ? { new_options: made.join("; ") } : {}) };
      },
    };
  },
});
const givenSets = (parsed: Parsed): string[] => {
  const given = wordsOf(parsed).set;
  return given.length ? given : usage("nothing to change", ['Say what: `notion-axi db set <row> "Status=Done"`']);
};
const rowIds = (parsed: Parsed): string[] => wordsOf(parsed).names.map((one) => parseRef(one)?.id ?? usage(`'${one}' is not the id or link of a row`, [`\`${BIN} db query <database> --where "title ~ <words>"\` finds it; to change all rows that fit a filter, name the database and give --where`]));

const set = withFreshSchema(
  orMany(setOne, async (parsed) => {
    const wheres = flagList(parsed, "where");
    const raw = flagString(parsed, "filter");
    const chosen = wheres.length > 0 || raw !== undefined || flagBool(parsed, "all");
    if (!chosen && wordsOf(parsed).names.length === 1) return undefined;
    let ids: string[];
    let sources: Map<string, Source>;
    let target: string;
    const names = new Map<string, string>();
    const now = new Map<string, Dict>();
    if (chosen) {
      if (wordsOf(parsed).names.length > 1) usage("with a filter, name the one database whose rows to change");
      const at = await locate(parsed.positionals[0] as string, flagString(parsed, "source") ? { source: flagString(parsed, "source") } : {});
      const filter = allOf([...[await where(wheres, at.source)].filter((one) => one !== undefined), ...(raw ? [asJson(raw, "--filter")] : [])]);
      const lists = assignments(givenSets(parsed), at.source).filter((one) => one.how !== "=").map((one) => one.property);
      const pages = await allRows(at.source, [...new Set([titleProperty(at.source), ...lists])], filter);
      ids = pages.map((page) => str(page.id));
      for (const page of pages) {
        names.set(str(page.id), cell(dict(page.properties)[titleProperty(at.source).name]));
        now.set(str(page.id), dict(page.properties));
      }
      sources = new Map(ids.map((id) => [id, at.source]));
      target = targetText(at);
      if (!ids.length) return { result: `no row fits the filter (no-op)`, target, outcome: "no-op", changed: empty("row", "fit the filter"), as_of: asOf() };
    } else {
      ids = [...new Set(rowIds(parsed))];
      sources = await sourceOfRows(ids);
      target = `${plural(ids.length, "row")} of ${[...new Set([...sources.values()].map((one) => `'${one.name}'`))].join(", ")}`;
    }
    const given = givenSets(parsed);
    const perSource = new Map([...new Set(sources.values())].map((source) => [source, checkSettable(assignments(given, source))]));
    const adds = [...perSource.values()].flat().some((one) => one.how !== "=");
    if (adds && !now.size) (await Promise.all(ids.map((id) => api.call("rest-page", { path: { id } })))).forEach((page, i) => now.set(ids[i] as string, dict(dict(page).properties)));
    const jobs: Job[] = [];
    const made = new Set<string>();
    for (const [source, wanted] of perSource) {
      const own = ids.filter((id) => sources.get(id) === source);
      const values = adds ? await manyRowValues(own.map(() => wanted), own.map((id) => now.get(id) ?? {})) : own.length ? Array(own.length).fill(await rowValues(wanted)) as Array<Record<string, Dict>> : [];
      for (const option of newOptions(source, values)) made.add(option);
      own.forEach((id, i) => jobs.push({ name: `${short(id)} ${names.get(id) ?? ""}`.trim(), operation: "rest-page-update", input: { path: { id }, body: { properties: values[i] as Dict } } }));
    }
    return runMany(parsed, {
      target,
      effect: `${plural(ids.length, "row")}: ${given.join("; ")}`,
      jobs,
      done: (n) => `changed ${plural(n, "row")}`,
      extra: optionNote([...made]),
      row: ({ job, answer }) => {
        const page = dict(answer);
        const title = cell(Object.values(dict(page.properties)).find((one) => dict(one).type === "title"));
        const fields = Object.keys(dict(dict(job.input.body).properties));
        return { id: short(str(page.id)), title: title.length > 60 ? `${title.slice(0, 57)}...` : title, ...nowOf(page, fields.filter((name) => dict(dict(page.properties)[name]).type !== "title")) };
      },
    });
  }),
);

export { add, set };
