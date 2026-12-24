import { defineGroupSkill } from "axi-site-kit";

/** What the two generated skills say about this group. */
export default defineGroupSkill({
  sections: [
    { heading: "The trash", body: "`trash` with words, `--by`, `--in` or `--teamspace` finds what was deleted, databases too; `trash restore` and `trash purge` take several ids. `trash empty` takes the same filters and deletes all that match for good, at once; `--dry-run` names what would go." },
  ],
  files: [{ fact: "What was deleted", file: "`src/features/trash/commands.ts`" }],
  facts: [
    { fact: "The search index is some seconds behind a deletion, so `trash` reads each hit's record and leaves out what is not in the trash any more", reliesOn: "`trash list` in `src/features/trash/commands.ts`" },
    { fact: "A page in Notion's memory goes to the trash and cannot be deleted for good", reliesOn: "`trash empty` in `src/features/trash/commands.ts`" },
  ],
});
