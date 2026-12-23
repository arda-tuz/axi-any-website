import { defineGroupSkill } from "axi-site-kit";

/** What the two generated skills say about this group. */
export default defineGroupSkill({
  start: ["feed list"],
  sections: [
    { heading: "Home", body: "`feed` is For you, `feed list following` the other tab; `feed tabs` names all tabs with the own feeds, each with its command, and `feed arrange <tab>...` puts tabs first: Home opens with the first one. `feed not-interested` hides a post, `feed show-again` takes that back." },
  ],
  files: [
    { fact: "The two timelines, the tabs and their order, hiding a post", file: "`src/features/feed/commands.ts`" },
  ],
  facts: [
    { fact: "Between the posts of For you stands a box of people whose entry has no thread", reliesOn: "`people_suggested_between_the_posts` in `src/features/feed/commands.ts`" },
  ],
});
