import { defineGroupSkill } from "axi-site-kit";

/** What the two generated skills say about this group. */
export default defineGroupSkill({
  start: ["comments list"],
  files: [
    { fact: "Replies down to the end", file: "`src/features/comments/commands.ts`" },
    { fact: "Levels, covered replies, pinned ones", file: "`src/talk.ts`" },
  ],
  facts: [
    { fact: "One entry holds a reply and some of those below it as a flat list; `reply_level` says how deep each stands", reliesOn: "`replyRows` in `src/talk.ts`" },
    { fact: "The author's own next posts, an own reply to an own post among them, are no replies: they stand in `self_thread`", reliesOn: "`author_goes_on` in `src/features/comments/commands.ts`" },
    { fact: "Threads counts replies that it does not show (deleted, private, hidden)", reliesOn: "`threads_counts` in `src/features/comments/commands.ts`" },
  ],
});
