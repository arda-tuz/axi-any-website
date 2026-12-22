import { defineGroupSkill } from "axi-site-kit";

/** What the two generated skills say about this group. */
export default defineGroupSkill({
  sections: [
    {
      heading: "Bookmarks",
      body: "`x-axi bookmarks` lists them in the order of saving, the last one saved first; `saved` is that time and `at` the post's own date, which is another thing. `--oldest --limit N` reads the whole list and gives its other end, `--all` everything. `--folder \"<name>\"` works with all of these; emoji, case and accents of the name do not matter, except for `delete-folder`, which has no undo and wants the exact name. A post can be in several folders: `bookmarks folders --post <id>` says which, `bookmarks --with-folders` says it for each row. `bookmarks add <post> --folder \"<name>\"` saves and files in one step, `bookmarks move` changes the folder, `bookmarks remove` deletes the bookmark and takes it out of every folder, `bookmarks remove --folder` only takes it out of that folder. **A local copy:** `x-axi bookmarks sync` brings it up to date in about 2 s and prints what is new; search it with `grep` instead of reading the whole list from X.",
    },
  ],
  files: [{ fact: "Bookmarks: reading, changing, finding a folder by its name", file: "`src/features/bookmarks/` (`read.ts`, `write.ts`, `folders.ts`, the local copy: `sync.ts`)" }],
  facts: [
    { fact: "The sort index of an entry of the whole bookmark list, shifted right by 20 bits, is the time of saving in milliseconds", reliesOn: "`saved` in `bookmarks list`; checked with a bookmark made for the test on 2026-12-22" },
    { fact: "Putting a post into a folder does not bookmark it; removing the bookmark takes it out of all folders", reliesOn: "`bookmarks add --folder` sends two requests, `bookmarks remove` one" },
    { fact: "X gives up to 100 bookmarks per request, 20 of a folder or a search; folder reads and writes are limited to 50 in 15 minutes, bookmark reads and writes to 500", reliesOn: "page sizes and `stopped_early`" },
  ],
});
