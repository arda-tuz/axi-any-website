import { defineGroupSkill } from "axi-site-kit";

/** What the two generated skills say about this group. */
export default defineGroupSkill({
  start: ["explore trends", "explore people"],
  files: [
    { fact: "Trends and suggested people", file: "`src/features/explore/commands.ts`" },
  ],
  facts: [
    { fact: "Trends exist in some countries only; elsewhere the list is empty. Its rows were read from the client code, never seen live", reliesOn: "`trends` in `src/features/explore/commands.ts`" },
  ],
});
