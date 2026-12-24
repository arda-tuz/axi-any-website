import { randomUUID } from "node:crypto";
import { cursorView, defineWrite, dict, dicts, fail, flagBool, flagInt, flagString, head, list, listView, moves, oneLine, pageFlags, pagePaging, str, truncate, usage, view, walkPages, type Command, type Dict, type Output, type Parsed, type State } from "axi-site-kit";
import { needId, short } from "../../ids.ts";
import { record, readRecord, time, transaction } from "../../records.ts";
import { site } from "../../site.ts";
import { wordsGiven, resolve } from "../../target.ts";
import { currentWorkspace } from "../../workspace.ts";
import { api } from "./api.ts";
import { answerIn, chatOf, questionBody, type Said } from "./ask.ts";

const BIN = "notion-axi";
const HOME = "https://app.notion.com/ai";
const chatLink = (id: string): string => `https://app.notion.com/chat?t=${short(id)}`;
const chatId = (text: string): string => needId(/[?&]t=([0-9a-f-]{32,36})/i.exec(text)?.[1] ?? text, "a chat", `${BIN} agent chats`);
const CHAT = { name: "chat", desc: "Id or link of the chat", required: true };
const CHATS = { ...CHAT, desc: "Ids or links of chats", variadic: true };
const nameOf = async (id: string): Promise<string> => `chat ${short(id)} '${oneLine(str(dict((await readRecord("thread", id))?.data).title, "(no title)"))}'`;

/** The model by the name people know; the site wants its code name. */
async function modelOf(text: string): Promise<string> {
  const models = dicts(dict(await api.call("ai-models", { body: { spaceId: (await currentWorkspace()).id } })).models);
  const want = text.toLowerCase();
  const exact = models.find((one) => [one.model, one.modelMessage].some((name) => str(name).toLowerCase() === want));
  const near = models.filter((one) => str(one.modelMessage).toLowerCase().includes(want));
  const found = exact ?? (near.length === 1 ? near[0] : undefined);
  return found ? str(found.model) : usage(near.length ? `'${text}' fits ${near.map((one) => str(one.modelMessage)).join(", ")}` : `no model '${text}'`, [`Run \`${BIN} agent models\` for their names`]);
}

