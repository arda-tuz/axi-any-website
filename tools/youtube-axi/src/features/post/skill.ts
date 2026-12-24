import { defineGroupSkill } from "axi-site-kit";

/** What the two generated skills say about this group. */
export default defineGroupSkill({
  start: ["post view"],
  files: [
    { fact: "One post, its poll, your like", file: "`src/features/post/commands.ts`; its screen: `src/post.ts`" },
  ],
  facts: [
    { fact: "A post has a screen of its own, which `resolve` finds from its address (`FEpost_detail`)", reliesOn: "`postScreen` in `src/post.ts`" },
    { fact: "YouTube cuts the words of a long link; the whole address stands beside them", reliesOn: "`wholeLink` in `src/items.ts`" },
    { fact: "A post is liked by the act of a comment (`perform_comment_action`); each thumb holds one act for pressing it and one for taking it back", reliesOn: "`act` in `src/features/post/commands.ts`" },
  ],
});
