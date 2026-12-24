import { defineGroupSkill } from "axi-site-kit";

/** What the two generated skills say about this group. */
export default defineGroupSkill({
  start: ["history <page>", "history restore <page> --at 2h"],
  sections: [
    { heading: "Versions of a page", body: "`history <page> --since 2h` shows each change before and after. `history show <page> --at <time>` reads the page as it was and `history restore` puts it back; its answer prints the command that undoes it. A time is UTC (`2026-05-01 14:30`), has an offset, or is an age (`90m`, `2h`, `3d`). Of a database `--parts values` puts back only the values of its rows." },
  ],
  files: [{ fact: "Versions, names, snapshots, activity", file: "`src/features/history/commands.ts`" }],
  facts: [
    { fact: "Notion answers `complete` to a restore to a time before the page was made, and changes nothing", reliesOn: "`history restore` in `src/features/history/commands.ts`" },
    { fact: "A name hangs on the last change up to the given time, not on the time itself", reliesOn: "`history name` in `src/features/history/commands.ts`" },
    { fact: "The MCP tool restore-version wants a word that the user agreed; the page's own request does the same without it", reliesOn: "`history restore` in `src/features/history/commands.ts`" },
  ],
});
