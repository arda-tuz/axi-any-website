import type { Group } from "axi-site-kit";
import { agents, create, remove, set, show, task, templates } from "./agents.ts";
import { archive, ask, chat, chats, credits, forget, models, rename, seen, unshare } from "./chats.ts";
import { reply, run, session, sessions, stop } from "./sessions.ts";

const group: Group = {
  name: "agent",
  summary: "Notion AI: ask it, read and tidy its chats, credits, models; custom agents and their sessions",
  kind: "write",
  subcommands: { ask, chats, chat, rename, archive, seen, unshare, forget, credits, models, list: agents, show, set, create, delete: remove, templates, task, run, reply, stop, sessions, session },
};

export default group;
