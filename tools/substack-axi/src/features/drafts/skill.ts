import { defineGroupSkill } from "axi-site-kit";

/** What the two generated skills say about this group. */
export default defineGroupSkill({
  start: ["drafts save", "drafts list"],
  sections: [
    { heading: "Drafts", body: "Nobody but the owner sees a draft. `drafts save` keeps text (with `**bold**`, `*italic*` and links), pictures, a link or a poll; `drafts schedule` lets Substack publish it at a time, without a browser; `drafts publish` prints the browser step for now. A published note keeps the id of its draft." },
  ],
  files: [
    { fact: "Reading, saving, scheduling", file: "`src/features/drafts/commands.ts`" },
    { fact: "What hangs on a draft: pictures, links, polls", file: "`src/compose.ts`" },
  ],
  facts: [
    { fact: "A draft does not keep the note it answers (`parent_id`), so an answer cannot be a draft", reliesOn: "`note reply` hands over the text" },
    { fact: "A change of a draft replaces the whole of it", reliesOn: "`whole` in `src/features/drafts/commands.ts`" },
    { fact: "The page publishes a poll only when nothing else hangs on the note", reliesOn: "`attachFlags` in `src/compose.ts`" },
  ],
});
