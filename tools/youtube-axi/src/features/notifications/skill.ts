import { defineGroupSkill } from "axi-site-kit";

/** What the two generated skills say about this group. */
export default defineGroupSkill({
  start: ["notifications count", "notifications list"],
  files: [
    { fact: "The bell", file: "`src/features/notifications/commands.ts`" },
    { fact: "Its number on the home view", file: "`src/features/notifications/home.ts`" },
  ],
  facts: [
    { fact: "Reading the list sets the number on the bell to 0, in the page too; the number alone can be read without that", reliesOn: "`list` in `src/features/notifications/commands.ts`" },
  ],
});
