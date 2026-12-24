import { randomUUID } from "node:crypto";
import { at, cursorView, defineWrite, dict, dicts, fail, flagBool, flagString, head, isDict, list, moves, oneLine, pageFlags, pagePaging, str, usage, view, walkPages, type Command, type Dict, type Output, type State, type WritePlan } from "axi-site-kit";
import { parseRef, short } from "../../ids.ts";
import { recordsOf, titleOf } from "../../records.ts";
import { site } from "../../site.ts";
import { currentWorkspace } from "../../workspace.ts";
import { api } from "./api.ts";
import { same } from "../../names.ts";

const BIN = "notion-axi";
const PAGE = "https://app.notion.com/agents";
const AGENT = { name: "agent", desc: "Id or exact name of the agent", required: true };
const AGENTS = { ...AGENT, desc: "Ids or exact names", variadic: true };
const when = (text: unknown): string => str(text).slice(0, 16).replace("T", " ");

/** Notion opens the agents of the official API to Business plans; the plain list of the page works on every plan. */
const needsPlan = (error: unknown): boolean => error instanceof Error && /business plan/i.test(error.message);

/** `notion_ai` is the personal agent; else an id, a link or the exact name. */
export async function agentId(text: string): Promise<string> {
  if (/^(me|notion[_ ]?ai)$/i.test(text)) return "notion_ai";
  const ref = parseRef(text);
  if (ref) return ref.id;
  const rows = dicts(dict(await api.call("rest-agents", { body: { query: text, page_size: 50 } })).results).filter((one) => same(str(one.name), text));
  if (rows.length === 1) return str(rows[0]?.id);
  return fail(rows.length ? "VALIDATION_ERROR" : "NOT_FOUND", rows.length ? `${rows.length} agents are called '${text}'` : `no agent '${text}'`, rows.length ? rows.map((one) => `${short(str(one.id))}: ${str(one.description, "no description")}`) : [`Run \`${BIN} agent list\` for the agents`]);
}

const wire = (id: string): string => (id === "notion_ai" ? id : short(id));

export const agents: Command = {
  spec: {
    path: "agent list",
    summary: "List the agents of the workspace",
    positionals: [{ name: "words", desc: "Words in the name or description", variadic: true }],
    flags: [
      { name: "type", type: "string", value: "<type>", desc: "Only this type, as the site names it: custom_agent" },
      { name: "sort", type: "string", value: "<by>", desc: "`created` or `run`, newest first" },
      { name: "deleted", type: "boolean", desc: "Deleted ones too" },
      ...pageFlags("up to 100 agents"),
    ],
    examples: [`${BIN} agent list`, `${BIN} agent list triage --sort run`],
    kind: "read",
    screen: "list",
  },
  run: async (parsed) => {
    const query = parsed.positionals.join(" ").trim();
    const [type, sort] = [flagString(parsed, "type"), flagString(parsed, "sort")];
    const by = sort ? ({ created: "created_time", run: "last_run_at" }[sort] ?? usage(`--sort is 'created' or 'run', not '${sort}'`)) : undefined;
    const deleted = flagBool(parsed, "deleted");
    const { limit, after } = pagePaging(parsed);
    const common = { name: "agents", noun: "agent", view: view(query ? `agents with '${query}'` : "agents of the workspace"), page: PAGE, open: `${BIN} agent show <id>`, moreCommand: `${BIN} agent list${query ? ` ${query}` : ""}${sort ? ` --sort ${sort}` : ""}` };
    try {
      const walked = await walkPages(site, {
        list: `agents ${query} ${type ?? ""} ${sort ?? ""} ${deleted}`,
        limit,
        after,
        ask: async (cursor) => dict(await api.call("rest-agents", { body: { page_size: 100, ...(query ? { query } : {}), ...(type ? { filter: { property: "agent_type", string: { equals: type } } } : {}), ...(by ? { sorts: [{ property: by, direction: "descending" }] } : {}), ...(deleted ? { include_deleted: true } : {}), ...(cursor ? { start_cursor: cursor } : {}) } })),
        rows: (page) => dicts(page.results),
        id: (row) => str(row.id),
        next: (page) => (page.has_more ? str(page.next_cursor) || undefined : undefined),
      });
      return cursorView({ ...common, rows: walked.rows.map((one) => ({ name: oneLine(str(one.name)), state: str(one.status), last_run: when(one.last_run_at), about: oneLine(str(one.description)).slice(0, 80), id: wire(str(one.id)) })), after, next: walked.next, extra: { times: "UTC" } });
    } catch (error) {
      if (!needsPlan(error)) throw error;
      const answer = dict(await api.call("ai-custom", { body: { spaceId: (await currentWorkspace()).id, filter: "all", ...(query ? { searchQuery: query } : {}), ...(deleted ? { includeDeleted: true } : {}) } }));
      const known = recordsOf(answer.recordMap, "workflow");
      const rows = list(answer.agentIds).map(String).map((id) => ({ name: titleOf(known.find((one) => one.id === id)), id: short(id) }));
      return cursorView({ ...common, rows, after: undefined, next: undefined, extra: { plan: "custom agents need a Business plan" }, help: [`\`${BIN} agent ask "<question>"\` asks Notion AI itself`] });
    }
  },
};

