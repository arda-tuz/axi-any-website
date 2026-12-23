import { defineGroupSkill } from "axi-site-kit";

/** What the two generated skills say about this group. */
export default defineGroupSkill({
  start: ["post view", "post comments", "post comment"],
  sections: [
    { heading: "Posts", body: "`post view` reads a post by `p-<id>` or by its address, also on a publication's own domain; `--full` gives long texts whole, `--translate` gives them in the owner's language. For a post for paying readers it says what is missing. `post comments` prints the comments as a tree. Share links are printed without the reader's token, except with `--full`. `post comment` works without a browser, also as an answer (`--to c-...`)." },
  ],
  files: [
    { fact: "Reading, comments, likes, restacks", file: "`src/features/post/commands.ts`" },
    { fact: "A post as a row, who can read it", file: "`src/format.ts`" },
  ],
  facts: [
    { fact: "A post by its name in the address is asked on the publication's own host, everything else on substack.com", reliesOn: "`loadPost` in `src/refs.ts`" },
    { fact: "The orders of the comments are `best_first`, `most_recent_first`, `oldest_first`; any other word is answered with the best first and no complaint", reliesOn: "`SORTS` in `src/features/post/commands.ts`" },
    { fact: "The site says how long the whole post is, also when it sends only the free part", reliesOn: "`read` in `src/features/post/commands.ts`" },
  ],
});
