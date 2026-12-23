import { defineGroupSkill } from "axi-site-kit";

/** What the two generated skills say about this group. */
export default defineGroupSkill({
  start: ["drafts list", "drafts save", "drafts schedule"],
  sections: [
    { heading: "Drafts", body: "A line of three dashes in the text starts the next post of a thread. Times are UTC (`2027-01-05 09:30`) or a span from now (`3h`). A draft with pictures or a poll is changed in the page: a change replaces the whole draft." },
  ],
  files: [
    { fact: "Drafts and scheduled posts", file: "`src/features/drafts/commands.ts`" },
  ],
  facts: [
    { fact: "Drafts and scheduled posts are one list; `schedule_publish_status` tells them apart", reliesOn: "`timed` in `src/features/drafts/commands.ts`" },
    { fact: "Setting or taking away a time often answers `Error performing query.` and is done all the same", reliesOn: "`lookAfter` in `src/change.ts`" },
    { fact: "A change replaces the whole draft; the time stays", reliesOn: "`edit` in `src/features/drafts/commands.ts`" },
  ],
});
