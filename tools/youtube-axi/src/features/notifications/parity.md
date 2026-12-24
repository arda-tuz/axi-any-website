# notifications: The bell

| ID | Feature | Where on the page | Command | Status | Evidence |
|---|---|---|---|---|---|
| notifications-count | See the number on the bell | the bell above every page | `youtube-axi notifications count` | covered | fixtures: unseen; test: "the number on the bell is read without opening it, and opening it sets it to 0"; live: 2026-12-23 |
| notifications-list | Read what the bell says | the bell above every page, opened | `youtube-axi notifications list` | built: no-live-instance: the bell of this account answers with an empty list and YouTube's words for it; the rows were read from the page's program | fixtures: notifications; test: "the number on the bell is read without opening it, and opening it sets it to 0" |
