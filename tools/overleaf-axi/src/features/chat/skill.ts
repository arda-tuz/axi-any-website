import { defineGroupSkill } from "axi-site-kit";

/** What the two generated skills say about this group. */
export default defineGroupSkill({
  sections: [{ heading: "Chat", body: "Every project has one chat. Remarks on a place in the text belong into `review add`." }],
  files: [
    { fact: "Reading and writing", file: "`src/features/chat/commands.ts`" },
  ],
  facts: [
    { fact: "Messages come 50 at a time, the newest first, by `before`", reliesOn: "`src/features/chat/commands.ts`" },
  ],
});
