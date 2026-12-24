import { defineGroupSkill } from "axi-site-kit";

/** What the two generated skills say about this group. */
export default defineGroupSkill({
  sections: [{ heading: "Favorites", body: "`favorite move` takes several pages and puts them in the order they are named." }],
  files: [{ fact: "Favorites", file: "`src/features/favorite/commands.ts`" }],
  facts: [
    { fact: "The tool wants full addresses of pages and refuses bare ids", reliesOn: "`urls` in `src/features/favorite/commands.ts`" },
  ],
});
