import { defineGroupSkill } from "axi-site-kit";

/** What the two generated skills say about this group. */
export default defineGroupSkill({
  start: ["react like", "react repost", "react vote"],
  files: [
    { fact: "Likes, reposts, votes", file: "`src/features/react/commands.ts`" },
  ],
  facts: [
    { fact: "A vote cannot be taken back", reliesOn: "`vote` in `src/features/react/commands.ts` says it" },
    { fact: "A repost or vote that is not allowed answers `Error performing query.`", reliesOn: "the checks before the request in `src/features/react/commands.ts`" },
  ],
});