export const ask: Command = defineWrite(api, {
  spec: {
    path: "agent ask",
    summary: "Ask Notion AI, which reads the workspace and can change pages; prints its answer",
    positionals: [{ name: "question", desc: "What to ask or to have done", variadic: true }],
    flags: [
      { name: "file", type: "string", value: "<path|->", desc: "The question from a file or stdin" },
      { name: "chat", type: "string", value: "<chat>", desc: "Go on with this chat; default: a new one" },
      { name: "about", type: "string", value: "<page>", desc: "The page it is about, as if it were open" },
      { name: "model", type: "string", value: "<name>", desc: "A model of `agent models`; default: Notion picks one" },
      { name: "effort", type: "string", value: "<effort>", desc: "How long it thinks: low, medium, high, as the model allows" },
      { name: "read-only", type: "boolean", desc: "It changes nothing in the workspace" },
      { name: "no-web", type: "boolean", desc: "It does not search the web" },
    ],
    examples: [`${BIN} agent ask "What did we decide about the launch?"`, `${BIN} agent ask "Make it shorter" --about <page> --chat <chat>`],
    notes: ["It uses AI credits of the workspace: `agent credits` shows them", "To ask a custom agent, or to send files: `agent run`"],
  },
  plan: async (parsed) => {
    const text = parsed.positionals.join(" ").trim() || (await wordsGiven(parsed));
    if (!text) usage("there is no question", [`${BIN} agent ask "<question>"`]);
    const chat = flagString(parsed, "chat");
    const about = flagString(parsed, "about");
    const [page, model] = await Promise.all([about ? resolve(about) : undefined, flagString(parsed, "model") ? modelOf(flagString(parsed, "model") as string) : undefined]);
    const effort = flagString(parsed, "effort");
    const fresh = randomUUID();
    let refused = false;
    const id = chat ? chatId(chat) : fresh;
    const state = (answer: string, more: State = {}): State => ({ state: "answered", answer, ...more, chat: chatLink(id) });
    return {
      target: chat ? `chat ${short(id)}` : "a new chat with Notion AI",
      effect: `ask: ${truncate(oneLine(text), 200).text}`,
      done: "Notion AI answered",
      operation: "ai-ask",
      input: { body: await questionBody({ text, fresh, web: !flagBool(parsed, "no-web"), readOnly: flagBool(parsed, "read-only"), ...(chat ? { chat: id } : {}), ...(page ? { page: page.id } : {}), ...(model ? { model } : {}), ...(effort ? { effort } : {}) }) },
      sets: { state: "answered" },
      whole: true,
      after: (answer): State | undefined => {
        refused = true;
        const { answer: said, did } = answerIn(str(answer));
        refused = false;
        return said ? state(said, did.length ? { used: did.join(", ") } : {}) : undefined;
      },
      // A long answer outlasts the connection; the chat has it when it is ready. What the site refused is not looked for: an old
      // answer in the same chat would pass for a new one.
      read: async (): Promise<State> => {
        if (refused) return { state: "refused" };
        const now = await chatOf(id).catch(() => ({ state: "", said: [] as Said[] }));
        const asked = now.said.findLastIndex((one) => one.who === "you");
        const last = now.said[asked]?.text.trim() === text.trim() ? now.said.slice(asked + 1).findLast((one) => one.who === "ai") : undefined;
        return now.state === "idle" && last ? state(last.text) : { state: "no answer yet", chat: chatLink(id) };
      },
      settle: { reads: 40, pauseMs: 3000 },
      check: `${BIN} agent chat ${short(id)}`,
      help: [`\`${BIN} agent ask "<more>" --chat ${short(id)}\` goes on with it`],
    };
  },
});

export const chats: Command = {
  spec: {
    path: "agent chats",
    summary: "List your chats with Notion AI, or find one by its words",
    positionals: [{ name: "words", desc: "Words said in the chat, or in its title", variadic: true }],
    flags: [
      { name: "archived", type: "boolean", desc: "The archived ones" },
      { name: "agents", type: "boolean", desc: "Those of custom agents too" },
      { name: "shared", type: "boolean", desc: "The copies you shared by link" },
      ...pageFlags("up to 50 chats"),
    ],
    examples: [`${BIN} agent chats`, `${BIN} agent chats launch plan`],
    kind: "read",
    screen: "list",
  },
  run: async (parsed) => {
    const { id: spaceId } = await currentWorkspace();
    const words = parsed.positionals.join(" ").trim();
    const open = `${BIN} agent chat <id>`;
    if (flagBool(parsed, "shared")) {
      const rows = dicts(dict(await api.call("ai-shared", { body: { spaceId } })).sharedChats).map((one) => ({ title: oneLine(str(one.title, "(no title)")), id: short(str(one.copyThreadId, str(one.threadId, str(one.id)))) }));
      return listView({ name: "chats", noun: "shared chat", view: view("chats you shared by link"), page: HOME, open, rows, total: rows.length, offset: 0, help: [`\`${BIN} agent unshare <id>\` ends a link`] });
    }
    if (words) {
      const answer = dict(await api.call("ai-search", { body: { query: words, spaceId } }));
      const rows = dicts(answer.results).map((one) => {
        const thread = record(answer.recordMap, "thread", str(one.threadId));
        const title = str(dict(one.titleHighlight).text, str(dict(thread?.data).title, "(no title)"));
        return { title: oneLine(title), text: truncate(oneLine(str(dict(one.textHighlight).text)), 160).text, changed: time(thread?.updated_time), id: short(str(one.threadId)) };
      });
      return listView({ name: "chats", noun: "chat", view: view(`chats with '${words}'`), page: HOME, open, rows, total: rows.length, offset: 0, emptyScope: `with '${words}'` });
    }
    const { limit, after } = pagePaging(parsed);
    const archived = flagBool(parsed, "archived");
    const agents = flagBool(parsed, "agents");
    const walked = await walkPages(site, {
      list: `chats${archived ? " archived" : ""}${agents ? " agents" : ""}`,
      limit,
      after,
      ask: async (cursor) => dict(await api.call("ai-chats", { body: { threadParentPointer: { table: "space", id: spaceId, spaceId }, limit: 50, includeWriterChats: true, ...(cursor ? { cursor } : {}), ...(archived ? { archived: true } : {}), ...(agents ? { includeWorkflowThreads: true } : {}) } })),
      rows: (page) => dicts(page.transcripts),
      id: (row) => str(row.id),
      next: (page) => (page.hasMore ? str(page.nextCursor) || undefined : undefined),
    });
    const unread = new Set(list(walked.first?.unreadThreadIds).map(String));
    return cursorView({
      name: "chats",
      noun: "chat",
      view: view(`${archived ? "archived chats" : "chats"} with Notion AI`, "last used first"),
      page: HOME,
      open,
      rows: walked.rows.map((row) => ({ changed: time(row.updated_at).replace(" UTC", ""), title: oneLine(str(row.title, "(no title)")), ...(unread.size ? { unread: unread.has(str(row.id)) ? "yes" : "" } : {}), id: short(str(row.id)) })),
      after,
      next: walked.next,
      moreCommand: `${BIN} agent chats${archived ? " --archived" : ""}${agents ? " --agents" : ""}`,
      extra: { times: "UTC" },
      help: [`\`${BIN} agent ask "<question>"\` starts one`],
    });
  },
};

