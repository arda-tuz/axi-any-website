import { defineGroupSkill } from "axi-site-kit";

/** What the two generated skills say about this group. */
export default defineGroupSkill({
  sections: [{ heading: "Tags", body: "Tags are seen by the owner only. `projects list --tag <name>` lists what has one." }],
  files: [
    { fact: "Tags", file: "`src/features/tags/commands.ts`" },
  ],
  facts: [
    { fact: "Changes of a tag are answered with 204 and no text", reliesOn: "`src/features/tags/commands.ts`" },
  ],
});
