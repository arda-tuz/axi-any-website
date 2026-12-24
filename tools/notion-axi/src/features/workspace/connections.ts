import { existsSync, renameSync } from "node:fs";
import { join } from "node:path";
import { at, stateDir, str, withLock } from "axi-site-kit";
import { site } from "../../site.ts";
import { callTool } from "../../tools.ts";
import { api } from "./api.ts";

type Way = "rest" | "mcp";
const file = (way: Way, workspace?: string): string => join(stateDir(site), workspace ? `${way}-${workspace}.json` : `${way}.json`);

/** Whose the connection in use is: each of the official ways opens one workspace only. */
const owner = async (way: Way): Promise<string> => (way === "rest" ? str(at(await api.call("rest-whose"), "bot.workspace_id")) : str(at(await callTool("mcp-whose"), "workspace.id")));

/**
 * The connection made first is stored without a workspace, and every workspace without one of its own falls back to it. Before the
 * tool moves to another workspace it gets the name of its own, so that nothing is read or written in the wrong one.
 */
export async function nameConnections(): Promise<void> {
  await Promise.all(
    (["rest", "mcp"] as const).map(async (way) => {
      if (!existsSync(file(way))) return;
      const id = await owner(way);
      if (id) await withLock(site, "mcp-grant", async () => void (existsSync(file(way)) && renameSync(file(way), file(way, id))));
    }),
  );
}

export const connectedTo = (way: Way, workspace: string): boolean => existsSync(file(way, workspace));
