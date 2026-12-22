import { defineGroupSkill } from "axi-site-kit";

/** What the two generated skills say about this group. */
export default defineGroupSkill({
  start: ["drafts list", "drafts scheduled"],
  sections: [
    {
      heading: "Drafts and scheduled posts",
      body: "`x-axi drafts` prints the drafts, `drafts scheduled` the posts X publishes by itself at their time. Both are private texts of the owner. X takes a new draft from its own page only: `drafts save` checks the text and prints the steps for a browser. `drafts schedule --at \"2027-01-05 09:30\"` (the clock of this computer), `reschedule`, `unschedule`, `edit` and `delete` are sent over HTTP; they were never tried on the live site, and X may refuse them as it refuses a draft: then nothing has changed and the answer is `outcome: needs-browser` with the steps. A scheduled post is public at its time without another question. After `unschedule` believe only `outcome: applied`: otherwise X still posts it.",
    },
  ],
  files: [
    { fact: "What a kept text is, how a change keeps the rest of it, how a time is read", file: "`src/features/drafts/kept.ts`" },
    { fact: "The address of X's composer and the first steps there", file: "`src/composer.ts` (also used by `write`)" },
  ],
  facts: [
    { fact: "The answer to a scheduled post counts milliseconds, the request seconds", reliesOn: "`scheduled` in `src/features/drafts/kept.ts`" },
    { fact: "Of a thread X gives the first text and the type of the others, and a change replaces the whole object", reliesOn: "`changed` in `src/features/drafts/kept.ts`" },
    { fact: "X refuses to save a draft with code 344, `daily limit`, for a request without the page's header", reliesOn: "`drafts save` in `src/features/drafts/commands.ts`, `errorOf` in `src/site.ts`" },
  ],
});
