import { defineGroupSkill } from "axi-site-kit";

/** What the two generated skills say about this group. */
export default defineGroupSkill({
  sections: [{ heading: "What changed", body: "`activity` reads the log from the newest down, so `--since` makes it fast; `--type` filters after reading." }],
  files: [{ fact: "The log of changes", file: "`src/features/activity/commands.ts`" }],
  facts: [
    { fact: "Time and kind cannot be asked for (the site refuses both), so both are filtered here", reliesOn: "`activity` in `src/features/activity/commands.ts`" },
    { fact: "A page of the log can come short of `limit` and is not the last one; an empty one is", reliesOn: "`log` in `src/features/activity/commands.ts`" },
  ],
});
