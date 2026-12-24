import { existsSync } from "node:fs";
import { readSession } from "axi-site-kit";
import { connectionFile } from "../../connections.ts";
import { site } from "../../site.ts";
import { heldByNtn } from "./ntn.ts";

/** Only what is missing, and only from this machine: whether a stored connection still works shows with the first command that uses it. */
export default async function home(): Promise<Record<string, unknown>> {
  const rest = Boolean(process.env.NOTION_API_TOKEN) || existsSync(connectionFile(site, "rest")) || Boolean(readSession(site)?.tokens.rest) || Boolean(await heldByNtn());
  const missing = [...(rest ? [] : ["the official API: `notion-axi connect rest`"]), ...(existsSync(connectionFile(site, "mcp")) ? [] : ["the MCP server: `notion-axi connect mcp`"])];
  return missing.length ? { not_connected: missing.join("; ") } : {};
}
