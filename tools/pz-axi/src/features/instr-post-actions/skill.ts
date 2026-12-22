import { defineGroupSkill } from "axi-site-kit";

/** What the two generated skills say about the instr-post-actions group. */
export default defineGroupSkill({
  start: ["instr-post-actions menu", "instr-post-actions student-feed"],
  sections: [
    {
      heading: "What an instructor does to a post: menus, pin, reading list, timer, lock, delete, ban, copy, answers, endorsements, followups",
      body: [
        "`__BIN__ instr-post-actions menu <post>` lists the instructor's menus of one post as the page draws them: Post Actions (the \"...\": Convert, Mark as Duplicate, Add to Reading List, Open User Ban Console, Archive, Delete (from everyone's feed), Pin, Copy to Another Class..., Mark as Read or Unread), the feed item's menu, each answer's menu (Edit, Reset Students' Answer) and the User Ban Console's entries (one per contribution in the history slider, with who and when), each item with the command that does it. Every command of the group reads the post so that its unread mark stays, as `post-read` does; a post marked updated is refused unless `--mark-read`.",
        "Writes, each on one post: `pin` / `unpin`; `reading-list` (`--until <time>`, `--read-to-post`, `--remove`; the class needs the reading list on); `timer` (`--length 30m|2h|4h|8h|24h|off`, default the class's length; only a question without an instructors' answer, in a class with Timer Delays on); `lock` (`--at <time>`, `--off`; a paid feature); `delete` (anyone's post; cannot be undone); `ban --entry <n> --days 1|7|14|indefinitely` or `--lift` (the entry from `menu`; instructors cannot be banned); `copy --to <class id>` (another active class the account teaches, as a private post); `reset-answer` (removes the students' answer and its versions; cannot be undone); `answer --body` (the instructors' answer, a new version each time); `endorse` / `unendorse` (`--answer instructors|students` for an answer); `followup --body` (`--instructors-only`). Each takes `--dry-run`, which prints the exact request and sends nothing.",
        "`student-feed` is the feed's view option Display student feed: the class feed without private and group posts, in the account's saved order. A student's versions are other groups' commands: `post-marks good` (endorse), `discussion answer --instructors` / `discussion followup` (the same requests with attachments), `post-write delete` (own posts).",
      ].join("\n\n"),
    },
  ],
  files: [{ fact: "An instructor's post actions: the class page reading and the read guard (shared.ts) and the fifteen commands (commands.ts)", file: "`src/features/instr-post-actions/`" }],
  facts: [
    { fact: "The instructor's Post Actions and feed item menus follow the post (its type; tags `pin` and `no_history`; `is_bookmarked`; the read state) and the class (`config.must_read` of window.USER.networks): 8 and 6 items for a read question, as the page draws them", reliesOn: "instr-post-actions-menu" },
    { fact: "`content.pin {cid}` and `content.unpin {cid}` answer `{item}`, the post's feed item, whose `tags` hold \"pin\" while it is pinned", reliesOn: "instr-pin" },
    { fact: "Add to Reading List is the instructor's edit `content.update` with the post's text, `revision` (its number of versions), `visibility` and `must_read: true` plus `must_read_reset` (removed manually) or `must_read_expire` (ms), and `must_read_to_post`", reliesOn: "instr-reading-list-add" },
    { fact: "`content.update_timer {cid, delay}` counts half hours (1, 4, 8, 16, 48) and `delay: false` clears it; the post's `config.timer` then holds `delay`, `user_id`, `expire` (seconds), `when` (an ISO time) and `enabled: true`, and off `{user_id, enabled: false}`; writing the instructors' answer leaves it, and the page then no longer shows it", reliesOn: "instr-timer" },
    { fact: "An instructor's followup only instructors see is `content.create {type: \"followup\", config: {ionly: true}}`; the page numbers those `if1`, `if2`", reliesOn: "instr-followup-visibility" },
    { fact: "Display student feed is `network.get_my_feed {nid, student_view: true, sort, offset, limit}`", reliesOn: "instr-student-feed" },
  ],
});
