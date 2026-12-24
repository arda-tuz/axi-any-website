import { createHash, randomUUID } from "node:crypto";
import { at, defineWrite, dict, dicts, fail, flagBool, flagInt, flagList, flagString, list, plural, preview, str, usage, type Dict, type State, type WritePlan, type WriteStep } from "axi-site-kit";
import { api as base } from "../../api.ts";
import { link, needId, short } from "../../ids.ts";
import { propertyValues, typesOf, valueText } from "../../props.ts";
import { needRecord, readRecord, readRecords, record, titleOf, transaction, type Change } from "../../records.ts";
import { contentOf, displayMath, targetOf } from "../../target.ts";
import { callTool, section, toolAnswer } from "../../tools.ts";
import { rememberTypes, typesKept } from "../../types.ts";
import { unescaped } from "../../escapes.ts";
import { MATCH_HELP } from "../../refusals.ts";
import { wordsOf } from "../../words.ts";
import { currentUser, currentWorkspace } from "../../workspace.ts";
import { api as trash } from "../trash/api.ts";
import { api } from "./api.ts";
import { around, holds } from "./markdown.ts";
import { remember, say, several, titleKept } from "./names.ts";
import { BIN, languageOf, PAGE, PAGES, taskOutput, WIKI } from "./read.ts";
import { fullFiles, shortFiles } from "./files.ts";
import { coverValue, flatProperties, iconValue, kept, pagesIn, parentOf, setValues, wantedOf } from "./values.ts";

const zone = (): string => Intl.DateTimeFormat().resolvedOptions().timeZone;
/** A shell passes `\n` in plain quotes as two characters. */
const lines = (text: string): string => displayMath(unescaped(text));
const SILENT = { name: "silent", type: "boolean", desc: "Notify nobody of it" } as const;
const quiet = (on: boolean): Dict => (on ? { notifications: { mode: "silent" } } : {});
/** What is to be written: words on the command line first, else what `--text` or `--file` gave; its files with their addresses. */
const fullFilesOf = async (words: string | undefined, text: string | undefined): Promise<string | undefined> => (words !== undefined ? fullFiles(lines(words)) : text === undefined ? undefined : fullFiles(text));
const onOff = (name: string, text: string | undefined): boolean | undefined => (text === undefined ? undefined : /^(on|yes|true)$/i.test(text) ? true : /^(off|no|false)$/i.test(text) ? false : usage(`--${name} is on or off`));

/** Longer content than this is written in the background on Notion's side, or the request could end before the writing does. */
const LONG = 50_000;
const later_ = (content: string): Dict => (content.length > LONG ? { allow_async: true } : {});

/** What a write says of its page: from the answer itself, or, when that is a task, from the task's result once it has ended. */
function finished(state: (answer: Dict) => State, way: "rest" | "mcp" = "rest"): { after: (answer: unknown) => State | undefined; read: () => Promise<State> } {
  let task: Dict = {};
  return {
    after: (answer) => {
      task = way === "mcp" ? toolAnswer(answer) : dict(answer);
      return task.object === "async_task" ? undefined : state(task);
    },
    read: async () => {
      const id = str(task.id);
      // Before the change (`--diff`) there is no answer yet that could name the places.
      if (!id) return {};
      for (let i = 0; i < 100; i++) {
        if (task.status === "succeeded") return state(dict(task.result));
        if (task.status === "failed") fail("NOTION_ERROR", `Notion could not finish it: ${str(at(task, "error.message"), "it gave no reason")}`);
        await new Promise((done) => setTimeout(done, Math.min(10, Number(task.poll_after_seconds) || 1) * 1000));
        // Each of the two official ways knows its own tasks only.
        task = way === "mcp" ? await callTool("mcp-get-async-task", { task_id: id }) : dict(await api.call("rest-async-task", { path: { id } }));
      }
      return { state: `Notion is still at it: \`${BIN} page task ${id}\` shows how far`, task: id };
    },
  };
}

// ---- create ----

