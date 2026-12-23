# activity: Activity

| ID | Feature | Where on the page | Command | Status | Evidence |
|---|---|---|---|---|---|
| activity-read | See who answered, liked, restacked or followed | `/activity` | `substack-axi activity list` | covered | fixtures: activity; test: "activity list says who did what to which of your things, and goes on where it ended"; live: 2026-12-23 |
| activity-count | See how much is new | the bell and the envelope in the side bar | `substack-axi activity unread` | covered | fixtures: activity-unread, messages-unread; test: "activity seen clears what is new, says so, and does nothing a second time"; live: 2026-12-23 |
| activity-clear | Mark all activity as seen | opening `/activity` | `substack-axi activity seen` | built: no-live-instance: nothing was new on the days of the build; the command answered "already seen" live | fixtures: activity-seen; test: "activity seen clears what is new, says so, and does nothing a second time" |
