import { defineGroupSkill } from "axi-site-kit";

/** What the two generated skills say about this group. */
export default defineGroupSkill({
  start: ["context \"<what you are about to do>\""],
  sections: [{ heading: "Context for a task", body: "Follow `instructions` unless the user says otherwise. `--wait` waits for a longer brief where the account gets one." }],
  files: [{ fact: "Context, the account, tasks in the background", file: "`src/features/context/commands.ts`" }],
  facts: [
    { fact: "`fetch` of `self` answers 15000 characters; the lines `- <tool>: <state>` are all that is kept", reliesOn: "`self` in `src/features/context/commands.ts`" },
  ],
});
