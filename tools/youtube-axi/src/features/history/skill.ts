import { defineGroupSkill } from "axi-site-kit";

/** What the two generated skills say about this group. */
export default defineGroupSkill({
  start: ["history list", "history search"],
  files: [
    { fact: "The history and its buttons", file: "`src/features/history/commands.ts`" },
  ],
  facts: [
    { fact: "The days of the history are cut by the time zone that the request names; without one, by California's", reliesOn: "`CONTEXT` in `src/api.ts`" },
    { fact: "For some seconds after a change the page still shows the button of the state before", reliesOn: "`button` in `src/features/history/commands.ts`" },
  ],
});
