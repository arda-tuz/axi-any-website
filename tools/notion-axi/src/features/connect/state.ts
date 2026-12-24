import { existsSync } from "node:fs";
import { at, dict, dicts, isAxiError, readJson, readSession, str } from "axi-site-kit";
import { short } from "../../ids.ts";
import { connectionFile, type McpGrant } from "../../connections.ts";
import { time } from "../../records.ts";
import { site } from "../../site.ts";
import { toolAnswer } from "../../tools.ts";
import { api } from "./api.ts";
import { heldByNtn } from "./ntn.ts";

export type Way = "page" | "rest" | "mcp";
export const WAYS: Record<Way, string> = { page: "the page's own API", rest: "the official API", mcp: "the MCP server" };

export interface Connection {
  way: Way;
  state: "works" | "missing" | "refused" | "unreachable";
  workspace: { id: string; name: string };
  who: string;
  lasts: string;
  from: string;
}

const none = { id: "", name: "" };
const failed = (way: Way, error: unknown, stored: boolean): Connection => {
  const code = isAxiError(error) ? error.code : "";
  return { way, state: code === "AUTH_REQUIRED" ? (stored ? "refused" : "missing") : "unreachable", workspace: none, who: "-", lasts: code === "AUTH_REQUIRED" ? "-" : error instanceof Error ? error.message : String(error), from: "-" };
};

async function page(): Promise<Connection> {
  const session = readSession(site);
  try {
    const me = dict(await api.call("connect-page"));
    return { way: "page", state: "works", workspace: none, who: str(me.user_name, "-"), lasts: "until Notion ends it or you sign out in that browser", from: `${session?.source ?? "import"}, ${str(session?.savedAt).slice(0, 10)}` };
  } catch (error) {
    return failed("page", error, session !== undefined);
  }
}

const restStored = (): boolean => Boolean(process.env.NOTION_API_TOKEN) || existsSync(connectionFile(site, "rest"));
/** Where the token is taken from, in the order `src/connections.ts` looks. */
const restSource = (): string => (process.env.NOTION_API_TOKEN ? "NOTION_API_TOKEN" : existsSync(connectionFile(site, "rest")) ? "a token you gave" : "ntn");

export async function restNow(): Promise<Connection> {
  try {
    const bot = dict(await api.call("rest-connect"));
    const id = str(at(bot, "bot.workspace_id"));
    // The end of a personal token is only on the page; without a page session it stays unsaid.
    const held = id ? dicts(dict(await api.call("connect-tokens", { body: { spaceId: id, limit: 100 } }).catch(() => ({}))).tokens).find((one) => short(str(one.botId)) === short(str(bot.id))) : undefined;
    return { way: "rest", state: "works", workspace: { id, name: str(at(bot, "bot.workspace_name")) }, who: str(at(bot, "bot.owner.user.name"), str(bot.name, "-")), lasts: held?.expiresAt ? `until ${time(held.expiresAt)}` : "until it is revoked or its own end", from: restSource() };
  } catch (error) {
    return failed("rest", error, restStored() || Boolean(await heldByNtn()));
  }
}

export async function mcpNow(): Promise<Connection> {
  const file = connectionFile(site, "mcp");
  try {
    const whose = await callToolOf();
    return { way: "mcp", state: "works", workspace: { id: str(at(whose, "workspace.id")), name: str(at(whose, "workspace.name")) }, who: str(at(whose, "user.name"), "-"), lasts: `renews itself; this token until ${time(readJson<McpGrant>(file)?.expires_at) || "-"}`, from: "a grant of this tool" };
  } catch (error) {
    return failed("mcp", error, existsSync(file));
  }
}
const callToolOf = async (): Promise<Record<string, unknown>> => toolAnswer(await api.call("mcp-connect", { body: {} }));

export const connections = (): Promise<Connection[]> => Promise.all([page(), restNow(), mcpNow()]);
