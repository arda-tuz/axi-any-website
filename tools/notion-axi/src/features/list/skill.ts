import { defineGroupSkill } from "axi-site-kit";

/** What the two generated skills say about this group. */
export default defineGroupSkill({
  start: ["list", "list tree <page>"],
  sections: [{ heading: "Lists", body: "`list tree <page>` shows several levels in one request; the rows of databases are counted, and shown with `--rows`." }],
  files: [{ fact: "Recent pages, the lists of the sidebar, teamspaces, the tree", file: "`src/features/list/commands.ts`" }],
  facts: [
    { fact: "The tree is one search below the page with 1000 results; the parents come along as records", reliesOn: "`tree` in `src/features/list/commands.ts`" },
    { fact: "The page lists some private pages as shared; the MCP server gives the list the sidebar shows", reliesOn: "`sidebarList` in `src/features/list/commands.ts`" },
  ],
});
