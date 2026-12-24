import { defineGroupSkill } from "axi-site-kit";

/** What the two generated skills say about this group. */
export default defineGroupSkill({
  sections: [
    { heading: "Skills kept in Notion", body: "A skill is a page with instructions for agents. `skill download <skill> --out ~/.claude/skills` saves it as a folder with a SKILL.md, `skill upload <folder> --to <skill>` writes the changed folder back. A new skill is turned on at once; `skill set` says where it shows." },
  ],
  files: [{ fact: "Skills and plugins", file: "`src/features/skill/commands.ts`, packing in `archive.ts`" }],
  facts: [
    { fact: "`create-pages` drops `skill_description` without a word; a second request writes it", reliesOn: "`skill create` in `src/features/skill/commands.ts`" },
    { fact: "The settings of skills are in `space_view.settings.ai_prompts`", reliesOn: "`prompts` in `src/features/skill/commands.ts`" },
  ],
});
