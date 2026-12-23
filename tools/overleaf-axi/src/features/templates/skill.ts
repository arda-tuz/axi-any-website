import { defineGroupSkill } from "axi-site-kit";

/** What the two generated skills say about this group. */
export default defineGroupSkill({
  start: ["templates use"],
  sections: [{ heading: "Templates", body: "`templates use` makes a project of a template and prints its id." }],
  files: [
    { fact: "The gallery", file: "`src/features/templates/commands.ts`" },
  ],
  facts: [
    { fact: "The gallery is pages of HTML, nine templates each; its search is Algolia's index `gallery-production`", reliesOn: "`src/features/templates/commands.ts`" },
  ],
});
