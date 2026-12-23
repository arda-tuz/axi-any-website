import { defineGroupSkill } from "axi-site-kit";

/** What the two generated skills say about this group. */
export default defineGroupSkill({
  start: ["search posts", "search people"],
  files: [
    { fact: "Posts, people, suggestions", file: "`src/features/search/commands.ts`" },
  ],
  facts: [
    { fact: "The search box asks for words and for people at once, and mostly gets people only", reliesOn: "`suggest` in `src/features/search/commands.ts`" },
    { fact: "For many words Top and Recent give the same posts, and the filters of the page (from, after, before) change nothing", reliesOn: "`search posts` offers `--order` only" },
  ],
});
