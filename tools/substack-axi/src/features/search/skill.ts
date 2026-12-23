import { defineGroupSkill } from "axi-site-kit";

/** What the two generated skills say about this group. */
export default defineGroupSkill({
  start: ["search top", "search posts", "search people"],
  sections: [
    { heading: "Search", body: "`search top` gives the best hits of every kind; `recent`, `posts`, `people`, `pubs` and `podcasts` are its tabs. `search posts` takes `--since`, `--language` and `--in`. Inside one publication: `pub posts <name> --search`; in what one person wrote: `people search`." },
  ],
  files: [
    { fact: "The search tabs", file: "`src/features/search/commands.ts`" },
  ],
  facts: [
    { fact: "Every tab is an endpoint of its own with its own page counter", reliesOn: "`src/features/search/api.ts`" },
  ],
});
