import { defineGroupSkill } from "axi-site-kit";

/** What the two generated skills say about this group. */
export default defineGroupSkill({
  start: ["comment <page>", "comment add <page> \"Looks **good**\" --on \"the last quarter\""],
  sections: [
    { heading: "Comments", body: "`comment <page>` prints the open threads with their ids and those of each comment; `--resolved` and `--all` show the rest. `comment add <page> --on \"<words>\"` hangs the comment on these words, `--reply <thread>` answers a thread; a block id in place of the page comments on that block. Edit, delete, react and resolve work on every plan, though the MCP tools for them do not." },
  ],
  files: [{ fact: "Comments, threads, reactions", file: "`src/features/comment/commands.ts`, `threads.ts`" }],
  facts: [
    { fact: "A page keeps one open discussion of its own: every comment on the page as a whole goes into it", reliesOn: "`comment add` in `src/features/comment/commands.ts`" },
    { fact: "A comment inside an open discussion can be resolved by itself", reliesOn: "`src/features/comment/threads.ts`" },
  ],
});
