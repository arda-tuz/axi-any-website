import { defineGroupSkill } from "axi-site-kit";

/** What the two generated skills say about this group. */
export default defineGroupSkill({
  start: ["communities read", "communities find"],
  files: [
    { fact: "Communities", file: "`src/features/communities/commands.ts`" },
    { fact: "From a name to a community", file: "`src/community.ts`" },
  ],
  facts: [
    { fact: "Leaving sends the list of the communities that stay", reliesOn: "`change` in `src/features/communities/commands.ts`" },
    { fact: "A topic without members answers like a community, with `is_community: false`", reliesOn: "`src/community.ts`" },
  ],
});
