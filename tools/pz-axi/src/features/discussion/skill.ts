import { defineGroupSkill } from "axi-site-kit";

/** What the two generated skills say about this group. */
export default defineGroupSkill({
  start: ["discussion followup", "discussion reply"],
  sections: [
    {
      heading: "Answers, followups and replies under a post",
      body: [
        "`__BIN__ discussion followup <post> --body <text>` starts a followup discussion under a post and `reply @7_f1 --body <text>` replies to one; both reach the class at once. `--attach <file>` uploads a file and links it at the end of the text, `--anonymous stud|full` hides the name as far as the class allows, `--instructors-only` (instructors) starts one only instructors see (`@7_if1`). The output gives the new item's reference for the next command. Try a write with `--dry-run` first: it sends nothing, not even the read of the post. `--text <text>` instead of `--body` sends plain text: every character arrives as typed.",
        "`answer <post> --body <text>` saves the whole students' answer of a question (one answer the class writes together; every save is a new version), `--instructors` the instructors' answer; if someone saves it between the read and the save, the site keeps theirs and the command says so (run it again). `answer-edit <post>` opens the answer's editor on the site (others then see that this account is editing it) and prints what it opens with; `answer-edit <post> --cancel` closes it.",
        "`edit @7_f1 [--reply 2] --body <text>` replaces the text of a followup or reply, `resolve` / `unresolve @7_f1` flip the followup's switch, `delete @7_f1 [--reply 2]` deletes it for good (a followup with its replies; the later ones move down one number), and `draft <post | @7_f1> --body <text> | --discard` keeps the draft the page's editor opens with. Each command reads the post first (3 requests for a read post); reading keeps the post's unread mark, an updated post is not read unless `--mark-read`, and a repeat of the same change is a no-op. Writing an answer, a followup or a reply marks the post read, as on the page.",
      ].join("\n\n"),
    },
  ],
  files: [{ fact: "Answers, followups, replies, the Resolved switch, deleting them, and their drafts", file: "`src/features/discussion/`" }],
});
