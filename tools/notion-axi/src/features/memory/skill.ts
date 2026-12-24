import { defineGroupSkill } from "axi-site-kit";

/** What the two generated skills say about this group. */
export default defineGroupSkill({
  sections: [
    { heading: "Memory", body: "Memories are what the user wants every agent to know; save one only when the user asks for it. A new memory is found by `memory search` after about a minute, and is in `memory` at once. The first memory makes the About page and the database." },
  ],
  files: [{ fact: "Memories and the About page", file: "`src/features/memory/commands.ts`" }],
  facts: [
    { fact: "Where the memories are is only in the text that the MCP tool `fetch` answers for the id `memory`", reliesOn: "`home` in `src/features/memory/commands.ts`" },
  ],
});