const DAY = /^\d{4}-\d\d-\d\d$/;
const seconds = (text: string, end: boolean, flag: string): number => (DAY.test(text) ? Date.parse(`${text}T${end ? "23:59:59" : "00:00:00"}Z`) / 1000 : usage(`${flag} takes a day such as 2026-12-01, not '${text}'`));

export const show: Command = {
  spec: {
    path: "agent show",
    summary: "Show an agent: state, model, triggers, connections, credits and runs",
    positionals: [AGENT],
    flags: [
      { name: "since", type: "string", value: "<day>", desc: "Credits and runs from this day on; default: the billing period" },
      { name: "until", type: "string", value: "<day>", desc: "Credits and runs up to this day" },
    ],
    examples: [`${BIN} agent show <agent>`, `${BIN} agent show <agent> --since 2026-12-01`],
    kind: "read",
    screen: "item",
  },
  run: async (parsed): Promise<Output> => {
    const id = await agentId(parsed.positionals[0] as string);
    const [since, until] = [flagString(parsed, "since"), flagString(parsed, "until")];
    const window = { ...(since ? { start_time: seconds(since, false, "--since") } : {}), ...(until ? { end_time: seconds(until, true, "--until") } : {}) };
    const [one = {}, did = {}]: Dict[] = await Promise.all([api.call("rest-agent", { path: { id }, query: { verbose: true } }).then(dict), id === "notion_ai" ? {} : api.call("rest-agent-insights", { path: { id }, query: window }).then(dict)]);
    const shown = wire(id);
    return {
      ...head(view(`agent '${str(one.name)}'`), { page: PAGE }),
      id: shown,
      state: `${str(one.status)}${one.pause_reason ? `: ${str(one.pause_reason)}` : ""}`,
      ...(one.description ? { about: str(one.description) } : {}),
      model: str(at(one, "model.id"), str(at(one, "model.mode"), "auto")),
      ...(one.instructions_page_id ? { instructions: `page ${short(str(one.instructions_page_id))}` } : {}),
      ...(list(one.triggers).length ? { triggers: list(one.triggers) } : {}),
      ...(list(one.connections).length ? { connections: list(one.connections) } : {}),
      ...(one.last_run_at ? { last_run: when(one.last_run_at) } : {}),
      ...("runs_completed" in did ? { runs: did.runs_completed, credits_used: did.total_credits_used } : {}),
      credit_limit: str(did.credit_limit ?? one.credit_limit, "none"),
      ...moves([
        { action: "ask it", command: `${BIN} agent run ${shown} "<message>"` },
        { action: "its sessions", command: `${BIN} agent sessions --agent ${shown}` },
        { action: one.status === "active" ? "stop it" : "start it", command: `${BIN} agent set ${shown} ${one.status === "active" ? "--off" : "--on"}` },
        { action: "delete it", command: `${BIN} agent delete ${shown}` },
      ]),
    } as Output;
  },
};

const stateOf = (answer: unknown): State | undefined => {
  const one = dict(answer);
  return one.id ? { ...(one.name === undefined ? {} : { name: str(one.name) }), ...(one.status === undefined ? {} : { state: str(one.status) }) } : undefined;
};

