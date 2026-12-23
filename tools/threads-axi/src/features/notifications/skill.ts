import { defineGroupSkill } from "axi-site-kit";

/** What the two generated skills say about this group. */
export default defineGroupSkill({
  start: ["notifications list"],
  files: [
    { fact: "The page Activity", file: "`src/features/notifications/commands.ts`" },
  ],
  facts: [
    { fact: "Reading the list leaves the number as it is; the page clears it with a request of its own", reliesOn: "`seen` in `src/features/notifications/commands.ts`" },
  ],
});
