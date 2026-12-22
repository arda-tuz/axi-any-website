# notifications: Notifications

| ID | Feature | Where on the page | Command | Status | Evidence |
|---|---|---|---|---|---|
| notifications-list | Read the notifications | Notifications, tab All | `x-axi notifications` | covered | fixtures: notifications-list, notifications-badge; test: "notifications lists who did what, newest first, marks the new ones, and leaves the bell alone"; live: 2026-12-22 |
| notifications-mentions | Read the mentions | Notifications, tab Mentions | `x-axi notifications mentions` | covered | fixtures: notifications-list; test: "notifications mentions prints them as posts"; live: 2026-12-22 |
| notifications-count | See how many are unread | the number on the bell | `x-axi notifications count` | covered | fixtures: notifications-badge; test: "notifications count says how many are unread, and an X that refuses is an error"; live: 2026-12-22 |
| notifications-seen | Mark them as seen | opening the page does it | `x-axi notifications seen` | built: account-change: it clears the owner's unread marks and has no undo | fixtures: notifications-seen; test: "notifications seen clears the bell up to the newest one; a dry run and a second run send nothing" |
| notifications-posts | Read the posts behind "New post notifications" | Notifications, a click on such a row; accounts whose bell is on | `x-axi notifications posts` | covered | fixtures: notifications-posts; test: "notifications posts reads the posts behind 'New post notifications', and the row says so"; live: 2026-12-22 |
