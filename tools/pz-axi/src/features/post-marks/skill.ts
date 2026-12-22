import { defineGroupSkill } from "axi-site-kit";

/** What the two generated skills say about this group. */
export default defineGroupSkill({
  start: ["post-marks good", "post-marks follow"],
  sections: [
    {
      heading: "Marks on a post and its parts",
      body: [
        "`__BIN__ post-marks good <target>` presses the thumbs button and `undo-good` takes it back. The target is the post (`@7`, `7`, its id), `7 --answer instructors|students` for an answer, `@7_f1` (or `@7_if1`) for a followup, `@7_f1 --reply 2` for its second reply. The output uses the page's word: good question / good note on the post; thanks! on an answer (good answer for an instructor); helpful! on a followup or reply (good comment when its author is an instructor); `endorsements` is the count next to the button.",
        "`follow` / `unfollow`, `favorite` / `unfavorite` and `archive` / `unarchive` (hide the post from this account's own feed) take a post. Each command reads the state before and after, so `changed` shows the site's own data and a repeat is a no-op: the thumbs, follow and favorite read the post (4 requests for a read post); archive reads the feed's \"Posts I Archived\" list and opens no post that has a mark (3 requests for a post id). Reading keeps the post's unread mark as it was, like `post-read view`; an updated post is not read unless `--mark-read` is given.",
        "`flag <post or followup>` (`--answer instructors|students` for an answer) reports it to the Piazza Team: it reaches people, so run it only when the user asked for exactly that. Nothing on the post shows it afterwards; the outcome is what the site accepted.",
      ].join("\n\n"),
    },
  ],
  files: [{ fact: "Marks on posts, answers, followups and replies (thumbs, follow, favorite, archive, flag)", file: "`src/features/post-marks/`" }],
});
