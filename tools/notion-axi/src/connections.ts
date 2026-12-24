import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { fail, readJson, resolveOrigin, savedDefault, stateDir, withLock, writeJsonAtomic, type Site } from "axi-site-kit";

/**
 * The two official ways in. Each workspace has a connection of its own, kept beside the session (0600):
 *   rest[-<workspace>].json  { token }                                                  the official API
 *   mcp[-<workspace>].json   { client_id, access_token, refresh_token, expires_at }     the MCP server
 * The file without a workspace is the connection of the workspace that was connected first.
 */
export interface McpGrant {
  client_id: string;
  access_token: string;
  refresh_token: string;
  expires_at: number;
}

export function connectionFile(site: Site, way: "rest" | "mcp", workspace = savedDefault(site, "workspace")?.value): string {
  const own = workspace ? join(stateDir(site), `${way}-${workspace}.json`) : "";
  return own && existsSync(own) ? own : join(stateDir(site), `${way}.json`);
}

export const connectHelp = (way: "rest" | "mcp"): string[] => [`Run \`notion-axi connect ${way}\`: it gets this connection through the browser that is signed in to Notion`, "Run `notion-axi connect` to see all three connections"];

const run = (command: string, args: string[], env: Record<string, string> = {}): Promise<string> =>
  new Promise((resolve) => execFile(command, args, { timeout: 10_000, env: { ...process.env, ...env } }, (error, stdout) => resolve(error ? "" : stdout.trim())));

/** The token of the official API: the one given in the environment, the one stored for this workspace, or the one `ntn` holds in the key store. */
export async function restToken({ site, force }: { site: Site; force: boolean }): Promise<string> {
  const given = process.env.NOTION_API_TOKEN;
  if (given) return force ? fail("AUTH_REQUIRED", "Notion does not accept the token in NOTION_API_TOKEN", connectHelp("rest")) : given;
  const stored = readJson<{ token: string }>(connectionFile(site, "rest"))?.token;
  if (stored && !force) return stored;
  // `ntn` renews its own token; ask it again when the site refused the last one.
  // It holds one for each workspace, and without a name gives that of the last login.
  const workspace = savedDefault(site, "workspace")?.value;
  const held = await run("ntn", ["auth", "token", "--plain"], workspace ? { NOTION_WORKSPACE_ID: workspace } : {});
  if (held && held !== stored) return held;
  return fail("AUTH_REQUIRED", force ? "Notion no longer accepts the token of the official API" : "the official API is not connected", connectHelp("rest"));
}

export async function mcpToken({ site, force }: { site: Site; force: boolean }): Promise<string> {
  const path = connectionFile(site, "mcp");
  const usable = (grant: McpGrant | undefined): grant is McpGrant => Boolean(grant?.access_token) && (grant as McpGrant).expires_at - 60_000 > Date.now();
  const before = readJson<McpGrant>(path);
  if (!before) return fail("AUTH_REQUIRED", "the MCP server of Notion is not connected", connectHelp("mcp"));
  if (usable(before) && !force) return before.access_token;
  // The grant changes with each use, and several commands run at the same time.
  return withLock(site, "mcp-grant", async () => {
    const now = readJson<McpGrant>(path) ?? before;
    if (usable(now) && now.access_token !== before.access_token) return now.access_token;
    const answer = await fetch(`${resolveOrigin(site, "mcp")}/token`, {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded", "user-agent": `${site.bin}/${site.version}` },
      body: new URLSearchParams({ grant_type: "refresh_token", refresh_token: now.refresh_token, client_id: now.client_id, resource: `${site.hosts?.mcp?.origin}/mcp` }),
      signal: AbortSignal.timeout(20_000),
    }).catch(() => fail("NETWORK_ERROR", "mcp.notion.com was not reached to renew the connection"));
    const given = (await answer.json().catch(() => ({}))) as { access_token?: string; refresh_token?: string; expires_in?: number };
    if (!given.access_token) return fail("AUTH_REQUIRED", `Notion did not renew the MCP connection (HTTP ${answer.status})`, connectHelp("mcp"));
    writeJsonAtomic(path, { client_id: now.client_id, access_token: given.access_token, refresh_token: given.refresh_token ?? now.refresh_token, expires_at: Date.now() + (given.expires_in ?? 3600) * 1000 });
    return given.access_token;
  });
}
