import { defineGroupSkill } from "axi-site-kit";

/** What the two generated skills say about the instr-live group. */
export default defineGroupSkill({
  start: ["instr-live session"],
  sections: [
    {
      heading: "Live Q&A as its instructor runs it: start, stop, post into the session, close upvotes, move to the class feed",
      body: [
        "`__BIN__ instr-live session` is the LIVE Q&A page of a class the account teaches: whether a session runs and until when, the button to start (five durations) or stop it, the questions of every session with their upvotes and the instructor's buttons, and the ended sessions. It opens no post, so nothing is marked read. A student's view is `class-extra live`.",
        "Writes: `start --hours 1|2|3|24|168` (class-wide: while a session runs, everyone's New Post is preset to it; one session at a time, and a session stays in the class's list for good), `stop`, `ask --summary --body --folders` (New Post with Post To \"Live Q&A session\"; the way to post into the running session, for a student too, since `post-write create` and `instr-posting create` post to the class), `close-upvotes <post>` (only during the question's own session; cannot be undone) and `to-feed <post>` (Move to class feed, from the running or an ended session; cannot be undone). Each takes `--dry-run`, which prints the exact request and sends nothing.",
        "When a session ends, its questions leave the class feed and are listed only in the Live Q&A feed until `to-feed` moves them. Stop a session you started for the user as soon as they say it is over.",
      ].join("\n\n"),
    },
  ],
  files: [{ fact: "Live Q&A for instructors: the sessions and the live feed as the site answers them (shared.ts) and the six commands (commands.ts)", file: "`src/features/instr-live/`" }],
  facts: [
    { fact: "`network.set_live_state {nid, new_state: true, hours}` starts a session and `{nid, new_state: false}` stops it; both answer `{sessions: {l0: {id, uid, start, end}, ...}, current}`, `current` only while one runs, and a session stopped by hand keeps its `end`", reliesOn: "instr-live-qa" },
    { fact: "The class page's `window.USER.feed_prefetch.live` is the same object, so one page read tells the role, the folders and the running session", reliesOn: "instr-live-qa" },
    { fact: "A post goes into the running session with `config: {live: \"<session id>\"}` on `content.create`; the page never sets it on an edit", reliesOn: "instr-live-question" },
    { fact: "`content.upvote_close {cid}` sets `live_closed` on the live feed's item and answers \"OK\"", reliesOn: "instr-live-close-upvotes" },
    { fact: "`content.convert_live_to_regular {cid}` answers \"OK\"; the post then has no `live` and leaves `network.filter_feed {live: 1}`, but keeps its tag \"live\"", reliesOn: "instr-live-to-feed" },
  ],
});
