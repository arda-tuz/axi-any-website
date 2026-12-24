import { defineGroupSkill } from "axi-site-kit";

/** What the two generated skills say about this group. */
export default defineGroupSkill({
  start: ["search all"],
  files: [
    { fact: "The search and its filters", file: "`src/features/search/commands.ts`" },
    { fact: "The filters, packed as the page does it", file: "`src/packed.ts`" },
  ],
  facts: [
    { fact: "Suggestions come from an address of Google that needs no account", reliesOn: "`suggest` in `src/features/search/api.ts`" },
  ],
});
