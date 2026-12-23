import { defineGroupSkill } from "axi-site-kit";

/** What the two generated skills say about this group. */
export default defineGroupSkill({
  start: ["feed list"],
  sections: [
    { heading: "Home feed", body: "`feed` prints the feed as the page orders it, posts (`p-...`), notes (`c-...`) and chat threads (`cp-...`) mixed, and `why` each is there. `feed tabs` names the tabs, `feed list --tab following` opens one. Substack makes the feed anew each time: go on with `--after`, not with a second first page." },
  ],
  files: [
    { fact: "The feed, its tabs, hiding", file: "`src/features/feed/commands.ts`" },
    { fact: "One row of a mixed list", file: "`feedRow` in `src/format.ts`" },
  ],
  facts: [
    { fact: "Boxes of suggestions stand among the items and have neither post nor note", reliesOn: "`feedRow` in `src/format.ts` leaves them out" },
  ],
});
