# notifications: Activity

| ID | Feature | Where on the page | Command | Status | Evidence |
|---|---|---|---|---|---|
| notifications-read | See what happened, all or one kind | `/activity` | `threads-axi notifications list` | covered | fixtures: notifications-list; test: "what happened, by kinds, with the post or person behind it"; live: 2026-12-23 |
| notifications-count | See how much is new | the heart in the side bar | `threads-axi notifications count` | covered | fixtures: notifications-count; test: "the number of new ones, and marking all as seen"; live: 2026-12-23 |
| notifications-seen | Mark everything as seen | opening `/activity` | `threads-axi notifications seen` | built: no-live-instance: nothing was new on the day of the build | fixtures: notifications-seen; test: "the number of new ones, and marking all as seen" |
