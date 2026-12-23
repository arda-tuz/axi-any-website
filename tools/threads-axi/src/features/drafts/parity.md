# drafts: Drafts and scheduled posts

| ID | Feature | Where on the page | Command | Status | Evidence |
|---|---|---|---|---|---|
| drafts-read | See the drafts and the scheduled posts | New thread, Drafts | `threads-axi drafts list`, `threads-axi drafts scheduled` | covered | fixtures: drafts-all; test: "the drafts and the scheduled posts are two lists"; live: 2026-12-23 |
| drafts-keep | Keep a draft, change it, delete it | New thread, Cancel, Save | `threads-axi drafts save --text <text>`, `threads-axi drafts edit <draft> --text <text>`, `threads-axi drafts delete <draft>` | covered | fixtures: drafts-create, drafts-update, drafts-delete; test: "a draft is kept, changed, given a time, and deleted"; live: 2026-12-23 |
| drafts-time | Schedule a post, change the time, take it away | New thread, Schedule | `threads-axi drafts schedule --text <text> --at <time>`, `threads-axi drafts reschedule <draft> --at <time>`, `threads-axi drafts unschedule <draft>` | covered | fixtures: drafts-schedule, drafts-create; test: "a time that Threads sets and answers with an error is reported as set"; live: 2026-12-23 |
