import { defineGroupSkill } from "axi-site-kit";

/** What the two generated skills say about this group. */
export default defineGroupSkill({
  start: ["explore leaders"],
  sections: [
    { heading: "Finding publications", body: "`explore leaders --topic technology --ranking paid` is a leaderboard; `explore topics` names the topics. `explore recommended` and `explore listen` are what Substack puts forward for this account." },
  ],
  files: [
    { fact: "Leaderboards, recommendations, podcasts", file: "`src/features/explore/commands.ts`" },
  ],
  facts: [
    { fact: "A page of a leaderboard has 25 places, counted from 0", reliesOn: "`leaders` in `src/features/explore/commands.ts`" },
  ],
});