export const create = defineWrite(api, {
  spec: {
    path: "page create",
    summary: "Make a page: below a page, in a database, in a teamspace or in the private pages; or many at once from a JSON file",
    positionals: [{ name: "title", desc: "Its title (not with --pages), then the properties of a row: `<property=value>`", variadic: true }],
    flags: [
      { name: "in", type: "string", value: "<parent>", desc: "A page, database, data source or teamspace; or private (the default), draft, memory" },
      { name: "text", type: "string", value: "<markdown>", desc: "Its content" },
      { name: "file", type: "string", value: "<path|->", desc: "Its content from a file, `-` for stdin" },
      { name: "set", type: "repeat", value: "<property=value>", desc: "A property too, where its name could be taken for something else" },
      { name: "icon", type: "string", value: "<icon>", desc: "An emoji, `pizza:blue`, `:custom:`, an address or an upload id" },
      { name: "cover", type: "string", value: "<url|upload id>", desc: "The picture above it" },
      { name: "template", type: "string", value: "<id|default>", desc: "Fill it from a template (Notion does it a moment later)" },
      { name: "at", type: "string", choices: ["start", "end"], value: "<start|end>", desc: "Where in the parent page" },
      { name: "after", type: "string", value: "<text>", desc: "Below the block of the parent page that begins with this" },
      { name: "before", type: "string", value: "<text>", desc: "Above that block" },
      { name: "full-width", type: "boolean", desc: "Full width" },
      { name: "as-template", type: "boolean", desc: "A template of the database, not a row" },
      { name: "skill", type: "boolean", desc: "A skill: instructions for an agent" },
      { name: "keep-links", type: "boolean", desc: "Leave links to Notion pages as links (with several pages, or where one of the flags above is used)" },
      { name: "pages", type: "string", value: "<file|->", desc: 'Many pages: `[{"title", "content", "icon", "cover", "template", "properties": {"Status": "Done"}}]`' },
      SILENT,
    ],
    examples: [`${BIN} page create "Weekly plan" --in <page> --file plan.md`, `${BIN} page create "Buy milk" "Status=Not started" Due=2026-05-01 --in "Tasks"`],
  },
  plan: async (parsed): Promise<WritePlan> => {
    const file = flagString(parsed, "pages");
    const [content, wanted] = await Promise.all([contentOf(parsed).then((text) => fullFilesOf(undefined, text)), file ? pagesIn(file) : undefined]);
    if (!file && !parsed.positionals[0]) usage("a page needs a title", [`${BIN} page create "<title>" --in <parent>`]);
    if (file && (parsed.positionals[0] || content !== undefined)) usage("--pages has the titles and the contents in its file");
    const all = wanted ?? [wantedOf(parsed, content)];
    const parent = await parentOf(flagString(parsed, "in"), all.some((one) => one.set.length));
    const [after, before, edge] = ["after", "before", "at"].map((name) => flagString(parsed, name));
    const flag = (name: string): boolean => flagBool(parsed, name);
    const values = await Promise.all(all.map((one) => setValues(one.set, parent)));
    const place = parent.title;
    const names = all.length === 1 ? `'${all[0]?.title}'` : plural(all.length, "page");
    const shared = { target: place, effect: `make ${names} in ${place}`, done: `made ${names}`, whole: true };
    const later = all.some((one) => one.template) ? ["The content of the template comes a moment later"] : [];
    const only = all[0];
    const mcp = all.length > 1 || ["teamspace", "memory", "draft"].includes(parent.kind) || after !== undefined || before !== undefined || flag("full-width") || flag("as-template") || flag("skill") || flag("keep-links");
    if (!mcp && only) {
      const [icon, cover] = [only.icon === undefined ? undefined : await iconValue(only.icon), only.cover === undefined ? undefined : coverValue(only.cover)];
      const body: Dict = {
        parent: parent.kind === "page" ? { type: "page_id", page_id: parent.id } : parent.kind === "source" ? { type: "data_source_id", data_source_id: parent.id } : { type: "workspace", workspace: true },
        properties: { title: { title: [{ type: "text", text: { content: only.title } }] }, ...values[0] },
        ...(only.content ? { markdown: kept(only.content) } : {}),
        ...(icon === undefined ? {} : { icon }),
        ...(cover === undefined ? {} : { cover }),
        ...(only.template ? { template: only.template === "default" ? { type: "default", timezone: zone() } : { type: "template_id", template_id: needId(only.template, "a template", `${BIN} db templates <database>`), timezone: zone() } } : {}),
        ...(edge ? { position: { type: edge === "start" ? "page_start" : "page_end" } } : {}),
        ...quiet(flag("silent")),
      };
      return {
        ...shared,
        operation: "rest-page-create",
        input: { body: { ...body, ...later_(only.content) } },
        ...finished((page) => {
          remember([{ id: str(page.id), title: only.title }]);
          return { id: short(str(page.id)), page: str(page.url) };
        }),
        help: later,
      };
    }
    if (flag("silent")) usage("--silent goes with one page in a page, in a database or in the private pages");
    if (edge && (after ?? before) !== undefined) usage("give one place: --at, --after or --before");
    const position = after !== undefined ? { type: "after_content", anchor: lines(after) } : before !== undefined ? { type: "before_content", anchor: lines(before) } : edge ? { type: edge } : undefined;
    const pages = all.map((one, i) => ({
      properties: { ...(one.title ? { title: one.title } : {}), ...flatProperties(values[i] ?? {}) },
      ...(one.content ? { content: kept(one.content) } : {}),
      ...(one.icon ? { icon: one.icon.replace(/^([a-z][a-z0-9-]*):([a-z]+)$/, "icons/$1_$2") } : {}),
      ...(one.cover ? { cover: one.cover } : {}),
      ...(one.template ? { template_id: one.template } : {}),
      ...(flag("full-width") ? { full_width: true } : {}),
      ...(flag("as-template") ? { as_template: true } : {}),
      ...(flag("skill") ? { is_skill: true } : {}),
      ...(flag("keep-links") ? { preserve_internal_links: true } : {}),
    }));
    // The title of a row stands under the name of its title property.
    const titleName = Object.entries(parent.types ?? {}).find(([, type]) => type === "title")?.[0];
    if (parent.kind === "source" && titleName && titleName !== "title") for (const page of pages) {
      const { title, ...others } = page.properties as Dict;
      page.properties = { ...(title === undefined ? {} : { [titleName]: title }), ...others };
    }
    const to = { page: { type: "page_id", page_id: parent.id }, source: { type: "data_source_id", data_source_id: parent.id }, teamspace: { teamspace_id: parent.id }, memory: "memory", draft: undefined, private: undefined }[parent.kind];
    const to_ = to ? { parent: to } : {};
    const input = (part: typeof pages, more: Dict = {}): { body: Dict } => ({ body: { pages: part, ...to_, ...(parent.kind === "draft" ? { creation_mode: "draft" } : {}), ...(position ? { position } : {}), ...more } });
    const made: string[] = [];
    const collect = (answer: Dict): void => void made.push(...dicts(answer.pages).map((one) => str(one.id)));
    const state = (answer: Dict): State => {
      collect(answer);
      remember(made.map((id, i) => ({ id, title: all[i]?.title ?? "" })));
      const [id] = made;
      if (made.length === 1 && id) return { id: short(id), page: str(dicts(answer.pages)[0]?.url, link(id)).split("?")[0] as string };
      return Object.fromEntries(made.map((one, i) => [`${i + 1}. ${all[i]?.title}`, short(one)]));
    };
    // One request takes 100 pages and does many of them in the background; more go in parts that are each answered at once.
    if (pages.length <= 100) {
      const big = pages.length > 10 || all.some((one) => one.content.length > LONG);
      return { ...shared, operation: "mcp-create-pages", input: input(pages, big ? { allow_async: true } : {}), ...finished(state, "mcp"), help: later };
    }
    const PART = 20;
    const parts = Array.from({ length: Math.ceil(pages.length / PART) }, (_, i) => pages.slice(i * PART, (i + 1) * PART));
    return {
      ...shared,
      steps: parts.map((part, i): WriteStep => ({
        says: `make pages ${i * PART + 1} to ${i * PART + part.length}`,
        operation: "mcp-create-pages",
        input: input(part),
        // The answers of all parts are needed for the list of what was made; the last one comes to `after`.
        ...(i ? { from: (answers: unknown[]) => (collect(toolAnswer(answers.at(-1))), input(part)) } : {}),
      })),
      after: (answer) => state(toolAnswer(answer)),
      help: later,
    };
  },
});

// ---- edit ----

const NEW = [
  { name: "text", type: "string", value: "<markdown>", desc: "What to add (`\\n` is a new line; text with other backslashes, such as TeX, goes through --file)" },
  { name: "file", type: "string", value: "<path|->", desc: "What to add, from a file; `-` for stdin" },
] as const;

