import { randomUUID } from "node:crypto";
import { dicts, fail, flagBool, flagInt, num, oneLine, str, usage, view, type Dict, type Group, type State } from "axi-site-kit";
import { defineChange } from "../../change.ts";
import { BIN, pageOf, short, when, who } from "../../format.ts";
import { idIn, loadProject, ofProject, PROJECT } from "../../refs.ts";
import { defineRows } from "../../rows.ts";
import { api } from "./api.ts";

const load = async (project: string, limit: number, before?: number): Promise<Dict[]> => dicts(await api.call("chat", { path: { project }, query: { limit, ...(before ? { before } : {}) } }));
const projectId = async (given = ""): Promise<string> => idIn(given) ?? (await loadProject(given)).id;

const list = defineRows(
  { path: "chat list", summary: "The messages of a project's chat, newest first", name: "messages", noun: "message", columns: ["at", "by", "said"], more: ["edited"], limit: 30, positionals: [PROJECT], examples: [`${BIN} chat list "My paper"`] },
  async (parsed, full) => {
    const want = flagBool(parsed, "all") ? Number.MAX_SAFE_INTEGER : (flagInt(parsed, "limit") ?? 30) + (flagInt(parsed, "offset") ?? 0);
    const { id, answer } = await ofProject(parsed.positionals[0] ?? "", async (key) => {
      const rows: Dict[] = [];
      for (;;) {
        const size = Math.min(50, want - rows.length + 1);
        const page = await load(key, size, num(rows.at(-1)?.timestamp) || undefined);
        rows.push(...page);
        if (page.length < size) return { rows, more: false };
        if (rows.length > want) return { rows: rows.slice(0, want), more: true };
      }
    });
    return { view: view(`the chat of project ${id}`, "newest first"), rows: answer.rows.map((one) => ({ id: str(one.id), at: when(one.timestamp), by: who(one.user), said: short(one.content, full, 400), edited: one.edited_at ? when(one.edited_at) : "-" })), more: answer.more, page: pageOf(id), tabs: `comments on the text: \`${BIN} review list ${id}\``, open: "nothing: a message is whole in its row, with --full also a long one", command: `${BIN} chat list ${id}`, help: [`Write: \`${BIN} chat send ${id} '<text>'\``] };
  },
);
const TEXT = { name: "text", desc: "What to say", required: true };
const send = defineChange(api, {
  spec: { path: "chat send", summary: "Write a message into a project's chat", positionals: [PROJECT, TEXT], notes: ["Everybody who shares the project gets a notice"], examples: [`${BIN} chat send "My paper" "I changed the introduction"`] },
  plan: async (parsed) => {
    const id = await projectId(parsed.positionals[0]);
    const text = parsed.positionals[1] as string;
    if (!text.trim()) usage("the message is empty");
    return { target: `the chat of project ${id}`, effect: `say "${oneLine(text, 200)}"`, operation: "chat-send", input: { path: { project: id }, body: { content: text, client_id: randomUUID() } }, done: "sent the message", read: async () => { const [last] = await load(id, 1); return { id: str(last?.id), said: oneLine(str(last?.content), 200) }; }, sets: { said: oneLine(text, 200) }, whole: true, check: `${BIN} chat list ${id}` };
  },
});
async function find(id: string, given: string): Promise<Dict> {
  let before: number | undefined;
  for (let page = 0; page < 20; page += 1) {
    const rows = await load(id, 50, before);
    const found = rows.find((one) => str(one.id).startsWith(given));
    if (found) return found;
    if (rows.length < 50) break;
    before = num(rows.at(-1)?.timestamp);
  }
  return fail("NOT_FOUND", `the chat has no message '${given}'`, [`The messages with their ids: \`${BIN} chat list ${id}\``]);
}
const MESSAGE = { name: "message", desc: "The id of the message, as `chat list` prints it", required: true };
const edit = defineChange(api, {
  spec: { path: "chat edit", summary: "Change a message of yours", positionals: [PROJECT, MESSAGE, TEXT], examples: [`${BIN} chat edit "My paper" 6b2ba0c6 "I changed the summary"`] },
  plan: async (parsed) => {
    const id = await projectId(parsed.positionals[0]);
    const one = await find(id, parsed.positionals[1] as string);
    const text = parsed.positionals[2] as string;
    const state = (value: unknown): State => ({ said: oneLine(str(value), 200) });
    return { target: `"${oneLine(str(one.content), 80)}" of ${who(one.user)} in the chat of project ${id}`, effect: `make it "${oneLine(text, 200)}"`, operation: "chat-edit", input: { path: { project: id, message: str(one.id) }, body: { content: text } }, done: "changed the message", first: state(one.content), sets: state(text), read: async () => state((await find(id, str(one.id))).content), noop: () => (one.content === text ? "it says so already" : undefined), check: `${BIN} chat list ${id}` };
  },
});
const remove = defineChange(api, {
  spec: { path: "chat delete", summary: "Delete a message of yours", positionals: [PROJECT, MESSAGE], examples: [`${BIN} chat delete "My paper" 6b2ba0c6`] },
  plan: async (parsed) => {
    const id = await projectId(parsed.positionals[0]);
    const one = await find(id, parsed.positionals[1] as string);
    const key = `message ${str(one.id)}`;
    return { target: `"${oneLine(str(one.content), 80)}" of ${who(one.user)} in the chat of project ${id}`, effect: "delete it", operation: "chat-delete", input: { path: { project: id, message: str(one.id) } }, done: "deleted the message", first: { [key]: "there" }, sets: { [key]: "gone" }, read: async () => ({ [key]: (await load(id, 50)).some((each) => each.id === one.id) ? "there" : "gone" }), check: `${BIN} chat list ${id}` };
  },
});
const chat: Group = { name: "chat", summary: "The chat of a project: read, write, change, delete", subcommands: { list, send, edit, delete: remove }, fallback: "list" };
export default chat;
