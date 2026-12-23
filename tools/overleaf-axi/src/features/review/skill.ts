import { defineGroupSkill } from "axi-site-kit";

/** What the two generated skills say about this group. */
export default defineGroupSkill({
  start: ["review list", "review add"],
  sections: [{ heading: "Comments and tracked changes", body: "A comment hangs on words of a file: `review add <project> <path> --on '<words>' --text '<comment>'`. `review resolve` keeps it, `review delete` does not. Tracked changes of others are accepted or rejected by id. Making the own changes tracked needs a paid plan of the project's owner." }],
  files: [
    { fact: "Comments, answers, tracked changes", file: "`src/features/review/commands.ts`" },
  ],
  facts: [
    { fact: "A comment is two things: a thread of messages over HTTP and a mark in the text over the live channel, the thread first", reliesOn: "`add` in `src/features/review/commands.ts`" },
    { fact: "Accepting is a request of its own; rejecting is the opposite change in the text, marked as an undo", reliesOn: "`src/features/review/commands.ts`" },
  ],
});