export const chat: Command = {
  spec: {
    path: "agent chat",
    summary: "Read a chat with Notion AI",
    positionals: [CHAT],
    flags: [
      { name: "last", type: "int", value: "<n>", desc: "Only the last n messages" },
      { name: "steps", type: "boolean", desc: "Also what it did on the way" },
      { name: "full", type: "boolean", desc: "Long messages whole" },
    ],
    examples: [`${BIN} agent chat <chat>`, `${BIN} agent chat <chat> --last 1 --full`],
    kind: "read",
    screen: "item",
  },
  run: async (parsed): Promise<Output> => {
    const id = chatId(parsed.positionals[0] as string);
    const found = await chatOf(id);
    const all = found.said.filter((one) => flagBool(parsed, "steps") || one.who !== "tool");
    const last = flagInt(parsed, "last");
    const shown = last ? all.slice(-last) : all;
    const cut = shown.some((one) => one.text.length > 2000) && !flagBool(parsed, "full");
    return {
      ...head(view(`chat '${oneLine(found.title)}'`), { page: chatLink(id) }),
      ...(found.state && found.state !== "idle" ? { state: found.state } : {}),
      count: `${shown.length} of ${all.length} messages`,
      messages: shown.map((one) => ({ at: one.at.replace(" UTC", ""), who: one.who, text: cut ? truncate(one.text, 2000).text : one.text })),
      ...moves([
        { action: "ask more", command: `${BIN} agent ask "<question>" --chat ${short(id)}` },
        ...(cut ? [{ action: "read long messages whole", command: `${BIN} agent chat ${short(id)}${last ? ` --last ${last}` : ""} --full` }] : []),
        { action: "delete it", command: `${BIN} agent forget ${short(id)}` },
      ]),
    };
  },
};

/** A change to the record of one or more chats. */
const changeChats = (path: string, summary: string, words: { effect: string; done: string }, args: (parsed: Parsed) => Dict, sets: State, more: Partial<Command["spec"]> = {}): Command =>
  defineWrite(api, {
    spec: { path, summary, positionals: [CHATS], examples: [`${BIN} ${path} <chat>`], ...more },
    noDiff: "`agent chats` lists the chats",
    plan: async (parsed) => {
      const ids = parsed.positionals.map(chatId);
      return {
        target: ids.length === 1 ? await nameOf(ids[0] as string) : `${ids.length} chats`,
        effect: words.effect,
        done: words.done,
        operation: "transact",
        input: { body: await transaction(ids.map((id) => ({ table: "thread", id, command: "update", args: args(parsed) }))) },
        sets,
        check: `${BIN} agent chats`,
      };
    },
  });