export const edit = defineWrite(api, {
  spec: {
    path: "page edit",
    summary: "Change the content of a page: find and replace, tick a to-do, add at a place, or put in all of it anew",
    positionals: [PAGE],
    flags: [
      { name: "replace", type: "repeat", value: "<old>", desc: "Text as `page get` prints it; with a --with each, in the same order" },
      { name: "with", type: "repeat", value: "<new>", desc: 'What stands there instead (`""` takes it out)' },
      { name: "all", type: "boolean", desc: "Replace every place that has the old text (else it has to be the only one)" },
      { name: "check", type: "repeat", value: "<to-do>", desc: "Tick the to-do whose text begins with this" },
      { name: "uncheck", type: "repeat", value: "<to-do>", desc: "Take the tick away" },
      ...NEW,
      { name: "append", type: "string", value: "<markdown>", desc: "Add this at the end; the same as --text without a place" },
      { name: "prepend", type: "string", value: "<markdown>", desc: "Add this at the top" },
      { name: "top", type: "boolean", desc: "Put what --text or --file gives at the top" },
      { name: "after", type: "string", value: "<text>", desc: "Add it below the block that begins with this text (its `- ` or `## ` too)" },
      { name: "before", type: "string", value: "<text>", desc: "Add it above that block" },
      { name: "whole", type: "boolean", desc: "It is the whole content now; what stood there goes" },
      { name: "delete-children", type: "boolean", desc: "Pages and databases that the new content lacks go to the trash (else Notion refuses)" },
      { name: "wiki", type: "boolean", desc: "The page is the home of a wiki (`page get` says so): it is changed in another way" },
    ],
    examples: [`${BIN} page edit <page> --replace "in May" --with "in June"`, `${BIN} page edit <page> --check "Buy milk"`, `${BIN} page edit <page> --after "## Next steps" --text "- Call Ann"`, `${BIN} page edit <page> --append "- [ ] Buy sage"`],
    notes: ["Changes and an addition can go in one call"],
  },
  plan: async (parsed): Promise<WritePlan> => {
    const [append, prepend] = ["append", "prepend"].map((name) => flagString(parsed, name));
    if ([append, prepend, flagString(parsed, "text"), flagString(parsed, "file")].filter((one) => one !== undefined).length > 1) usage("give one of --append, --prepend, --text and --file");
    const [{ id, title }, given, now] = await Promise.all([targetOf(parsed), contentOf(parsed).then((text) => fullFilesOf(append ?? prepend, text)), Promise.all(flagList(parsed, "with").map((text) => fullFiles(lines(text))))]);
    const old = flagList(parsed, "replace").map(lines);
    if (old.length !== now.length) usage(`${plural(old.length, "--replace", "--replace")} and ${plural(now.length, "--with", "--with")}: each old text needs its new one`, ['`--with ""` takes the text out']);
    const [below, above] = ["after", "before"].map((name) => flagString(parsed, name));
    const [whole, top] = [flagBool(parsed, "whole"), flagBool(parsed, "top") || prepend !== undefined];
    if ([whole, top, below !== undefined, above !== undefined, append !== undefined].filter(Boolean).length > 1) usage("give one place: --append, --prepend, --top, --after, --before or --whole");
    if (given === undefined && (whole || top || below !== undefined || above !== undefined)) usage("what is to be added? Give --text or --file");
    const ticks = [...flagList(parsed, "check").map((text) => ["- [ ] ", "- [x] ", text] as const), ...flagList(parsed, "uncheck").map((text) => ["- [x] ", "- [ ] ", text] as const)].map(([from, to, text]) => {
      const bare = lines(text).replace(/^\s*- \[[ x]\] /, "");
      return { old_str: from + bare, new_str: to + bare };
    });
    const updates = [...old.map((text, i) => ({ old_str: text, new_str: now[i] as string, ...(flagBool(parsed, "all") ? { replace_all_matches: true } : {}) })), ...ticks];
    if (!updates.length && given === undefined) usage("nothing to change", [`${BIN} page edit <page> --replace "<old>" --with "<new>"`, `${BIN} page edit <page> --append "<markdown>"`]);
    // A dry run that calls a change possible has looked whether the text is there.
    if (updates.length && flagBool(parsed, "dry-run") && !flagBool(parsed, "wiki")) {
      const held = dict(await api.call("rest-page-markdown", { path: { id } }));
      let text = str(held.markdown);
      for (const one of list(held.unknown_block_ids).length ? [] : updates) {
        const found = text.split(one.old_str).length - 1;
        if (!found) fail("NOT_FOUND", `the page has no '${preview(one.old_str, 80)}'`, MATCH_HELP.none);
        if (found > 1 && !flagBool(parsed, "all")) fail("VALIDATION_ERROR", `${found} places of the page have '${preview(one.old_str, 80)}'`, MATCH_HELP.several);
        text = text.split(one.old_str).join(one.new_str);
      }
    }
    const allow = flagBool(parsed, "delete-children") ? { allow_deleting_content: true } : {};
    const steps: WriteStep[] = [];
    const says: string[] = [];
    const wiki = flagBool(parsed, "wiki");
    const step = (text: string, body: Dict): void => {
      says.push(text);
      const type = str(body.type);
      // The MCP server takes the same change with its members one level up.
      const { position, ...rest } = dict(body[type]);
      if (wiki) steps.push({ says: text, operation: "mcp-update-page", input: { body: { page_id: id, command: type, ...rest, ...(position && dict(position).type !== "end" ? { position } : {}) } } });
      else steps.push({ says: text, operation: "rest-page-markdown-update", input: { path: { id }, body } });
    };
    if (updates.length) step(updates.map((one) => (one.new_str ? `change '${preview(one.old_str, 60)}' to '${preview(one.new_str, 60)}'` : `take out '${preview(one.old_str, 60)}'`)).join(", "), { type: "update_content", update_content: { content_updates: updates, ...allow } });
    if (given !== undefined) {
      const place = below !== undefined ? { type: "after_content", anchor: lines(below) } : above !== undefined ? { type: "before_content", anchor: lines(above) } : { type: top ? "start" : "end" };
      const size = `${given.length} characters`;
      if (whole) step(`put in ${size} as the whole content`, { type: "replace_content", replace_content: { new_str: given, ...allow } });
      else step(`add ${size} ${below !== undefined ? `below '${preview(below, 60)}'` : above !== undefined ? `above '${preview(above, 60)}'` : top ? "at the top" : "at the end"}`, { type: "insert_content", insert_content: { content: given, position: place } });
    }
    const state = (answer: Dict): State => {
      const text = str(answer.markdown);
      const warnings = list(answer.warnings).map((one) => (typeof one === "string" ? one : str(dict(one).message, JSON.stringify(one))));
      const out: State = {};
      updates.forEach((one, i) => {
        const key = updates.length > 1 ? `place ${i + 1}` : "place";
        out[key] = !one.new_str ? "taken out" : holds(text, one.new_str) ? around(shortFiles(text), shortFiles(one.new_str)) : `not found in the page afterwards: '${preview(one.new_str, 80)}'`;
      });
      if (given !== undefined && given.trim()) {
        const left = given.split("\n").filter((line) => line.trim() && !/^\s*(```|---|<|\|)/.test(line) && !holds(text, line));
        out.added = left.length ? `Notion wrote ${plural(left.length, "line")} otherwise: ${left.slice(0, 3).map((line) => `'${preview(line, 60)}'`).join(", ")}` : around(shortFiles(text), shortFiles(given).split("\n").find((line) => /[\p{L}\p{N}]/u.test(line)) ?? given.trim());
      }
      if (warnings.length) out.warnings = warnings.join("; ");
      out.length = `${text.length} characters${answer.truncated ? " and more" : ""}`;
      return out;
    };
    const last = steps.at(-1) as WriteStep;
    if (!wiki && given !== undefined) Object.assign((last.input as Dict).body as Dict, later_(given));
    const home = async (): Promise<State> => state({ markdown: section(str((await callTool("mcp-fetch", { id })).text), "wiki-home-content") });
    return {
      target: say(id, title),
      effect: says.join("; "),
      ...(steps.length === 1 ? { operation: (steps[0] as WriteStep).operation, input: (steps[0] as WriteStep).input } : { steps }),
      done: `changed ${say(id, title)}`,
      whole: true,
      ...(wiki ? { read: home } : finished(state)),
      check: `${BIN} page get ${short(id)}`,
    };
  },
});

// ---- properties, title, icon, cover ----

const pageState = (answer: unknown, names: string[]): State => {
  const page = dict(answer);
  const properties = dict(page.properties);
  const title = Object.values(properties).find((one) => dict(one).type === "title");
  if (title) remember([{ id: str(page.id), title: valueText(title) }]);
  const picture = (one: unknown): string => {
    const value = dict(one);
    return str(value.emoji) || str(at(value, "external.url")) || (value.type === "icon" ? `${str(at(value, "icon.name"))}:${str(at(value, "icon.color"))}` : value.type === "custom_emoji" ? `:${str(at(value, "custom_emoji.name"))}:` : value.type ? "a file" : "none");
  };
  return Object.fromEntries(names.map((name) => [name, name === "title" ? valueText(title) : name === "icon" || name === "cover" ? picture(page[name]) : valueText(properties[name]) || "(empty)"]));
};

/** What a value reads as once it is set, where that can be known from here: a person or a relation is asked for in other words than it is shown in. */
const asShown = (values: Record<string, Dict>): State =>
  Object.fromEntries(
    Object.entries(values).flatMap(([name, value]) => {
      const type = Object.keys(value)[0] ?? "";
      return ["people", "relation", "date", "files", "multi_select"].includes(type) ? [] : [[name, valueText({ type, ...value }) || "(empty)"]];
    }),
  );

export const set = defineWrite(api, {
  spec: {
    path: "page set",
    summary: "Set properties, title, icon and cover of pages",
    positionals: [{ ...PAGES, desc: "Ids, links or exact titles, then the properties: `<property=value>`; nothing after the `=` empties one" }],
    flags: [
      { name: "set", type: "repeat", value: "<property=value>", desc: "A property too, where its name could be taken for something else" },
      { name: "title", type: "string", value: "<text>", desc: "The title" },
      { name: "icon", type: "string", value: "<icon>", desc: "An emoji, `pizza:blue`, `:custom:`, an address, an upload id, or none" },
      { name: "cover", type: "string", value: "<url|upload id>", desc: "The picture above it, or none" },
      { name: "skill", type: "string", value: "<on|off>", desc: "Make it a skill for agents, or an ordinary page again" },
      SILENT,
    ],
    examples: [`${BIN} page set <page> Status=Done Due=2026-05-01`, `${BIN} page set <page> --title "New title" --icon 🌿`],
    notes: ["Several values of one property: `Tags=a, b`; a person by name, email or `me`; a date and time `2026-05-01T14:30`, a span `2026-05-01 to 2026-05-03`"],
  },
  plan: async (parsed): Promise<WritePlan> => {
    const { names: words, set } = wordsOf(parsed);
    const pages = await several(words, "page");
    const skill = onOff("skill", flagString(parsed, "skill"));
    const first = pages[0] as { id: string; title?: string };
    const types = set.length ? (typesKept(first.id, set) ?? typesOf(dict(await base.call("rest-page", { path: { id: first.id } })).properties)) : {};
    // `icon=🌿` means the page's icon, unless the page has a property of that name.
    const look = (item: string): boolean => /^(icon|cover)=/i.test(item) && !Object.keys(types).some((name) => item.toLowerCase().startsWith(`${name.toLowerCase()}=`));
    const given = set.filter((item) => !look(item));
    const asked = (name: string): string | undefined => flagString(parsed, name) ?? set.find((item) => look(item) && item.toLowerCase().startsWith(`${name}=`))?.slice(name.length + 1);
    const [title, icon, cover] = [flagString(parsed, "title"), asked("icon"), asked("cover")];
    const values = given.length ? await propertyValues(given, types) : {};
    const iconNow = icon === undefined ? undefined : await iconValue(icon);
    const coverNow = cover === undefined ? undefined : coverValue(cover);
    const names = [...Object.keys(values), ...(title === undefined ? [] : ["title"]), ...(icon === undefined ? [] : ["icon"]), ...(cover === undefined ? [] : ["cover"])];
    if (!names.length && skill === undefined) usage("nothing to set", [`${BIN} page set <page> "<property>=<value>"`, "--title, --icon and --cover too"]);
    const body: Dict = {
      ...(given.length || title !== undefined ? { properties: { ...values, ...(title === undefined ? {} : { title: { title: title ? [{ type: "text", text: { content: title } }] : [] } }) } } : {}),
      ...(iconNow === undefined ? {} : { icon: iconNow }),
      ...(coverNow === undefined ? {} : { cover: coverNow }),
      ...quiet(flagBool(parsed, "silent")),
    };
    const steps = pages.flatMap((page): WriteStep[] => [
      ...(names.length ? [{ says: `set ${names.join(", ")} of ${say(page.id, page.title)}`, operation: "rest-page-update", input: { path: { id: page.id }, body } }] : []),
      ...(skill === undefined ? [] : [{ says: `${skill ? "make" : "no longer have"} ${say(page.id, page.title)} a skill`, operation: "mcp-update-page", input: { body: { page_id: page.id, command: "update_properties", is_skill: skill } } }]),
    ]);
    const wanted = { ...asShown(values), ...(title === undefined ? {} : { title }) };
    const target = pages.length === 1 ? say(first.id, first.title) : pages.map((page) => say(page.id, page.title)).join(", ");
    const shown = Object.entries({ ...Object.fromEntries(given.map((one) => [one.slice(0, one.indexOf("=")), one.slice(one.indexOf("=") + 1)])), ...(title === undefined ? {} : { title }), ...(icon === undefined ? {} : { icon }), ...(cover === undefined ? {} : { cover }), ...(skill === undefined ? {} : { skill: skill ? "on" : "off" }) });
    return {
      target,
      effect: `set ${shown.map(([name, value]) => `${name} to '${preview(value, 80)}'`).join(", ")}`,
      ...(steps.length === 1 ? { operation: (steps[0] as WriteStep).operation, input: (steps[0] as WriteStep).input as Dict } : { steps }),
      done: `changed ${pages.length === 1 ? target : plural(pages.length, "page")}`,
      sets: { ...wanted, ...(names.length ? {} : { skill: skill ? "on" : "off" }) },
      whole: true,
      after: (answer) => {
        if (dict(answer).object !== "page") return undefined;
        rememberTypes([dict(answer)]);
        return pageState(answer, names);
      },
      ...(names.length ? { read: async () => pageState(await base.call("rest-page", { path: { id: (pages.at(-1) as { id: string }).id } }), names) } : {}),
      check: `${BIN} page get ${short(first.id)} --props`,
    };
  },
});

// ---- look ----

const seen = (block: Dict | undefined, names: string[]): State => {
  const format = dict(block?.format);
  const parts = dict(format.page_section_visibility);
  const all: State = {
    font: str(format.page_font, "default"),
    small_text: format.page_small_text ? "on" : "off",
    full_width: format.page_full_width ? "on" : "off",
    lock: format.block_locked ? "on" : "off",
    contents: at(format, "page_floating_table_of_contents.state") === "off" ? "off" : "on",
    discussions: { section_hide: "hide", section_collapsed: "collapse" }[str(parts.comments)] ?? "show",
    inline_comments: parts.margin_comments === "minimal" ? "minimal" : "show",
    cover_position: format.page_cover_position === undefined ? "50" : String(Math.round(Number(format.page_cover_position) * 100)),
  };
  return Object.fromEntries(names.map((name) => [name, all[name] ?? ""]));
};

export const look = defineWrite(api, {
  spec: {
    path: "page look",
    summary: "Set how pages look: font, small text, full width, lock, table of contents, where comments show",
    positionals: [PAGES],
    flags: [
      { name: "font", type: "string", choices: ["default", "serif", "mono"], value: "<font>", desc: "The font of the page" },
      { name: "small", type: "string", value: "<on|off>", desc: "Small text" },
      { name: "full-width", type: "string", value: "<on|off>", desc: "Full width" },
      { name: "lock", type: "string", value: "<on|off>", desc: "Lock it against changes on the page" },
      { name: "contents", type: "string", value: "<on|off>", desc: "The floating table of contents" },
      { name: "discussions", type: "string", choices: ["show", "collapse", "hide"], value: "<how>", desc: "The discussions below the title" },
      { name: "inline-comments", type: "string", choices: ["show", "minimal"], value: "<how>", desc: "Comments beside the text" },
      { name: "cover-position", type: "int", value: "<0-100>", desc: "Which part of the cover shows: 0 is its bottom, 100 its top" },
    ],
    examples: [`${BIN} page look <page> --font serif --full-width on`, `${BIN} page look <page> --lock on`],
  },
  plan: async (parsed): Promise<WritePlan> => {
    const [pages, user] = await Promise.all([several(parsed.positionals, "page or database"), currentUser()]);
    const [small, wide, lock, contents] = ["small", "full-width", "lock", "contents"].map((name) => onOff(name, flagString(parsed, name)));
    const [font, talk, inline] = ["font", "discussions", "inline-comments"].map((name) => flagString(parsed, name));
    const cover = flagInt(parsed, "cover-position");
    const say_ = (on: boolean): string => (on ? "on" : "off");
    const sets: State = {
      ...(font ? { font } : {}),
      ...(small === undefined ? {} : { small_text: say_(small) }),
      ...(wide === undefined ? {} : { full_width: say_(wide) }),
      ...(lock === undefined ? {} : { lock: say_(lock) }),
      ...(contents === undefined ? {} : { contents: say_(contents) }),
      ...(talk ? { discussions: talk } : {}),
      ...(inline ? { inline_comments: inline } : {}),
      ...(cover === undefined ? {} : { cover_position: String(cover) }),
    };
    const names = Object.keys(sets);
    if (!names.length) usage("nothing to set", [`${BIN} page look <page> --font serif --small on --full-width on --lock on`]);
    const format: Dict = {
      ...(font ? { page_font: font === "default" ? null : font } : {}),
      ...(small === undefined ? {} : { page_small_text: small }),
      ...(wide === undefined ? {} : { page_full_width: wide }),
      ...(lock === undefined ? {} : { block_locked: lock, block_locked_by: user.id }),
      ...(contents === undefined ? {} : { page_floating_table_of_contents: { state: contents ? "minimal" : "off" } }),
      ...(cover === undefined ? {} : { page_cover_position: Math.min(100, Math.max(0, cover)) / 100 }),
    };
    const parts: Dict = { ...(talk ? { comments: `section_${talk === "collapse" ? "collapsed" : talk}` } : {}), ...(inline ? { margin_comments: inline === "minimal" ? "minimal" : "inline" } : {}) };
    const changes = pages.flatMap(({ id }): Change[] => [
      ...(Object.keys(format).length ? [{ table: "block", id, command: "update", path: ["format"], args: format }] : []),
      ...(Object.keys(parts).length ? [{ table: "block", id, command: "update", path: ["format", "page_section_visibility"], args: parts }] : []),
    ]);
    const target = pages.map((page) => say(page.id, page.title)).join(", ");
    return {
      target,
      effect: `set ${Object.entries(sets).map(([name, value]) => `${name.replace("_", " ")} to ${value}`).join(", ")}`,
      operation: "transact",
      input: { body: await transaction(changes, { touch: pages.map((page) => page.id), action: "pageLook.set" }) },
      done: `changed how ${pages.length === 1 ? target : `${pages.length} pages`} look${pages.length === 1 ? "s" : ""}`,
      sets,
      read: async () => {
        const states = (await readRecords(pages.map(({ id }) => ({ table: "block", id })))).map((block) => seen(block, names));
        // One that did not take the change is the one to show.
        return states.find((state) => names.some((name) => state[name] !== sets[name])) ?? (states[0] as State);
      },
      check: `${BIN} page get ${short((pages[0] as { id: string }).id)} --props`,
    };
  },
});

// ---- move, duplicate ----

/** Pages and databases with the records they are now; one that is not there ends the command before anything is sent. */
async function known(given: string[]): Promise<Array<{ id: string; table: "block" | "collection"; title: string; block: Dict }>> {
  const refs = await several(given);
  const records = await readRecords(refs.flatMap(({ id }) => [{ table: "block", id }, { table: "collection", id }]));
  const missing: string[] = [];
  const all = refs.flatMap(({ id }, i) => {
    const [block, collection] = [records[i * 2], records[i * 2 + 1]];
    const one = block ?? collection;
    if (!one) return missing.push(link(id)), [];
    return [{ id, table: block ? ("block" as const) : ("collection" as const), title: titleOf(one), block: one }];
  });
  // The title of a database stands in its data source.
  const nameless = all.filter((one) => one.table === "block" && /^collection_view/.test(str(one.block.type)));
  const sources = nameless.length ? await readRecords(nameless.map((one) => ({ table: "collection", id: str(one.block.collection_id, str(at(one.block, "format.collection_pointer.id"))) }))) : [];
  nameless.forEach((one, i) => (one.title = titleOf(sources[i])));
  if (missing.length) fail("NOT_FOUND", `no page or database, or not one this account can open: ${missing.join(", ")}`, ["Nothing was changed", 'Run `notion-axi search "<words>"` to find it by its words']);
  remember(all);
  return all;
}
const kindOf = (one: { table: string; block: Dict }): string => (one.table === "collection" ? "data source" : one.block.type === "folder" ? "folder" : /^collection_view/.test(str(one.block.type)) ? "database" : "page");
const inWords = (all: Awaited<ReturnType<typeof known>>): string => all.map((one) => say(one.id, one.title, kindOf(one))).join(", ");

export const move = defineWrite(api, {
  spec: {
    path: "page move",
    summary: "Move pages and databases below a page, into a database, to a teamspace or to the private pages",
    positionals: [PAGES],
    flags: [
      { name: "to", type: "string", value: "<parent>", required: true, desc: "A page, database, data source or teamspace, or private" },
      { name: "drop-properties", type: "boolean", desc: "Into a database: do not add the properties it lacks" },
    ],
    examples: [`${BIN} page move <page> --to "Projects"`, `${BIN} page move <page> <page> --to private`],
  },
  plan: async (parsed): Promise<WritePlan> => {
    const [all, parent] = await Promise.all([known(parsed.positionals), parentOf(flagString(parsed, "to"))]);
    if (parent.kind === "memory" || parent.kind === "draft") usage("--to is a page, a database, a teamspace or private");
    const ids = all.map((one) => one.id);
    const names = inWords(all);
    const wanted = parent.kind === "private" ? "space" : (parent.id as string);
    const read = async (): Promise<State> =>
      Object.fromEntries(
        (await readRecords(ids.map((id) => ({ table: "block", id })))).map((block, i) => {
          const there = parent.kind === "private" ? block?.parent_table === "space" : block?.parent_id === wanted;
          return [`'${all[i]?.title}'`, there ? `in ${parent.title}` : `in ${str(block?.parent_table, "?")} ${short(str(block?.parent_id))}`];
        }),
      );
    const shared = { target: names, effect: `move ${plural(all.length, "item")} to ${parent.title}`, done: `moved ${all.length === 1 ? names : plural(all.length, "item")} to ${parent.title}`, sets: Object.fromEntries(all.map((one) => [`'${one.title}'`, `in ${parent.title}`])), read, settle: true as const, check: `${BIN} page get ${short(ids[0] as string)}` };
    if (parent.kind === "teamspace") return { ...shared, operation: "transact", input: { body: await transaction([{ table: "team", id: parent.id as string, command: "insertChildrenAfter", path: ["team_pages"], args: { ids } }], { action: "moveTo.team" }) } };
    const new_parent = parent.kind === "page" ? { type: "page_id", page_id: parent.id } : parent.kind === "source" ? { type: "data_source_id", data_source_id: parent.id } : { type: "workspace" };
    return { ...shared, operation: "mcp-move-pages", input: { body: { page_or_database_ids: ids, new_parent, ...(flagBool(parsed, "drop-properties") ? { missing_properties: "omit" } : {}) } } };
  },
});

const copied = (answer: unknown): string => {
  const said = toolAnswer(answer);
  return str(said.page_id, str(said.id)) || needId(str(said.page_url, str(said.url)), "a page", `${BIN} page get`);
};

export const duplicate = defineWrite(api, {
  spec: {
    path: "page duplicate",
    summary: "Copy a page with everything in it, beside it or somewhere else, also translated",
    positionals: [PAGE],
    flags: [
      { name: "title", type: "string", value: "<text>", desc: "The title of the copy" },
      { name: "to", type: "string", value: "<parent>", desc: "Where the copy goes: a page, a database or private" },
      { name: "language", type: "string", value: "<language>", desc: "A translated copy (Notion AI)" },
      { name: "from-language", type: "string", value: "<language>", default: "English", desc: "What the page is written in" },
    ],
    examples: [`${BIN} page duplicate <page>`, `${BIN} page duplicate <page> --title "Plan for June" --to <page>`],
    notes: ["Notion fills a long copy over a few seconds"],
  },
  plan: async (parsed): Promise<WritePlan> => {
    const [{ id, title: known_ }, to] = await Promise.all([targetOf(parsed), flagString(parsed, "to") ? parentOf(flagString(parsed, "to")) : undefined]);
    const title = flagString(parsed, "title");
    const language = flagString(parsed, "language");
    if (to && !["page", "source", "private"].includes(to.kind)) usage("--to is a page, a database or private");
    const NEW_ID = "ID_OF_THE_COPY";
    const shared = { target: say(id, known_), whole: true, check: `${BIN} page get <copy>` };
    if (language) {
      const [spaceId, block] = await Promise.all([currentWorkspace().then((one) => one.id), needRecord("block", id)]);
      const table = to ? { page: "block", source: "collection", private: "space" }[to.kind as "page"] : str(block.parent_table);
      let key = "";
      return {
        ...shared,
        effect: `make a copy in ${language}${to ? ` in ${to.title}` : " beside it"}`,
        operation: "translate-copy",
        input: { body: { request: { source: { table: "block", id, spaceId }, destination: { type: table, parent: { table, id: to ? (to.id ?? spaceId) : str(block.parent_id), spaceId } }, options: { sourceLanguage: languageOf(flagString(parsed, "from-language") as string), targetLanguage: languageOf(language), allowRedundancy: false, excludeNavigableBlockChildren: false }, userAction: "translateBlockSubtree.page" }, forceMainCell: false } },
        done: `asked for a copy in ${language}`,
        after: (answer) => ((key = str(dict(answer).outputKey)), undefined),
        read: async () => {
          const made = str((await taskOutput(key, spaceId, 300_000)).targetBlockId);
          return { id: short(made), page: link(made) };
        },
      };
    }
    const steps: WriteStep[] = [{ says: "copy it", operation: "mcp-duplicate-page", input: { body: { page_id: id } } }];
    if (to) {
      const new_parent = to.kind === "page" ? { type: "page_id", page_id: to.id } : to.kind === "source" ? { type: "data_source_id", data_source_id: to.id } : { type: "workspace" };
      const input = (copy: string): { body: Dict } => ({ body: { page_or_database_ids: [copy], new_parent } });
      steps.push({ says: `move the copy to ${to.title}`, operation: "mcp-move-pages", input: input(NEW_ID), from: (answers) => input(copied(answers[0])) });
    }
    let copy = "";
    if (title !== undefined) {
      const input = (one: string): { path: Record<string, string>; body: Dict } => ({ path: { id: one }, body: { properties: { title: { title: [{ type: "text", text: { content: title } }] } } } });
      steps.push({ says: `call the copy '${title}'`, operation: "rest-page-update", input: input(NEW_ID), from: (answers) => input((copy = copied(answers[0]))) });
    }
    let made = "";
    const last = steps.at(-1) as WriteStep;
    const from = last.from;
    if (from) last.from = (answers) => ((made = copied(answers[0])), from(answers));
    return {
      ...shared,
      effect: [`copy it${to ? ` to ${to.title}` : " beside it"}`, ...(title === undefined ? [] : [`call the copy '${title}'`])].join(", "),
      ...(steps.length === 1 ? { operation: last.operation, input: last.input } : { steps }),
      done: `copied ${say(id, known_)}`,
      after: (answer) => {
        const one = made || copy || copied(answer);
        const name = title ?? (titleKept(id) ? `${titleKept(id)} (1)` : "");
        if (title) remember([{ id: one, title: name }]);
        return { id: short(one), page: link(one) };
      },
    };
  },
});

// ---- trash ----

export const pointers = async (all: Awaited<ReturnType<typeof known>>): Promise<Dict[]> => {
  const spaceId = (await currentWorkspace()).id;
  return all.map(({ table, id }) => ({ table, id, spaceId }));
};
const states = (all: Awaited<ReturnType<typeof known>>, map: unknown): State => Object.fromEntries(all.map((one) => {
  const now = record(map, one.table, one.id);
  return [`${kindOf(one)} '${one.title}' ${short(one.id)}`, !now ? "gone for good" : now.alive === false ? "in the trash" : "still there"];
}));

export const delete_ = defineWrite(trash, {
  spec: { path: "page delete", summary: "Move pages and databases to the trash", positionals: [PAGES], examples: [`${BIN} page delete <page>`, `${BIN} page delete <page> <page> <database>`] },
  noDiff: "the answer says of each one where it is now",
  plan: async (parsed): Promise<WritePlan> => {
    const all = await known(parsed.positionals);
    return { target: inWords(all), effect: `move ${plural(all.length, "item")} to the trash`, operation: "delete-records", input: { body: { records: await pointers(all), permanentlyDelete: false } }, done: `moved ${plural(all.length, "item")} to the trash`, sets: Object.fromEntries(Object.keys(states(all, {})).map((key) => [key, "in the trash"])), after: (answer) => states(all, dict(answer).recordMap), help: [`Undo: \`${BIN} page restore ${all.map((one) => short(one.id)).join(" ")}\``] };
  },
});

/** `page purge` and `trash purge` are one command: a thing is looked for in both places. */
export const purgeAs = (path: "page purge" | "trash purge") => defineWrite(trash, {
  spec: { path, summary: "Delete pages and databases for good, from the trash or from where they are", positionals: [PAGES], examples: [`${BIN} ${path} <page>`, `${BIN} ${path} <page> <page>`], notes: ["Nothing brings them back; `page delete` moves to the trash"] },
  noDiff: "the answer says of each one whether it is gone",
  plan: async (parsed): Promise<WritePlan> => {
    const all = await known(parsed.positionals);
    return { target: inWords(all), effect: `delete ${plural(all.length, "item")} for good`, operation: "delete-records", input: { body: { records: await pointers(all), permanentlyDelete: true } }, done: `deleted ${plural(all.length, "item")} for good`, sets: Object.fromEntries(Object.keys(states(all, {})).map((key) => [key, "gone for good"])), after: (answer) => states(all, dict(answer).recordMap) };
  },
});

export const restoreAs = (path: "page restore" | "trash restore") => defineWrite(trash, {
  spec: {
    path,
    summary: "Take pages and databases back out of the trash, to where they were",
    positionals: [PAGES],
    flags: [{ name: "private", type: "boolean", desc: "To the private pages instead, for one whose parent is gone for good" }],
    examples: [`${BIN} ${path} <page>`, `${BIN} ${path} <page> <database>`],
    notes: [`\`${BIN} trash\` lists what is there, with the ids`],
  },
  plan: async (parsed): Promise<WritePlan> => {
    const all = await known(parsed.positionals);
    const own = flagBool(parsed, "private");
    const one = all.length === 1 || own || all.some((item) => item.table === "collection") || all.length > 20;
    const spots = await pointers(all);
    const steps = spots.map((pointer, i): WriteStep => ({ says: `restore ${say(all[i]?.id as string, all[i]?.title)}`, operation: "restore-record", input: { body: { pointer, ...(own ? { deletedFromTrashRestorationOption: "restore_to_private" } : {}) } } }));
    const key = (item: (typeof all)[number]): string => `${kindOf(item)} '${item.title}' ${short(item.id)}`;
    return {
      target: inWords(all),
      effect: `restore ${plural(all.length, "item")}${own ? " to the private pages" : ""}`,
      ...(!one ? { operation: "mcp-restore-pages", input: { body: { page_ids: all.map((item) => item.id) } } } : steps.length === 1 ? { operation: "restore-record", input: (steps[0] as WriteStep).input } : { steps }),
      done: `restored ${plural(all.length, "item")}`,
      sets: Object.fromEntries(all.map((item) => [key(item), "restored"])),
      read: async () => {
        const now = await readRecords(all.map(({ table, id }) => ({ table, id })));
        return Object.fromEntries(all.map((item, i) => [key(item), !now[i] ? "gone for good" : now[i]?.alive === false ? "in the trash" : "restored"]));
      },
      settle: true,
      check: `${BIN} page get ${short(all[0]?.id as string)}`,
    };
  },
});

// ---- template, verification, notifications, wiki ----

export const template = defineWrite(api, {
  spec: {
    path: "page template",
    summary: "Fill a page from a template: a template's id, any page, or the default template of its database",
    positionals: [PAGE, { name: "template", desc: "Its id or link, or `default`", required: true }],
    flags: [{ name: "erase", type: "boolean", desc: "Take out what the page holds now first" }, SILENT],
    examples: [`${BIN} page template <page> <template>`, `${BIN} page template <page> default --erase`],
    notes: ["Notion adds the content a moment later"],
  },
  noDiff: "the content comes after the answer; `page get` shows it",
  plan: async (parsed): Promise<WritePlan> => {
    const [{ id, title }, from] = await Promise.all([targetOf(parsed), parsed.positionals[1] === "default" ? undefined : targetOf(parsed, 1)]);
    const erase = flagBool(parsed, "erase");
    return {
      target: say(id, title),
      effect: `${erase ? "empty it and " : ""}fill it from ${from ? `template ${say(from.id, from.title)}` : "the default template of its database"}`,
      operation: "rest-page-update",
      input: { path: { id }, body: { template: from ? { type: "template_id", template_id: from.id, timezone: zone() } : { type: "default", timezone: zone() }, ...(erase ? { erase_content: true } : {}), ...quiet(flagBool(parsed, "silent")) } },
      done: `filled ${say(id, title)} from the template`,
      help: [`\`${BIN} page get ${short(id)}\` in a moment`],
    };
  },
});

export const verify = defineWrite(api, {
  spec: {
    path: "page verify",
    summary: "Mark a page as verified, for some days or without an end, or take the mark away",
    positionals: [PAGE],
    flags: [{ name: "days", type: "int", value: "<n>", desc: "Verified for this many days" }, { name: "off", type: "boolean", desc: "No longer verified" }],
    examples: [`${BIN} page verify <page> --days 90`, `${BIN} page verify <page> --off`],
    notes: ["Pages of a wiki have it on every plan, other pages on the Business plan"],
  },
  noDiff: "`page get --props` shows the state of a page in a wiki or a database",
  plan: async (parsed): Promise<WritePlan> => {
    const { id, title } = await targetOf(parsed);
    const [days, off] = [flagInt(parsed, "days"), flagBool(parsed, "off")];
    if (off && days !== undefined) usage("--off takes no --days");
    const state = off ? "unverified" : `verified${days === undefined ? "" : ` for ${plural(days, "day")}`}`;
    return { target: say(id, title), effect: `mark it as ${state}`, operation: "mcp-update-page", input: { body: { page_id: id, command: "update_verification", verification_status: off ? "unverified" : "verified", ...(days === undefined ? {} : { verification_expiry_days: days }) } }, done: `marked ${say(id, title)} as ${state}`, sets: { verification: state } };
  },
});

const NOTIFY = {
  all: { following: true, comments: "all", property_updates: "all", other: true },
  important: { following: true, comments: "all", property_updates: "important", other: true },
  comments: { following: true, comments: "all", property_updates: "off", other: true },
  mentions: { following: false, comments: "replies", property_updates: "off", other: false },
} as const;

/** The setting of one person for one page has an id made of the two: the page builds it the same way. */
export function followId(user: string, page: string): string {
  const bytes = createHash("md5").update(user + page).digest();
  bytes[6] = ((bytes[6] as number) & 15) | 64;
  bytes[8] = ((bytes[8] as number) & 63) | 128;
  const hex = bytes.toString("hex");
  return [hex.slice(0, 8), hex.slice(8, 12), hex.slice(12, 16), hex.slice(16, 20), hex.slice(20)].join("-");
}

export const notify = defineWrite(api, {
  spec: {
    path: "page notify",
    summary: "Choose what you are notified of on a page",
    positionals: [PAGE, { name: "what", desc: "all (comments and property changes, for a row), important (its main properties), comments, or mentions (only replies and mentions of you)", required: true }],
    examples: [`${BIN} page notify <page> comments`, `${BIN} page notify <row> all`],
  },
  plan: async (parsed): Promise<WritePlan> => {
    const what = parsed.positionals[1] as keyof typeof NOTIFY;
    if (!(what in NOTIFY)) usage(`'${what}' is no choice`, [`They are: ${Object.keys(NOTIFY).join(", ")}`]);
    const [{ id, title }, user, workspace] = await Promise.all([targetOf(parsed), currentUser(), currentWorkspace()]);
    const follow = followId(user.id, id);
    const { following, ...settings } = NOTIFY[what];
    const stateOf = (one: Dict | undefined): State => {
      const now = dict(one?.follow_settings);
      const hit = Object.entries(NOTIFY).find(([, set_]) => Boolean(one?.following) === set_.following && now.comments === set_.comments && now.property_updates === set_.property_updates);
      return { notify: hit?.[0] ?? (one ? "comments" : "mentions") };
    };
    const old = await readRecord("follow", follow);
    const args = { ...(old ?? {}), id: follow, user_id: user.id, navigable_block_id: id, following, follow_settings: { ...settings, mentions: true, explicitly_set_by_user: true }, created_time: old?.created_time ?? Date.now(), space_id: workspace.id, version: Number(old?.version ?? 0) + 1 };
    return {
      target: say(id, title),
      effect: `notify you of ${what}`,
      operation: "transact",
      input: { body: await transaction([{ table: "follow", id: follow, command: "set", args }], { action: "follow.set" }) },
      done: `set the notifications of ${say(id, title)}`,
      sets: { notify: what },
      first: stateOf(old),
      noop: (before) => (before.notify === what && dict(old?.follow_settings).explicitly_set_by_user ? `it already notifies you of ${what}` : undefined),
      read: async () => stateOf(await readRecord("follow", follow)),
    };
  },
});

/** What the page makes of a page when it is turned into a wiki: a data source that holds the tree below it, with three views. */
export const wiki = defineWrite(api, {
  spec: {
    path: "page wiki",
    summary: "Turn a page into a wiki, whose pages have an owner and can be verified; or a wiki back into a page",
    positionals: [PAGE],
    flags: [{ name: "undo", type: "boolean", desc: "Make it an ordinary page again" }],
    examples: [`${BIN} page wiki <page>`, `${BIN} page wiki <page> --undo`],
  },
  plan: async (parsed): Promise<WritePlan> => {
    const undo = flagBool(parsed, "undo");
    const [{ id }, { id: spaceId }, user] = await Promise.all([targetOf(parsed), currentWorkspace(), currentUser()]);
    const block = await needRecord("block", id);
    const format = dict(block.format);
    const stateOf = (one: Dict | undefined): State => ({ wiki: dict(one?.format).app_config_uri === WIKI ? "yes" : "no" });
    const first = stateOf(block);
    const source = str(block.collection_id, str(at(format, "collection_pointer.id")));
    const old = source ? await readRecord("collection", source) : undefined;
    const title = old ? titleOf(old) : titleOf(block);
    if (first.wiki === "no" && block.type !== "page") usage("only a page can be turned into a wiki");
    const read = async (): Promise<State> => stateOf(await readRecord("block", id));
    const shared = { target: say(id, title), first, read, sets: { wiki: undo ? "no" : "yes" }, noop: (before: State) => (before.wiki === (undo ? "no" : "yes") ? `${say(id, title)} is ${undo ? "no" : "already a"} wiki` : undefined), check: `${BIN} page get ${short(id)}` };
    const touch = { touch: [id], action: undo ? "actionRegistry.undoTurnIntoAction.wiki" : "actionRegistry.turnIntoAction.wiki" };
    if (undo) {
      const changes: Change[] = [
        { table: "block", id, command: "update", args: { type: "page" } },
        { table: "block", id, command: "update", path: ["format"], args: { app_config_uri: null, app_uri_map: null, app_id: null, collection_pointer: null, collection_pointers: null, page_cover: old?.cover ?? null, page_cover_position: at(old, "format.collection_cover_position") ?? null } },
        { table: "block", id, command: "set", path: ["properties", "title"], args: old?.name ?? [[title]] },
        { table: "block", id, command: "update", args: { collection_id: null } },
        ...list(block.view_ids).flatMap((view): Change[] => [{ table: "block", id, command: "listRemove", path: ["view_ids"], args: { id: view } }, { table: "collection_view", id: str(view), command: "update", args: { alive: false } }]),
        ...(source ? [{ table: "collection", id: source, command: "update", args: { alive: false } }] : []),
      ];
      const body = await transaction(changes, touch);
      // The page's menu marks it so, and Notion turns no database into a page without the mark.
      body.transactions = dicts(body.transactions).map((one) => ({ ...one, isUndoTransaction: true }));
      return { ...shared, effect: "turn the wiki into a page; its views and properties go, the pages stay", operation: "transact", input: { body }, done: `turned ${say(id, title)} into a page` };
    }
    const [collection, home, all, own] = [randomUUID(), randomUUID(), randomUUID(), randomUUID()] as [string, string, string, string];
    const [tags, edited] = ["tagS", "eDit"];
    const pointer = { table: "collection", id: collection, spaceId };
    const now = Date.now();
    const properties = [["title", 300], ["verification_owner", 150], ["verification", 150], [tags, 150], [edited, 250]].map(([property, width]) => ({ visible: true, property, width }));
    const by = { created_by_id: user.id, created_by_table: "notion_user", created_time: now, last_edited_by_id: user.id, last_edited_by_table: "notion_user", last_edited_time: now };
    const view = (one: string, type: string, name: string, more: Dict, query2?: Dict): Change => ({ table: "collection_view", id: one, command: "set", args: { id: one, version: 0, type, name, parent_id: id, parent_table: "block", space_id: spaceId, alive: true, format: { collection_pointer: pointer, ...more }, ...(query2 ? { query2 } : {}) } });
    const newest = { sort: [{ property: edited, direction: "descending" }] };
    const changes: Change[] = [
      {
        table: "collection",
        id: collection,
        command: "set",
        args: {
          id: collection,
          version: 0,
          name: at(block, "properties.title") ?? [[title]],
          ...(format.page_icon ? { icon: format.page_icon } : {}),
          ...(format.page_cover ? { cover: format.page_cover } : {}),
          parent_id: id,
          parent_table: "block",
          space_id: spaceId,
          alive: true,
          ...by,
          schema: {
            title: { name: "Page", type: "title" },
            verification_owner: { name: "Owner", type: "person", default: "created_by" },
            verification: { name: "Verification", type: "verification", verifier_property: "verification_owner" },
            [tags]: { name: "Tags", type: "multi_select", options: [] },
            [edited]: { name: "Last edited time", type: "last_edited_time", date_format: "relative" },
          },
          format: {
            collection_mode: { type: "page_tree", root_page_pointer: { table: "block", id, spaceId } },
            app_config_uri: "notion://wiki_collection",
            property_visibility: [{ property: edited, visibility: "hide" }, ...[tags, "verification_owner", "verification"].map((property) => ({ property, visibility: "show" }))],
            collection_page_properties: properties,
            ...(format.page_cover_position === undefined ? {} : { collection_cover_position: format.page_cover_position }),
          },
        },
      },
      { table: "block", id, command: "update", args: { type: "collection_view_page", collection_id: collection, view_ids: [home, all, own] } },
      { table: "block", id, command: "update", path: ["format"], args: { collection_pointer: pointer, collection_pointers: [pointer], app_config_uri: WIKI, app_uri_map: { "notion://wiki_collection": collection }, app_id: randomUUID() } },
      view(home, "page", "Home", { page_pointer: { id, spaceId, table: "block" } }),
      view(all, "table", "All pages", { table_properties: properties }, newest),
      view(own, "table", "Pages I own", { table_properties: properties, property_filters: [{ id: randomUUID(), filter: { filter: { value: { type: "relative", value: "me" }, operator: "person_contains" }, property: "verification_owner" } }] }, newest),
    ];
    return { ...shared, effect: "turn the page into a wiki", operation: "transact", input: { body: await transaction(changes, touch) }, done: `turned ${say(id, title)} into a wiki` };
  },
});

export const purge = purgeAs("page purge");
export const restore = restoreAs("page restore");
