import { callTool } from "../../tools.ts";
import { listed } from "./commands.ts";
import { clip } from "../search/places.ts";
import "./api.ts";

/** Two small answers of the MCP server; the page's own list of recent pages is forty times as long. */
export default async function home(): Promise<Record<string, unknown>> {
  const [recent, favorites] = await Promise.all([callTool("mcp-list-pages", { source: "recent", limit: 5 }), callTool("mcp-list-pages", { source: "favorites", limit: 5 })]);
  const brief = (title: string): string => clip(title, 36);
  return {
    // Titles only: every command takes a title, and `list` has the ids.
    recent: listed(recent).map(({ title }) => brief(title)).join("; ") || "none",
    favorites: listed(favorites).map(({ title }) => brief(title)).join("; ") + (favorites.nextCursor ? "; ..." : "") || "none",
  };
}
