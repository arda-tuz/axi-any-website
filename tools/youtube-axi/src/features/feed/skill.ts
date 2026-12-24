import { defineGroupSkill } from "axi-site-kit";

/** What the two generated skills say about this group. */
export default defineGroupSkill({
  start: ["feed home", "feed subscriptions"],
  files: [
    { fact: "The home page and the subscriptions", file: "`src/features/feed/commands.ts`" },
    { fact: "What the menu of a row sends, kept for a day", file: "`src/kept.ts`" },
  ],
  facts: [
    { fact: "YouTube makes the home page anew for every request, and gives what \"Not interested\" sends only beside the row", reliesOn: "`src/kept.ts`" },
  ],
});
