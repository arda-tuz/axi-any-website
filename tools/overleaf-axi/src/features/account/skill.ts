import { defineGroupSkill } from "axi-site-kit";

/** What the two generated skills say about this group. */
export default defineGroupSkill({
  sections: [{ heading: "Account", body: "`account view` says what the plan allows (people per project, compile time, history, tracked changes)." }],
  files: [
    { fact: "Plan, settings of the editor, words, notices, e-mails", file: "`src/features/account/commands.ts`" },
  ],
  facts: [
    { fact: "Settings of the editor and own words stand in the page of a project (`ol-userSettings`, `ol-learnedWords`)", reliesOn: "`src/features/account/commands.ts`" },
  ],
});
