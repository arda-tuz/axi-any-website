import { defineGroupSkill } from "axi-site-kit";

/** What the two generated skills say about this group. */
export default defineGroupSkill({
  sections: [
    { heading: "Folders", body: "A folder belongs to a page but is not in its content: keep the id that `folder create` prints. `folder add <folder> <file...>` uploads and puts in, `folder get` saves the whole tree." },
  ],
  files: [{ fact: "Folders of files", file: "`src/features/folder/commands.ts`" }],
  facts: [
    { fact: "The official API refuses folders, and the MCP server takes only files that were announced to itself (`create-file-upload`) and sent with the ticket it gave", reliesOn: "`ticketSteps` in `src/features/folder/commands.ts`" },
  ],
});
