import { defineGroupSkill } from "axi-site-kit";

/** What the two generated skills say about this group. */
export default defineGroupSkill({
  sections: [{ heading: "Reference library", body: "The library belongs to the account, not to a project; `refs add <project> --library <keys>` puts entries into one." }],
  files: [
    { fact: "Entries, trash, the .bib file", file: "`src/features/library/commands.ts`, `src/features/library/entries.ts`" },
  ],
  facts: [
    { fact: "Deleting for good is accepted only for entries that are in the trash", reliesOn: "`library delete --forever` sends both steps" },
  ],
});
