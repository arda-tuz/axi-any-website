import { defineGroupSkill } from "axi-site-kit";

export default defineGroupSkill({
  sections: [
    { heading: "What no command covers", body: "`raw rest`, `raw mcp`, `raw page` and `raw ntn` reach every endpoint of the official API, every tool of the MCP server, every endpoint of the page and Notion's own command line tool. Use them only for what no other command does: their answers are raw and long. `raw guide <name>` prints Notion's own manuals (`notion-flavored-markdown-spec`, `view-dsl-spec`, ...)." },
  ],
  files: [{ fact: "The interfaces by their own names", file: "`src/features/raw/commands.ts`" }],
  facts: [{ fact: "The MCP server answers a refusal with HTTP 200, `isError` and the reason as JSON in its text", reliesOn: "`errorOf` in `src/site.ts`" }],
});
