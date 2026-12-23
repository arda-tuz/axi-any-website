import { defineGroupSkill } from "axi-site-kit";

/** What the two generated skills say about this group. */
export default defineGroupSkill({
  start: ["refs add"],
  sections: [{ heading: "Bibliography", body: "`refs list` reads Overleaf's index, which follows a change some seconds later; `refs view`, `refs edit` and `refs delete` work on the .bib file itself." }],
  files: [
    { fact: "Search, add, change, delete", file: "`src/features/refs/commands.ts`" },
  ],
  facts: [
    { fact: "Adding an entry whose key the file has already is answered as if it had been added, and nothing is written; an entry from the library gets a letter behind its key", reliesOn: "`add` in `src/features/refs/commands.ts`" },
    { fact: "Overleaf's own edit writes the entry anew and empties fields that are a word of BibTeX (`month = oct`), so the text is changed in place", reliesOn: "`rewriteEntry` in `src/bib.ts`" },
  ],
});
