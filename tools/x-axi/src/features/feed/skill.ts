import { defineGroupSkill } from "axi-site-kit";

/** What the two generated skills say about this group. */
export default defineGroupSkill({
  sections: [
    {
      heading: "Home",
      body: "`x-axi feed` is the For you tab. X picks new posts for every read, so running it again is the refresh button; the printed `--after` goes on with the next row instead: the rest of a page that `--limit` cut is kept here for a day, because X would not send it again. `--tab Following` is newest first, `--tab \"<name>\"` a pinned tab. `feed not-interested <post>` asks X for fewer posts like one that `feed` printed; it was never sent live.",
    },
  ],
  files: [{ fact: "The home timelines", file: "`src/features/feed/`" }, { fact: "\"Not interested\": what X sends beside a post for it, kept for a day", file: "`src/features/feed/feedback.ts`" }],
  facts: [{ fact: "A page of Home holds `response_objects.feedback_actions`; the action `DontLike` of an entry has a `feedback_url` whose `action_metadata` names post and reader. The page posts it to `/2/timeline/feedback.json`", reliesOn: "`feed not-interested`" }],
});
