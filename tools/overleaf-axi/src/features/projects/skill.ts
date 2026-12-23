import { defineGroupSkill } from "axi-site-kit";

/** What the two generated skills say about this group. */
export default defineGroupSkill({
  start: ["projects list", "projects view"],
  sections: [{ heading: "Projects", body: "`projects list` has the tabs of the page as `--view` (own, shared, archived, trash). `projects delete` is for good and works from any tab; the page's way back is only the trash. `projects settings` lists every value that main file, compiler, TeX Live version and spelling can take." }],
  files: [
    { fact: "The list, making, copying, settings", file: "`src/features/projects/commands.ts`" },
  ],
  facts: [
    { fact: "A second project of the same name made from a template gets ` (1)` behind its name", reliesOn: "`projects create`, `templates use` print the name that Overleaf gave" },
    { fact: "A setting with an unknown value is answered with an empty 500", reliesOn: "`unknownValue` in `src/features/projects/commands.ts`" },
  ],
});
