import { defineGroupSkill } from "axi-site-kit";

/** What the two generated skills say about this group. */
export default defineGroupSkill({
  start: ["history list", "history diff"],
  sections: [{ heading: "History", body: "A version is a number; `history diff <project>` shows the latest change, `history diff <project> <version>` that one, `--from` compares two. `history restore-file` brings one file back, `history restore-project` sets all of it back as a new version, so that too can be undone." }],
  files: [
    { fact: "Versions, differences, labels, restoring", file: "`src/features/history/commands.ts`" },
  ],
  facts: [
    { fact: "A version number that does not exist is answered with 500", reliesOn: "`src/features/history/commands.ts`" },
    { fact: "Overleaf joins the changes of some minutes into one entry; the numbers inside it exist all the same", reliesOn: "`history list`" },
  ],
});
