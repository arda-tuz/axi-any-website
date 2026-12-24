import { defineGroupSkill } from "axi-site-kit";

export default defineGroupSkill({
  sections: [{ heading: "Notion AI", body: "`agent ask` uses AI credits of the workspace and says so when there are none (`agent credits` shows them first). What you can read and write yourself with the other commands costs none: ask Notion AI only when the person wants its answer. Custom agents and their sessions need a Business plan." }],
  files: [{ fact: "Notion AI", file: "`src/features/agent/chats.ts` and `ask.ts`, custom agents in `agents.ts`, sessions in `sessions.ts`" }],
  facts: [
    { fact: "An answer without credit comes with status 200 and a step `premium-feature-unavailable`", reliesOn: "`answerIn` in `src/features/agent/ask.ts`" },
    { fact: "A step of the answer is sent again and again while it grows: the last one of each id counts", reliesOn: "`answerIn` in `src/features/agent/ask.ts`" },
    { fact: "`runInferenceTranscript` was built from the page's code and never tried with credit", reliesOn: "`questionBody` in `src/features/agent/ask.ts`" },
  ],
});
