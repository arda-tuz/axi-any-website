import { defineGroupSkill } from "axi-site-kit";

/** What the two generated skills say about this group. */
export default defineGroupSkill({
  sections: [
    { heading: "Suggested edits", body: "`suggest add <page> --old \"<words>\" --new \"<words>\"` proposes a change that somebody accepts or rejects; without `--new` the words should go, with `--insert after` the new ones stand beside the old. In a text, `[-old-]{+new+}` marks a suggestion that is open. Accepted and rejected ones leave the list of the page; `suggest show <id>` still knows them." },
  ],
  files: [{ fact: "Suggested edits", file: "`src/features/suggest/commands.ts`" }],
  facts: [
    { fact: "A suggestion is a discussion of the type `suggestion`, with the marks `si` (new) and `sr` (old) on the pieces of the text", reliesOn: "`src/features/suggest/commands.ts`" },
    { fact: "The MCP tools for suggestions answer on a Business plan only; the page's own transactions work on every plan", reliesOn: "`src/features/suggest/commands.ts`" },
  ],
});
