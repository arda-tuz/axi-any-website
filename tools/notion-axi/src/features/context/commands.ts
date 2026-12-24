import { dict, dicts, flagBool, flagInt, flagString, head, isDict, list, str, truncate, usage, view, type Command, type Dict, type Output } from "axi-site-kit";
import { parseRef, short } from "../../ids.ts";
import { callTool } from "../../tools.ts";
import { clip, flat, OPEN_PAGE } from "../search/places.ts";
import "./api.ts";

const BIN = "notion-axi";
const PAGE = "https://app.notion.com/";

/** An entry of the answer, small: addresses become ids, empty things go. */
function small(one: unknown, length: number): unknown {
  if (!isDict(one)) return typeof one === "string" ? truncate(flat(one), length).text : one;
  const { url, ...rest } = one;
  const id = parseRef(str(url))?.id;
  return Object.fromEntries([...Object.entries(rest).filter(([, value]) => value !== null && value !== "" && !(Array.isArray(value) && !value.length)).map(([key, value]) => [key, typeof value === "string" ? truncate(flat(value), length).text : value]), ...(url ? [["id", id ? short(id) : url]] : [])]);
}

const done = (task: Dict): boolean => !["pending", "queued", "running", "in_progress", "processing"].includes(str(task.status).toLowerCase());

/** One call waits up to 40 seconds by itself. */
async function task(id: string, wait: boolean): Promise<Dict> {
  const until = Date.now() + 120_000;
  for (;;) {
    const answer = await callTool("mcp-task", { task_id: id });
    if (!wait || done(answer) || Date.now() > until) return answer;
    await new Promise((next) => setTimeout(next, 1000));
  }
}

const ACCESS = /^- ([\w-]+): ([a-z]+_[a-z_]+)/;

/** Who this is and what the plan lets the MCP server do: its page of 15000 characters in a few lines. */
async function self(): Promise<Output> {
  const [me, page] = await Promise.all([callTool("mcp-self"), callTool("mcp-fetch", { id: "self" })]);
  const access = new Map<string, string[]>();
  for (const line of str(page.text).split("\n")) {
    const [, name, state] = ACCESS.exec(line.trim()) ?? [];
    if (name && state) access.set(state, [...(access.get(state) ?? []), name.replace(/^notion-/, "")]);
  }
  const [user, workspace] = [dict(me.user), dict(me.workspace)];
  return { ...head(view("this account, as the MCP server sees it"), { page: PAGE }), user: `${str(user.name)} <${str(user.email)}> ${short(str(user.id))}`, workspace: `${str(workspace.name)} ${short(str(workspace.id))}`, ...(access.size ? { tools: Object.fromEntries([...access].map(([state, names]) => [state, names.join(", ")])) } : {}) } as Output;
}

const context: Command = {
  spec: {
    path: "context",
    summary: "What Notion knows for a task: the owner's instructions, skills, memory and related pages",
    positionals: [{ name: "intent", desc: "One or two sentences: what you are about to do and want to know" }],
    flags: [
      { name: "hints", type: "string", value: "<text>", desc: "Names of projects, titles or links to look for" },
      { name: "wait", type: "boolean", desc: "Wait for the brief that the site writes in the background (30 to 60 s), where the account gets one" },
      { name: "task", type: "string", value: "<id>", desc: "Read such a brief, or another task in the background, by its id" },
      { name: "self", type: "boolean", desc: "This account, its workspace and which tools of the MCP server the plan allows" },
      { name: "snippet", type: "int", value: "<n>", desc: "Length of each text (default 200)" },
    ],
    examples: [`${BIN} context "Draft the launch plan; need decisions and owners"`, `${BIN} context "Plan the week" --wait`, `${BIN} context --self`],
    screen: { none: "it is an answer for an agent; the page has no such view" },
  },
  run: async (parsed) => {
    if (flagBool(parsed, "self")) return self();
    const length = flagInt(parsed, "snippet") ?? 200;
    const wait = flagBool(parsed, "wait");
    const given = flagString(parsed, "task");
    if (given) {
      const answer = await task(given, wait);
      return { ...head(view(`background task ${given}`), { page: PAGE }), ...answer, ...(done(answer) ? {} : { help: [`Still running: \`${BIN} context --task ${given} --wait\``] }) } as Output;
    }
    const intent = parsed.positionals[0] ?? usage("say what you are about to do", [`${BIN} context "Draft the launch plan; need decisions and owners"`]);
    const hints = flagString(parsed, "hints");
    const answer = await callTool("mcp-context", { intent, ...(hints ? { context: hints } : {}) });
    const { instructions, skills, related_pages, memory, skills_next_cursor, context_task, ...rest } = answer;
    const id = str(dict(context_task).id);
    const brief = id && wait ? await task(id, true) : undefined;
    const pages = dicts(related_pages).map((one) => ({ title: str(one.title), text: clip(flat(str(one.snippet).replace(/\*\*/g, "")), length), id: short(parseRef(str(one.url))?.id ?? str(one.url)) }));
    return {
      ...head(view("context from Notion", "best match first"), { page: PAGE }),
      instructions: list(instructions).length ? list(instructions).map((one) => small(one, 2000)) : "none",
      skills: list(skills).length ? list(skills).map((one) => small(one, length)) : "none",
      ...(memory ? { memory: Array.isArray(memory) ? memory.map((one) => small(one, length)) : small(memory, length) } : {}),
      open: OPEN_PAGE,
      related_pages: pages.length ? pages : "0 related pages",
      ...Object.fromEntries(Object.entries(rest).filter(([key]) => key !== "text" || !pages.length)),
      ...(skills_next_cursor ? { more_skills: `\`${BIN} raw mcp get-enabled-skills -p start_cursor=${str(skills_next_cursor)}\`` } : {}),
      ...(brief ? { brief: brief.result ?? brief } : {}),
      help: [...(id && !brief ? [`A longer brief is being written: \`${BIN} context --task ${id} --wait\``] : []), ...(wait && !id ? ["The site writes no longer brief for this account: this is all"] : []), `More pages: \`${BIN} search "<words>"\``],
    } as Output;
  },
};

export default context;