/** One change to several agents is one request of the site, which it works on by itself. */
const batch = (ids: string[], operations: Dict[], words: { effect: string; done: string }): WritePlan => ({
  target: `${ids.length} agents`,
  ...words,
  operation: "rest-agent-batch",
  input: { body: { operations } },
  whole: true,
  after: (answer) => (dict(answer).id ? { task: str(dict(answer).id), state: str(dict(answer).status) } : undefined),
  help: [`\`${BIN} agent task <task>\` says how far it is`],
});

export const set: Command = defineWrite(api, {
  spec: {
    path: "agent set",
    summary: "Change agents: on or off, name, description, model, credit limit, favorite",
    positionals: [AGENTS],
    flags: [
      { name: "on", type: "boolean", desc: "It works when its triggers fire" },
      { name: "off", type: "boolean", desc: "It rests" },
      { name: "limit", type: "string", value: "<credits>", desc: "Credits it may use in a period; `none` for no limit" },
      { name: "name", type: "string", value: "<name>", desc: "Its name" },
      { name: "about", type: "string", value: "<text>", desc: "Its description" },
      { name: "model", type: "string", value: "<id>", desc: "Id of a model, or `auto`" },
      { name: "favorite", type: "string", value: "<yes|no>", desc: "In your favorites" },
    ],
    examples: [`${BIN} agent set <agent> --off`, `${BIN} agent set <agent> <agent> --limit 100`],
  },
  noDiff: "`agent show <agent>` prints it before the change",
  plan: async (parsed) => {
    const [on, off, limit, name, about, model, favorite] = [flagBool(parsed, "on"), flagBool(parsed, "off"), flagString(parsed, "limit"), flagString(parsed, "name"), flagString(parsed, "about"), flagString(parsed, "model"), flagString(parsed, "favorite")];
    if (on && off) usage("--on and --off at once");
    if (favorite && !/^(yes|no)$/.test(favorite)) usage(`--favorite is yes or no, not '${favorite}'`);
    const cap = limit === undefined ? undefined : limit === "none" ? null : /^\d+$/.test(limit) ? Number(limit) : usage(`--limit is a whole number or 'none', not '${limit}'`);
    const status = on ? "active" : off ? "disabled" : undefined;
    const body: Dict = { ...(status ? { status } : {}), ...(name ? { name } : {}), ...(about === undefined ? {} : { description: about }), ...(model ? { model: model === "auto" ? { mode: "auto" } : { mode: "pinned", id: model } } : {}), ...(favorite ? { is_favorited: favorite === "yes" } : {}) };
    const parts = [status ? (on ? "turn it on" : "turn it off") : "", cap === undefined ? "" : cap === null ? "take its credit limit away" : `limit it to ${cap} credits`, name ? `call it '${name}'` : "", about === undefined ? "" : "change its description", model ? `use the model ${model}` : "", favorite ? (favorite === "yes" ? "put it in the favorites" : "take it out of the favorites") : ""].filter(Boolean);
    if (!parts.length) usage("say what to change", [`${BIN} agent set <agent> --off`]);
    const ids = await Promise.all(parsed.positionals.map(agentId));
    const effect = parts.join(", ");
    if (ids.length > 1) {
      if (Object.keys(body).some((key) => key !== "status")) usage("several agents at once take --on, --off and --limit only");
      return batch(ids, ids.flatMap((id) => [...(status ? [{ action: "update_status", agent_id: id, fields: { status } }] : []), ...(cap === undefined ? [] : [{ action: "update_credit_limit", agent_id: id, fields: { credit_limit: cap } }])]), { effect, done: "Notion is changing them" });
    }
    const id = ids[0] as string;
    const steps = [
      ...(Object.keys(body).length ? [{ says: parts.filter((part) => !/limit/.test(part)).join(", "), operation: "rest-agent-update", input: { path: { id }, body } }] : []),
      ...(cap === undefined ? [] : [{ says: cap === null ? "take its credit limit away" : `limit it to ${cap} credits`, operation: "rest-agent-limit", input: { path: { id }, body: { credit_limit: cap } } }]),
    ];
    return {
      target: `agent ${wire(id)}`,
      effect,
      done: "changed the agent",
      steps,
      sets: { ...(name ? { name } : {}), ...(status ? { state: status } : {}), ...(cap === undefined ? {} : { credit_limit: String(cap ?? "none") }), ...(about === undefined ? {} : { about }), ...(model ? { model } : {}), ...(favorite ? { favorite } : {}) },
      ...(cap === undefined && !about && !model && !favorite ? { after: stateOf } : {}),
      check: `${BIN} agent show ${wire(id)}`,
    };
  },
});

