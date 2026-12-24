import { defineGroupSkill } from "axi-site-kit";

/** What the two generated skills say about this group. */
export default defineGroupSkill({
  start: ["inbox"],
  sections: [{ heading: "Notifications", body: "Reading the inbox marks nothing as read. A row can stand for several comments; `inbox view` shows them, and marking it marks them all." }],
  files: [{ fact: "Notifications", file: "`src/features/inbox/commands.ts`" }],
  facts: [
    { fact: "The inbox has no request for the rows below others: a longer list is asked for", reliesOn: "`list` in `src/features/inbox/commands.ts`" },
    { fact: "The site leaves out notifications it has no words for; their records are in the answer", reliesOn: "`notes` in `src/features/inbox/commands.ts`" },
    { fact: "Read, unread and archived are fields of the record `notification`, changed by a transaction", reliesOn: "`mark` in `src/features/inbox/commands.ts`" },
  ],
});
