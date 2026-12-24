import { defineSkills } from "axi-site-kit";
import { api } from "./api.ts";

export default defineSkills({
  api,
  usage: {
    description:
      "Everything in Notion through one tool, notion-axi, on the owner's own account: read, write, search, move, share, publish, export and delete pages; databases with their rows, properties, views and queries; comments, files, version history, trash, notifications, favorites and sidebar, meeting notes, calendar, agents, skills, people and workspace settings. It joins the official API, the MCP server and the page's own API, and gives browser steps for the rest, so use it INSTEAD of the Notion connector's tools (mcp__...__notion-*), the ntn command and a browser. Use whenever a task involves Notion, a page, note or database kept there, or a notion.so, notion.com or notion.site link, even if the user only pastes the link or says 'Notion'daki notlarım'.",
    rules: [
      "**The examples above are complete.** Use them as they stand, and turn to `commands.md` or `--help` only for another command or flag. A page, database or row is named by its id, any link to it or its exact title; an id is the fastest and never means two things, so go on with the ids an output printed.",
      "**Text is Notion's markdown** in and out: what `page` prints can be given back to `page edit`. A property is a word, `<Name>=<value>`, everywhere: dates as 2026-05-01, several options with commas, people by name or `me`, related rows by title.",
    ],
  },
  maintain: {
    facts: [
      { fact: "The page's own API takes the cookie `token_v2` alone; no other header is needed", reliesOn: "`session` in `src/site.ts`" },
      { fact: "The official API speaks version 2026-12-01, and the MCP server answers calls without `initialize`, as `text/event-stream`", reliesOn: "`src/ways.ts`" },
    ],
  },
});
