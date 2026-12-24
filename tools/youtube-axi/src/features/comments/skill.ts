import { defineGroupSkill } from "axi-site-kit";

/** What the two generated skills say about this group. */
export default defineGroupSkill({
  start: ["comments list", "comments add"],
  sections: [
    { heading: "Comments", body: "`<video>` can be a post of a channel too (`Ugkx...`): everything works the same there. `comments list --replies` prints the first replies right below each comment (`level` 2), `comments replies` all of one. A new comment is public at once, and YouTube's filter may take it away later without a word: after writing, look once more after a while. `*bold*`, `_italic_` and `-struck-` are formatting: YouTube takes the signs away." },
  ],
  files: [
    { fact: "Reading, writing, voting", file: "`src/features/comments/commands.ts`" },
    { fact: "A comment taken out of the answer", file: "`src/talk.ts`" },
    { fact: "The packed parameters that name a video, a comment, an order", file: "`src/packed.ts`" },
  ],
  facts: [
    { fact: "The answer draws comments as keys and holds what they say in `frameworkUpdates`", reliesOn: "`talkIn` in `src/talk.ts`" },
    { fact: "A new reply is missing from the lists for some seconds", reliesOn: "`find` in `src/features/comments/commands.ts`, `WRITTEN` there, `did` in `src/kept.ts`" },
    { fact: "Taking back a dislike is another action than taking back a like", reliesOn: "`vote` in `src/features/comments/commands.ts`" },
  ],
});
