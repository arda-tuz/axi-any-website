import { defineGroupSkill } from "axi-site-kit";

/** What the two generated skills say about this group. */
export default defineGroupSkill({
  start: ["files tree", "files read", "files edit"],
  sections: [{ heading: "Files", body: "`files edit` takes `--old` and `--new` as they stand in the file; a text that is there more than once is refused with the lines, then `--line` or `--every` says which. `files write` replaces a whole text; comments on words that stay keep them. `files find` searches all files at once. Nothing deleted is lost: `history deleted` brings it back." }],
  files: [
    { fact: "Tree, reading, editing, uploading, linking", file: "`src/features/files/commands.ts`" },
  ],
  facts: [
    { fact: "An upload over a text file of the same path replaces the text; comments on words that stay keep them", reliesOn: "`write` in `src/features/files/commands.ts`" },
    { fact: "A comment loses the words that a change deletes, also when the same change puts them back, so a change deletes and inserts only the words that differ", reliesOn: "`cuts` in `src/room.ts`" },
    { fact: "Tens of thousands of places in one change are accepted and then break the history, zip and compile of the project for good (seen with 35,000; 8,000 were fine), and a message of 2 MB closes the live channel, so a large change goes in parts", reliesOn: "`inParts` in `src/room.ts`" },
    { fact: "A file linked from another project's compile needs the id of that compile", reliesOn: "`link` in `src/features/files/commands.ts`" },
  ],
});