export const forget = changeChats("agent forget", "Delete chats with Notion AI", { effect: "delete it", done: "deleted it" }, () => ({ alive: false, current_inference_id: null, current_inference_lease_expiration: null }), { state: "deleted" });

export const archive: Command = defineWrite(api, {
  spec: { path: "agent archive", summary: "Archive chats with Notion AI, or bring them back", positionals: [CHATS], flags: [{ name: "undo", type: "boolean", desc: "Bring them back from the archive" }], examples: [`${BIN} agent archive <chat>`, `${BIN} agent archive <chat> --undo`] },
  noDiff: "`agent chats --archived` lists the archived ones",
  plan: async (parsed) => {
    const ids = parsed.positionals.map(chatId);
    const back = flagBool(parsed, "undo");
    return {
      target: ids.length === 1 ? await nameOf(ids[0] as string) : `${ids.length} chats`,
      effect: back ? "bring it back from the archive" : "archive it",
      done: back ? "brought it back" : "archived it",
      operation: "transact",
      input: { body: await transaction(ids.map((id) => ({ table: "thread", id, command: "update", args: { archived_at: back ? null : Date.now() } }))) },
      sets: { archived: back ? "no" : "yes" },
      check: `${BIN} agent chats${back ? "" : " --archived"}`,
    };
  },
});

export const rename: Command = defineWrite(api, {
  spec: { path: "agent rename", summary: "Give a chat with Notion AI another title or icon", positionals: [CHAT, { name: "title", desc: "The new title" }], flags: [{ name: "icon", type: "string", value: "<emoji>", desc: "Its icon; `none` takes it away" }], examples: [`${BIN} agent rename <chat> "Launch questions"`] },
  noDiff: "`agent chats` shows the titles",
  plan: async (parsed) => {
    const id = chatId(parsed.positionals[0] as string);
    const [title, icon] = [parsed.positionals[1], flagString(parsed, "icon")];
    if (!title && !icon) usage("give a new title or --icon");
    const held = await readRecord("thread", id);
    if (!held) fail("NOT_FOUND", `no chat with the id ${short(id)}, or this account cannot open it`, [`Run \`${BIN} agent chats\` for the ids`]);
    const data: Dict = { ...dict(held.data), ...(title ? { title, user_set_title: true } : {}) };
    if (icon === "none") for (const key of ["icon", "user_set_icon"]) delete data[key];
    else if (icon) Object.assign(data, { icon, user_set_icon: true });
    return {
      target: `chat ${short(id)} '${oneLine(str(dict(held.data).title, "(no title)"))}'`,
      effect: [title ? `call it '${title}'` : "", icon ? (icon === "none" ? "take its icon away" : `give it the icon ${icon}`) : ""].filter(Boolean).join(" and "),
      done: "changed it",
      operation: "transact",
      input: { body: await transaction([{ table: "thread", id, command: "update", args: { data } }]) },
      sets: { ...(title ? { title } : {}), ...(icon ? { icon } : {}) },
      check: `${BIN} agent chats`,
    };
  },
});

