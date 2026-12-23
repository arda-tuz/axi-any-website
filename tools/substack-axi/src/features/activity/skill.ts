import { defineGroupSkill } from "axi-site-kit";

/** What the two generated skills say about this group. */
export default defineGroupSkill({
  start: ["activity list", "activity unread"],
  sections: [
    { heading: "Activity", body: "`activity` lists who answered, liked, restacked, followed or mentioned, with the note or post it is about; `activity unread` gives the numbers of the bell and of the messages. Reading clears nothing: only `activity seen` does, as opening the page would." },
  ],
  files: [
    { fact: "Activity, the unread numbers, marking as seen", file: "`src/features/activity/commands.ts`" },
  ],
  facts: [
    { fact: "The answer of the unread count has `count` and `max` (more than it counts); marking as seen needs the time in `after`, an empty body is refused with 400", reliesOn: "`seen` in `src/features/activity/commands.ts`" },
    { fact: "What an activity is about stands in lists beside it (comments, posts, users), found by id", reliesOn: "`row` in `src/features/activity/commands.ts`" },
  ],
});
