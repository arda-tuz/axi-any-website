# comments: Comments

| ID | Feature | Where on the page | Command | Status | Evidence |
|---|---|---|---|---|---|
| comments-read | Read the comments of a video with their replies | `/watch?v=`, Comments, Sort by | `youtube-axi comments list <video>`, `youtube-axi comments replies <video> <comment>`, `youtube-axi comments view <video> <comment>` | covered | fixtures: next; test: "the comments of a video as YouTube ranks them, by time, and with the replies below each"; live: 2026-12-24 |
| comments-post | Read the comments of a post | `/post/<id>` | `youtube-axi comments list <post>` | covered | fixtures: resolve, browse; test: "the comments of a post are read and written the same way"; live: 2026-12-23 |
| comments-write | Write, answer, change, delete | `/watch?v=`, Add a comment, Reply, the menu of an own comment | `youtube-axi comments add <video> --text <words>`, `youtube-axi comments reply <video> <comment> --text <words>`, `youtube-axi comments edit <video> <comment> --text <words>`, `youtube-axi comments delete <video> <comment>` | covered | fixtures: comment-write, comment-reply, comment-edit, reply-edit, comment-act, next; test: "write, change, answer, change the answer, delete"; live: 2026-12-23 |
| comments-like | Like, dislike and take back on a comment | a comment, its thumbs | `youtube-axi comments like <video> <comment>`, `youtube-axi comments dislike <video> <comment>`, `youtube-axi comments unlike <video> <comment>` | covered | fixtures: comment-act, next; test: "a vote on a comment and its way back, whichever it was"; live: 2026-12-23 |
