import { defineGroupSkill } from "axi-site-kit";

/** What the two generated skills say about this group. */
export default defineGroupSkill({
  start: ["saved list", "saved add"],
  sections: [
    { heading: "Saved posts", body: "`saved` lists them, `saved folders` the folders; most commands take `--folder <name or number>`. `saved search` reads the list from the newest on and picks, because Threads has no such search. A folder needs a first post." },
  ],
  files: [
    { fact: "Saved posts and folders", file: "`src/features/saved/commands.ts`" },
  ],
  facts: [
    { fact: "Taking a post out of the saved ones takes it out of every folder", reliesOn: "`remove` in `src/features/saved/commands.ts`" },
    { fact: "Putting a post into a folder and saving it are two requests", reliesOn: "`add` in `src/features/saved/commands.ts`" },
  ],
});
