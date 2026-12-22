import { defineGroupSkill } from "axi-site-kit";

/** What the two generated skills say about the instr-stats group. */
export default defineGroupSkill({
  start: ["instr-stats glance"],
  sections: [
    {
      heading: "Class at a Glance and Statistics: a class's numbers as its instructors see them",
      body: [
        "`__BIN__ instr-stats` (`instr-stats glance`) is the instructors' Class at a Glance of the class page: Needs Attention or All caught up for unread posts, unanswered questions and (unless the class turns followup resolution off) unanswered followups, total posts and contributions, the average response time, students enrolled, license status, instructor and student responses, whether a Live Q&A session runs, and the class lock options with the `instr-class lock ...` command of each. Two requests at the same time (three when the class has more posts than the page's first part); nothing changes. A class where the account is a student is refused: `feed glance` is the student's panel.",
        "`instr-stats stats` is the Statistics tab's View (usage per day, Class At A Glance, top contributors, askers, answerers, listeners, the participation reports); `instr-stats report` prints View Class Report as its text. `instr-stats export <what>` is one export of the tab's Export (activity, views, folders, threads, live, poll-timestamps, poll-participation) with the page's date range (`--from`, `--to`), kinds of contributions (`--count`) and choices (`--folders`, `--posts`, `--subjects`, `--sessions`); it saves a text answer under the site's file name and never overwrites, refuses a binary (zip) answer, and `--dry-run` prints the exact request. `instr-stats export-class` starts Export Class Content: Piazza emails the account a link.",
        "Statistics are a paid feature: in a class whose licence lacks them, every statistics command is refused after the class page alone, with the notice the tab shows.",
      ].join("\n\n"),
    },
  ],
  files: [{ fact: "Class at a Glance (glance.ts), the Statistics tab (stats.ts, a copy of class-extra's renderer), its exports (export.ts) and the report (report.ts); what the page sends for each export is in docs/api-notes.md", file: "`src/features/instr-stats/`" }],
  facts: [
    { fact: "Class at a Glance is `network.get_instructor_stats {nid}` (nine numbers; `response_time` in seconds or null) plus the class page; unread posts are counted over the loaded feed, which the page tops up with `network.get_my_feed` to 170 posts", reliesOn: "instr-stats-glance" },
    { fact: "The statistics licence is `networks[].licensing.allow_stats` of the class page's `window.USER`; without it the Statistics tab draws only the upgrade notice", reliesOn: "class-page" },
    { fact: "Every export of the tab but two is a POST of `{api, name, nid, params}` as JSON text to `/class_statistics_zip` (`api` network.export_stats or network.export_views); Export Poll Participation is GET `/bulk_poll_statistics/<nid>?day=MMM-DD`; Export Class Content is `network.export_class {nid}`", reliesOn: "instr-stats-export" },
  ],
});