export const remove: Command = defineWrite(api, {
  spec: { path: "agent delete", summary: "Delete agents", positionals: [AGENTS], examples: [`${BIN} agent delete <agent>`] },
  noDiff: "`agent show <agent>` prints it before",
  plan: async (parsed) => {
    const ids = await Promise.all(parsed.positionals.map(agentId));
    if (ids.length > 1) return batch(ids, ids.map((id) => ({ action: "delete", agent_id: id })), { effect: "delete them", done: "Notion is deleting them" });
    const id = ids[0] as string;
    return { target: `agent ${wire(id)}`, effect: "delete it", done: "deleted the agent", operation: "rest-agent-delete", input: { path: { id } }, sets: { state: "deleted" }, check: `${BIN} agent list --deleted` };
  },
});

export const task: Command = {
  spec: { path: "agent task", summary: "Say how far a change to several agents is", positionals: [{ name: "task", desc: "The id `agent set` or `agent delete` printed", required: true }], examples: [`${BIN} agent task <task>`], kind: "read", screen: { none: "a job of the site, not a page" } },
  run: async (parsed) => {
    const one = dict(await api.call("rest-agent-task", { path: { id: parsed.positionals[0] as string } }));
    return { task: parsed.positionals[0] as string, state: str(one.status), ...(isDict(one.error) ? { error: str(one.error.message) } : {}), ...(isDict(one.result) ? { result: one.result } : {}), ...(one.poll_after_seconds ? { ask_again_in: `${str(one.poll_after_seconds)} s` } : {}) } as Output;
  },
};

export const templates: Command = {
  spec: { path: "agent templates", summary: "List the templates for custom agents", examples: [`${BIN} agent templates`], kind: "read", screen: "list" },
  run: async () => {
    const rows = dicts(dict(await api.call("ai-templates", { body: { spaceId: (await currentWorkspace()).id, locale: "en-US" } })).templates).map((one) => ({ title: str(one.title), about: str(one.description), id: str(one.id) }));
    return cursorView({ name: "templates", noun: "template", view: view("templates for custom agents"), page: PAGE, open: `${BIN} agent create <id>`, rows, after: undefined, next: undefined, moreCommand: `${BIN} agent templates` });
  },
};

const newAgent = (answer: unknown): State | undefined => {
  const id = str(at(answer, "workflow.id"), str(at(answer, "workflow.value.id")));
  return id ? { agent: short(id) } : undefined;
};

export const create: Command = defineWrite(api, {
  spec: { path: "agent create", summary: "Make a custom agent from a template, or as a copy of another one", positionals: [{ name: "template", desc: "Id of `agent templates`" }], flags: [{ name: "copy", type: "string", value: "<agent>", desc: "Copy this agent instead" }], examples: [`${BIN} agent create <template>`, `${BIN} agent create --copy <agent>`], notes: ["It needs a Business plan"] },
  noDiff: "a new agent has no state before",
  plan: async (parsed) => {
    const [template, copy] = [parsed.positionals[0], flagString(parsed, "copy")];
    if (Boolean(template) === Boolean(copy)) usage("name one template, or --copy <agent>", [`Run \`${BIN} agent templates\` for the templates`]);
    const { id: spaceId } = await currentWorkspace();
    const common = { check: `${BIN} agent list`, help: [`\`${BIN} agent set <agent> --on\` turns it on`] };
    if (template) return { ...common, whole: true, after: newAgent, target: `template ${template}`, effect: "make an agent from it", done: "made the agent", operation: "ai-from-template", input: { body: { spaceId, templateId: template, locale: "en-US", clientRequestId: randomUUID() } } };
    const id = await agentId(copy as string);
    const fresh = randomUUID();
    return { ...common, target: `agent ${wire(id)}`, effect: "copy it", done: "Notion is copying the agent", sets: { agent: short(fresh) }, operation: "ai-duplicate", input: { body: { workflowPointer: { table: "workflow", id, spaceId }, targetSpaceId: spaceId, targetWorkflowId: fresh, addToFavorites: false } } };
  },
});

