# sync: parity rows

A mirror of a class on disk, made of what the open posts and the Resources tab show.

| ID | Feature | Where on the page | Command | Status | Evidence |
|---|---|---|---|---|---|
| sync-run | Mirror of a class on disk: posts as Markdown with answers, followups and files; a second run fetches only what changed (read) | no page of its own: the feed, the open posts and the Resources tab | `pz-axi sync run` | covered | fixtures: network.get_my_feed-drafts, network.filter_feed, content.get, course-page; test: "sync writes every post as Markdown with answers, followups, replies and files, keeps every mark, and names the post it left out"; test: "a second sync sends the course page, the feed and the archived posts alone, and writes nothing"; test: "sync after changes opens only the post that changed, adds the new one, keeps a copy of the one that is gone, and overwrites nothing else"; test: "sync of an inactive class sends no write and leaves its unread post unread"; live: 2026-12-22 |
