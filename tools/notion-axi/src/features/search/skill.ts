import { defineGroupSkill } from "axi-site-kit";

/** What the two generated skills say about this group. */
export default defineGroupSkill({
  start: ["search \"<words>\""],
  sections: [{ heading: "Finding things", body: "`search` finds a page that has only some of the words too, further down. Without words the filters alone make the list: `search --edited-by me --since 7d`. The site counts to 100; `--all` reads on. A new page is found some seconds after it was made. `--semantic` asks the MCP server, whose ranking differs; what the plan does not allow there stands in `notices`." }],
  files: [{ fact: "Search and all its filters", file: "`src/features/search/commands.ts`" }],
  facts: [
    { fact: "`total` is never above 100, and a short page is not the end; the rows below are asked for with `excludedBlockIds`", reliesOn: "`runSearch` in `src/features/search/commands.ts`" },
    { fact: "The hit is marked with a tag whose name begins with `gzk`", reliesOn: "`marked` in `src/features/search/commands.ts`" },
    { fact: "Every answer brings the records of all pages above a hit, so the path costs no request", reliesOn: "`above` in `src/features/search/places.ts`" },
  ],
});
