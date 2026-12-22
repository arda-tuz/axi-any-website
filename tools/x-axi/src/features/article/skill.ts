import { defineGroupSkill } from "axi-site-kit";

/** What the two generated skills say about this group. */
export default defineGroupSkill({
  start: ["article view", "article download"],
  sections: [
    {
      heading: "Articles",
      body: "An article hangs on a post; `x-axi post <post>` shows its title and first words. `x-axi article <post>` prints all of it as Markdown: headings, lists, quotes, tables, code, links, pictures with their captions and addresses, embedded posts with their text. A long article (some have 100,000 characters) is better saved: `x-axi article download <post> --out <folder>` writes `<post>.md`, with the pictures and videos beside it, to be read in parts.",
    },
  ],
  files: [{ fact: "An article's blocks and entities as Markdown", file: "`src/features/article/markdown.ts`" }],
  facts: [
    { fact: "Tables and code of an article are entities of the type `MARKDOWN` and missing in X's own `plain_text`; places in a block are counted in characters, not in UTF-16 units", reliesOn: "`markdown.ts`" },
    { fact: "`ArticleByTweetId` allows 50 requests in 15 minutes", reliesOn: "one request per article, one more for each embedded post" },
  ],
});
