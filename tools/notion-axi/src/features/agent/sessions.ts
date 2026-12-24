import { readFile } from "node:fs/promises";
import { basename } from "node:path";
import { at, cursorView, defineWrite, dict, dicts, fail, flagBool, flagInt, flagList, flagString, head, list, moves, oneLine, pageFlags, pagePaging, str, truncate, usage, view, walkPages, type Command, type Dict, type Output, type State } from "axi-site-kit";
import { short } from "../../ids.ts";
import { site } from "../../site.ts";
import { wordsGiven } from "../../target.ts";
import { agentId } from "./agents.ts";
import { api } from "./api.ts";

const BIN = "notion-axi";
const PAGE = "https://app.notion.com/agents";
const SESSION = { name: "session", desc: "Id of the session", required: true };
const when = (text: unknown): string => str(text).slice(0, 16).replace("T", " ");
const TYPES: Record<string, string> = { png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", gif: "image/gif", webp: "image/webp", pdf: "application/pdf", csv: "text/csv", txt: "text/plain", md: "text/markdown", json: "application/json" };

interface Event {
  at: string;
  who: string;
  text: string;
}

/** One event of a session as a line; an event without words of its own has none. */
function eventOf(one: Dict): Event | undefined {
  const type = str(one.type);
  const text = dicts(one.content).map((piece) => str(piece.text, piece.name ? `[file ${str(piece.name)}]` : "")).join("").trim();
  const base = { at: when(one.created_at) };
  if (type === "user.message") return { ...base, who: "you", text };
  if (type === "agent.message") return { ...base, who: "agent", text };
  if (type === "agent.tool_use") return { ...base, who: "tool", text: str(one.tool_name) };
  if (type !== "session.status") return undefined;
  const asks = dicts(one.required_actions).map((action) => `${str(action.title)} (action ${str(action.action_id)}: ${dicts(action.options).map((option) => str(option.option_id, str(option.id))).join(" or ") || "approve or reject"})`);
  return { ...base, who: "session", text: [str(one.status), ...asks].join(": ") };
}

const eventsOf = async (id: string, order: "ascending" | "descending", count: number, cursor?: string): Promise<Dict> =>
  dict(await api.call("rest-session-events", { path: { id }, body: { sorts: [{ property: "sequence", direction: order }], page_size: count, ...(cursor ? { start_cursor: cursor } : {}) } }));

const settled = (status: string): boolean => status !== "queued" && status !== "in_progress";
const moment = (day: string, end: string, flag: string): string => (/^\d{4}-\d\d-\d\d$/.test(day) ? `${day}${end}` : usage(`${flag} takes a day such as 2026-12-01, not '${day}'`));
const pause = (ms: number): Promise<void> => new Promise((done) => setTimeout(done, ms));

/** Wait for the agent, then give its last words or what it asks for. */
async function outcomeOf(id: string, first: string, waits: number): Promise<State> {
  const until = Date.now() + waits * 1000;
  let status = first;
  while (!settled(status) && Date.now() < until) {
    await pause(2000);
    status = str(dict(await api.call("rest-session", { path: { id } })).status);
  }
  const state: State = { session: id, state: status };
  if (!settled(status)) return state;
  const events = dicts((await eventsOf(id, "descending", 20)).results).map(eventOf).filter((one): one is Event => one !== undefined);
  const said = events.find((one) => one.who === "agent")?.text;
  const asks = status === "requires_action" ? events.find((one) => one.who === "session")?.text : undefined;
  return { ...state, ...(said ? { answer: said } : {}), ...(asks ? { asks } : {}) };
}

const WAIT = { name: "wait", type: "int" as const, value: "<seconds>", desc: "How long to wait for the answer; default 120, 0 not at all" };

/** Send one message to a session and print what came of it. */
const sending = (spec: Command["spec"], bodyOf: (parsed: Parameters<Command["run"]>[0]) => Promise<{ body: Dict; target: string; effect: string; files?: string[] }>): Command =>
  defineWrite(api, {
    spec,
    plan: async (parsed) => {
      const { body, target, effect, files = [] } = await bodyOf(parsed);
      const waits = flagInt(parsed, "wait") ?? 120;
      const data = await Promise.all(files.map(async (path) => ({ name: basename(path), type: TYPES[path.split(".").pop()?.toLowerCase() ?? ""] ?? "application/octet-stream", data: await readFile(path).catch(() => fail("IO_ERROR", `could not read ${path}`)) })));
      const uploads = data.flatMap((file, i) => {
        const files_ = { files: { file } };
        return [
          { says: `ask for a place for ${file.name}`, operation: "rest-agent-upload", input: { body: { filename: file.name, content_type: file.type } } },
          { says: `upload ${file.name}`, operation: "rest-agent-upload-send", input: { path: { id: "(the id of the upload)" }, ...files_ }, from: (answers: unknown[]) => ({ path: { id: str(at(answers[2 * i], "id")) }, ...files_ }) },
        ];
      });
      const attached = (idOf: (i: number) => string): Dict => (data.length ? { attachments: data.map((file, i) => ({ type: "file_upload", file_upload: { id: idOf(i) }, name: file.name })) } : {});
      let sent: Dict = {};
      return {
        target,
        effect,
        done: "sent it",
        steps: [...uploads, { says: effect, operation: "rest-session-send", input: { body: { ...body, ...attached(() => "(the id of the upload)") } }, from: (answers) => ({ body: { ...body, ...attached((i) => str(at(answers[2 * i], "id"))) } }) }],
        whole: true,
        after: (answer) => {
          sent = dict(answer);
          return waits > 0 ? undefined : { session: str(sent.id), state: str(sent.status) };
        },
        read: async () => (sent.id ? outcomeOf(str(sent.id), str(sent.status), waits) : {}),
        check: `${BIN} agent sessions`,
        help: [`\`${BIN} agent session <session>\` shows how it goes on`],
      };
    },
  });

export const run: Command = sending(
  {
    path: "agent run",
    summary: "Send a message to an agent and print its answer",
    positionals: [{ name: "agent", desc: "Id or exact name of the agent, or `me` for your own Notion AI", required: true }, { name: "message", desc: "What to say", variadic: true }],
    flags: [
      { name: "text-file", type: "string", value: "<path|->", desc: "The message from a file or stdin" },
      { name: "attach", type: "list", value: "<paths>", desc: "Files it gets with the message" },
      { name: "context", type: "string", value: "<text>", desc: "Something it should know and not answer to" },
      { name: "meta", type: "list", value: "<key=value>", desc: "Notes of yours that stay with the session" },
      WAIT,
    ],
    examples: [`${BIN} agent run <agent> "Triage the new tasks"`, `${BIN} agent run me "Summarize this" --attach report.pdf`],
    notes: ["It needs a Business plan; `agent ask` works on every plan that has credits"],
  },
  async (parsed) => {
    const [who, ...words] = parsed.positionals;
    const path = flagString(parsed, "text-file");
    const message = words.join(" ").trim() || (path ? await wordsGiven({ ...parsed, flags: { file: path } } as typeof parsed) : "") || usage("there is no message", [`${BIN} agent run <agent> "<message>"`]);
    const id = await agentId(who as string);
    const context = flagString(parsed, "context");
    const meta = metaOf(flagList(parsed, "meta"));
    return { target: id === "notion_ai" ? "your Notion AI" : `agent ${short(id)}`, effect: `send: ${truncate(oneLine(message), 200).text}`, files: flagList(parsed, "attach"), body: { agent_id: id, message, ...(context ? { prompt_context: context } : {}), ...(meta ? { metadata: meta } : {}) } };
  },
);

function metaOf(pairs: string[]): Dict | undefined {
  if (!pairs.length) return undefined;
  return Object.fromEntries(pairs.map((pair) => (pair.includes("=") ? [pair.slice(0, pair.indexOf("=")), pair.slice(pair.indexOf("=") + 1)] : usage(`'${pair}' is not key=value`))));
}

export const reply: Command = sending(
  {
    path: "agent reply",
    summary: "Go on with a session: say more, or approve or reject what the agent asks for",
    positionals: [SESSION, { name: "message", desc: "What to say", variadic: true }],
    flags: [
      { name: "approve", type: "list", value: "<actions>", desc: "Ids of actions it may do" },
      { name: "reject", type: "list", value: "<actions>", desc: "Ids of actions it may not do" },
      { name: "attach", type: "list", value: "<paths>", desc: "Files it gets with the message" },
      WAIT,
    ],
    examples: [`${BIN} agent reply <session> "Only the urgent ones"`, `${BIN} agent reply <session> --approve <action>`],
  },
  async (parsed) => {
    const [id, ...words] = parsed.positionals as [string, ...string[]];
    const message = words.join(" ").trim();
    const actions = [...flagList(parsed, "approve").map((action_id) => ({ action_id, option_id: "approve" })), ...flagList(parsed, "reject").map((action_id) => ({ action_id, option_id: "reject" }))];
    if (Boolean(message) === Boolean(actions.length)) usage("give a message, or --approve or --reject", [`\`${BIN} agent session ${id}\` shows what it asks for`]);
    return { target: `session ${id}`, effect: message ? `send: ${truncate(oneLine(message), 200).text}` : actions.map((one) => `${one.option_id} ${one.action_id}`).join(", "), files: flagList(parsed, "attach"), body: { session_id: id, ...(message ? { message } : { actions }) } };
  },
);

export const stop: Command = defineWrite(api, {
  spec: { path: "agent stop", summary: "Stop what an agent is doing in a session", positionals: [SESSION], examples: [`${BIN} agent stop <session>`] },
  noDiff: "`agent session <session>` shows its state",
  plan: async (parsed) => {
    const id = parsed.positionals[0] as string;
    return {
      target: `session ${id}`,
      effect: "stop it",
      done: "stopped it",
      operation: "rest-session-cancel",
      input: { path: { id }, body: {} },
      after: (answer): State | undefined => (dict(answer).status ? { state: str(dict(answer).status) } : undefined),
      check: `${BIN} agent session ${id}`,
    };
  },
});

export const sessions: Command = {
  spec: {
    path: "agent sessions",
    summary: "List sessions with agents",
    positionals: [{ name: "words", desc: "Words in the title", variadic: true }],
    flags: [
      { name: "agent", type: "string", value: "<agent>", desc: "Only those with this agent" },
      { name: "state", type: "string", value: "<state>", desc: "Only in these states: queued, in_progress, requires_action, completed, failed, canceled, terminated" },
      { name: "since", type: "string", value: "<day>", desc: "Changed on this day or later, such as 2026-12-01" },
      { name: "until", type: "string", value: "<day>", desc: "Changed on this day or before" },
      { name: "oldest", type: "boolean", desc: "Oldest first" },
      ...pageFlags("up to 100 sessions"),
    ],
    examples: [`${BIN} agent sessions`, `${BIN} agent sessions --state requires_action`],
    kind: "read",
    screen: "list",
  },
  run: async (parsed) => {
    const query = parsed.positionals.join(" ").trim();
    const [agent, state] = [flagString(parsed, "agent"), flagString(parsed, "state")];
    const id = agent ? await agentId(agent) : undefined;
    const filters: Dict[] = [...(id ? [{ property: "agent_id", string: { equals: id } }] : []), ...(state ? [{ property: "status", status: { in: state.split(",") } }] : [])];
    const [since, until] = [flagString(parsed, "since"), flagString(parsed, "until")];
    if (since || until) filters.push({ property: "updated_at", timestamp: { ...(since ? { on_or_after: moment(since, "T00:00:00Z", "--since") } : {}), ...(until ? { on_or_before: moment(until, "T23:59:59Z", "--until") } : {}) } });
    const oldest = flagBool(parsed, "oldest");
    const { limit, after } = pagePaging(parsed);
    const walked = await walkPages(site, {
      list: `sessions ${query} ${id ?? ""} ${state ?? ""} ${since ?? ""} ${until ?? ""} ${oldest}`,
      limit,
      after,
      ask: async (cursor) => dict(await api.call("rest-sessions", { body: { page_size: 100, sorts: [{ property: "created_at", direction: oldest ? "ascending" : "descending" }], ...(query ? { query } : {}), ...(filters.length ? { filter: filters.length === 1 ? filters[0] : { and: filters } } : {}), ...(cursor ? { start_cursor: cursor } : {}) } })),
      rows: (page) => dicts(page.results),
      id: (row) => str(row.id),
      next: (page) => (page.has_more ? str(page.next_cursor) || undefined : undefined),
    });
    return cursorView({
      name: "sessions",
      noun: "session",
      view: view("sessions with agents", oldest ? "oldest first" : "newest first"),
      page: PAGE,
      open: `${BIN} agent session <id>`,
      rows: walked.rows.map((one) => ({ made: when(one.created_at), title: oneLine(str(one.title, "(no title)")), state: str(one.status), id: str(one.id) })),
      after,
      next: walked.next,
      moreCommand: `${BIN} agent sessions${query ? ` ${query}` : ""}${agent ? ` --agent ${agent}` : ""}${state ? ` --state ${state}` : ""}${since ? ` --since ${since}` : ""}${until ? ` --until ${until}` : ""}${oldest ? " --oldest" : ""}`,
      extra: { times: "UTC" },
    });
  },
};

export const session: Command = {
  spec: { path: "agent session", summary: "Show a session with an agent: its state and what was said", positionals: [SESSION], flags: [{ name: "steps", type: "boolean", desc: "Also what the agent did on the way" }, { name: "full", type: "boolean", desc: "Long messages whole" }], examples: [`${BIN} agent session <session>`], kind: "read", screen: "item" },
  run: async (parsed): Promise<Output> => {
    const id = parsed.positionals[0] as string;
    const read = async (): Promise<Dict[]> => {
      const rows: Dict[] = [];
      let cursor: string | undefined;
      do {
        const page = await eventsOf(id, "ascending", 100, cursor);
        rows.push(...dicts(page.results));
        cursor = page.has_more ? str(page.next_cursor) || undefined : undefined;
      } while (cursor);
      return rows;
    };
    const [one, events] = await Promise.all([api.call("rest-session", { path: { id } }).then(dict), read()]);
    const state = str(one.status);
    const all = events.map(eventOf).filter((event): event is Event => event !== undefined);
    const asks = state === "requires_action" ? all.filter((event) => event.who === "session").at(-1)?.text : undefined;
    const shown = all.filter((event) => flagBool(parsed, "steps") || event.who === "you" || event.who === "agent");
    const cut = shown.some((event) => event.text.length > 2000) && !flagBool(parsed, "full");
    return {
      ...head(view(`session '${oneLine(str(one.title, "(no title)"))}'`), { page: PAGE }),
      agent: str(one.agent_id),
      state,
      ...(asks ? { asks } : {}),
      count: `${shown.length} messages`,
      messages: shown.map((event) => ({ ...event, text: cut ? truncate(event.text, 2000).text : event.text })),
      ...moves([
        { action: "say more", command: `${BIN} agent reply ${id} "<message>"` },
        ...(asks ? [{ action: "let it go on", command: `${BIN} agent reply ${id} --approve <action>` }] : []),
        ...(settled(state) ? [] : [{ action: "stop it", command: `${BIN} agent stop ${id}` }]),
        ...(cut ? [{ action: "read long messages whole", command: `${BIN} agent session ${id} --full` }] : []),
      ]),
    };
  },
};