export const seen: Command = defineWrite(api, {
  spec: { path: "agent seen", summary: "Mark a chat, or all of them, as read or unread", positionals: [{ ...CHAT, required: false }], flags: [{ name: "all", type: "boolean", desc: "Every chat" }, { name: "undo", type: "boolean", desc: "Mark it as unread" }], examples: [`${BIN} agent seen <chat>`, `${BIN} agent seen --all`] },
  noDiff: "`agent chats` shows which are unread",
  plan: async (parsed) => {
    const { id: spaceId } = await currentWorkspace();
    const common = { check: `${BIN} agent chats` };
    if (flagBool(parsed, "all")) return { ...common, target: "all chats", effect: "mark them as read", done: "marked them as read", operation: "ai-all-seen", input: { body: { spaceId, timestamp: Date.now() } }, sets: { unread: "none" } };
    const id = chatId(parsed.positionals[0] ?? usage("name a chat, or --all"));
    const undo = flagBool(parsed, "undo");
    return { ...common, target: `chat ${short(id)}`, effect: `mark it as ${undo ? "unread" : "read"}`, done: `marked it as ${undo ? "unread" : "read"}`, operation: undo ? "ai-unseen" : "ai-seen", input: { body: { spaceId, threadId: id, ...(undo ? {} : { lastAgentResponseTimeSeen: Date.now() }) } }, sets: { unread: undo ? "yes" : "no" } };
  },
});

export const unshare: Command = defineWrite(api, {
  spec: { path: "agent unshare", summary: "End the link of a chat you shared", positionals: [{ name: "chat", desc: "Id of `agent chats --shared`", required: true }], examples: [`${BIN} agent unshare <chat>`] },
  noDiff: "`agent chats --shared` lists the links",
  plan: async (parsed) => {
    const id = chatId(parsed.positionals[0] as string);
    return { target: `shared chat ${short(id)}`, effect: "end its link", done: "ended its link", operation: "ai-unshare", input: { body: { spaceId: (await currentWorkspace()).id, copyThreadId: id } }, sets: { shared: "no" }, check: `${BIN} agent chats --shared` };
  },
});

const number = (value: unknown): number => Number(str(value, "0"));

export const credits: Command = {
  spec: { path: "agent credits", summary: "Show the AI credits used and left", examples: [`${BIN} agent credits`], kind: "read", screen: { none: "it answers one question" } },
  run: async () => {
    const answer = dict(await api.call("ai-usage", { body: { spaceId: (await currentWorkspace()).id } }));
    const basic = dict(answer.basicCredits);
    const premium = dict(answer.premiumCredits);
    const left = number(basic.spaceLimit) - number(basic.spaceUsage);
    const balance = number(premium.totalCreditBalance);
    return {
      free: `${number(basic.spaceUsage)} of ${number(basic.spaceLimit)} used by the workspace, ${number(basic.userUsage)} of ${number(basic.userLimit)} by you`,
      notion_credits: balance > 0 ? `${balance} left` : "none",
      can_ask: left > 0 || balance > 0 ? "yes" : "no: the free allowance is used up and there are no Notion credits",
      last_used: time(basic.lastSpaceUserUsageAtMs) || "never",
      ...(left > 0 || balance > 0 ? {} : { help: [`\`${BIN} ui plan\` leads to the page that adds credits`] }),
    };
  },
};

export const models: Command = {
  spec: { path: "agent models", summary: "List the models a chat can use", examples: [`${BIN} agent models`], kind: "read", screen: { none: "a menu of the chat window, not a page" } },
  run: async () => {
    const answer = dict(await api.call("ai-models", { body: { spaceId: (await currentWorkspace()).id } }));
    const rows = dicts(answer.models).filter((one) => !one.isDisabled).map((one) => {
      const config = dict(one.modelConfiguration);
      return { name: str(one.modelMessage), by: str(one.modelProvider, str(one.modelFamily)), effort: list(config.supportedReasoningEfforts).join(" "), id: str(one.model) };
    });
    const locked = [...new Set(dicts(answer.restrictedAccessModelsInPickerConfig).map((one) => str(one.modelMessage)))];
    return listView({ name: "models", noun: "model", view: view("models of Notion AI"), rows, total: rows.length, offset: 0, ...(locked.length ? { extra: { need_a_higher_plan: locked.join(", ") } } : {}), help: [`\`${BIN} agent ask "<question>" --model "<name>"\` uses one`] });
  },
};

