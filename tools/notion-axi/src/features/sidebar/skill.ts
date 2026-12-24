import { defineGroupSkill } from "axi-site-kit";

/** What the two generated skills say about this group. */
export default defineGroupSkill({
  sections: [{ heading: "The sidebar", body: "A section or a shortcut is a name of `sidebar catalog`, a page, `view://<id>`, or JSON. Removing a section hides it; nothing is lost." }],
  files: [{ fact: "Tabs, sections and shortcuts of the sidebar", file: "`src/features/sidebar/commands.ts`" }],
  facts: [
    { fact: "The site takes the whole sidebar at once: every change reads it first and sends all of it", reliesOn: "`change` in `src/features/sidebar/commands.ts`" },
  ],
});
