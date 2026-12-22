import { defineGroupSkill } from "axi-site-kit";

/** What the two generated skills say about the instr-posting group. */
export default defineGroupSkill({
  start: ["instr-posting form", "instr-posting scheduled"],
  sections: [
    {
      heading: "New Post as an instructor: Posting Options, Post To, polls, the Scheduled bin",
      body: [
        "`__BIN__ instr-posting form` is the instructor's New Post form of a class the account teaches: the three Post Types (a poll only where the class has the paid feature, else the page's notice), Post To (Entire Class; Class Group with only the account's OWN groups, as the page offers a professor too; Individual Student(s) / Instructor(s) with \"All Instructors\" and the members' ids; Live Q&A only while a session runs), the folders, the three editors and every Posting Option in the page's words, each with the `create` flag that sets it. Two requests at the same time; nothing changes.",
        "`create` posts at once, as Post My Note/Question does: `--type note|question|poll` (default note, as the instructor's form opens), `--summary` (at most 100 characters), `--body` or `--body-file`, `--folders` (at least one), `--editor md|rte|plain`, and Post To `--to class|group:<name>|instructors|me|<ids>`. The instructor's options: `--announcement` (a note only; it also appears on the course page), `--email-now` (bypasses the students' email settings), `--reading-list` with `--reading-list-until <time>` (else removed manually) and `--read-to-post`, `--schedule <time>` (UTC unless an offset is given; whole and half hours, in the future). Announcements and email now reach every member at once: try them with `--dry-run`, which prints the exact request. A poll takes `--choice` (repeated), `--explanation`, `--multiple`, `--close-after`, `--results`, `--revotes`, `--poll-names`, `--visible-later`.",
        "A scheduled post is a saved draft with a send time: `create --schedule` saves the form first, then schedules that draft; `scheduled` lists the bin (newest saved first, with each send time), `unschedule <id>` keeps it as a draft, `post-write draft-delete <id>` deletes it. `audience <post> --to <who>` changes who sees an existing post and keeps it on the reading list if it is on it. A student's New Post is `post-write create`; \"All my groups\" (one post per group) is `post-write create --to group:all`.",
      ].join("\n\n"),
    },
  ],
  files: [{ fact: "The instructor's New Post: the class page reading, times, audiences (shared.ts) and the five commands (commands.ts)", file: "`src/features/instr-posting/`" }],
  facts: [
    { fact: "Groups, folders, the licence (`licensing.allow_new_polls`) and the reading-list setting (`config.must_read`) are the class's networks[] entry of window.USER on /class/<id>; the account's groups are `USER.config.feed_groups`", reliesOn: "instr-post-form" },
    { fact: "`content.create` takes the options in `config`: `is_announcement: 1` (a note), `bypass_email: 1` with the top-level `prof_override: true`, `must_read: true` (+ `must_read_to_post`, `must_read_expire` ms), `feed_groups` (a group id, or ids with `instr_<nid>` and the author)", reliesOn: "instr-post-create" },
    { fact: "Scheduling is `network.save_draft {nid, draft}` then `content.create` with `draftId` and `config.schedule_later: true, schedule_later_time: <ms>`; the answer is `{scheduled: true}` and the draft gets `scheduled: <ms>` in `network.get_my_feed`'s `drafts`", reliesOn: "instr-post-schedule" },
    { fact: "`network.unschedule_post {nid, id}` answers \"OK\" also for an id that is not there", reliesOn: "instr-post-unschedule" },
    { fact: "An instructor's edit (`content.update`) sends `visibility` (\"all\", a group id or the recipients) and the reading-list state (`must_read: true` with `must_read_reset` or `must_read_expire`); `must_read: false` takes the post off the reading list", reliesOn: "instr-post-audience" },
  ],
});
