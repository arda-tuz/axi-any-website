import { defineGroupSkill } from "axi-site-kit";

/** What the two generated skills say about this group. */
export default defineGroupSkill({
  start: ["explore trends", "explore news"],
  sections: [
    {
      heading: "Trends and news",
      body: "`x-axi explore` prints the trends of the first tab of Explore, `--tab Trending` the long list, `--tab <name>` any other; `search posts \"<search>\"` reads the posts of a trend. `explore news` lists the 20 news stories of today (`--limit` cuts them), `explore story <id>` one with its text, related stories and posts. Those texts are written by Grok, X's AI, from posts: say so when you pass them on.",
    },
  ],
  files: [{ fact: "Trends, the posts below them, news stories", file: "`src/features/explore/commands.ts`" }],
  facts: [
    { fact: "Every tab of Explore and the posts of a story are one operation (`genericTimelineQuery`) with the id of a timeline, which the page names", reliesOn: "`readTab` in `src/features/explore/commands.ts`" },
    { fact: "A news story is a trend whose address is `twitter://trending/<id>`; an id that does not exist answers with a trend without a name", reliesOn: "`storyId` and `story` in `src/features/explore/commands.ts`" },
  ],
});
