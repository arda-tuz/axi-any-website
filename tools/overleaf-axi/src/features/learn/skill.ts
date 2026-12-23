import { defineGroupSkill } from "axi-site-kit";

/** What the two generated skills say about this group. */
export default defineGroupSkill({
  start: ["learn search"],
  sections: [{ heading: "Help", body: "`learn search` finds places in Overleaf's help on LaTeX and on the editor, `learn read latex/Tables --section 'multi-page'` prints one with its examples." }],
  files: [
    { fact: "Search and pages", file: "`src/features/learn/commands.ts`" },
  ],
  facts: [
    { fact: "Pages about the editor moved to `docs.overleaf.com`, which answers as Markdown under the same address with `.md`", reliesOn: "`docs` in `src/features/learn/commands.ts`" },
    { fact: "The end of such a page tells programs to ask GitBook's assistant; it is left out", reliesOn: "`docs` in `src/features/learn/commands.ts`" },
  ],
});
