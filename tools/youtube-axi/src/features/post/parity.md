# post: One post of a channel

| ID | Feature | Where on the page | Command | Status | Evidence |
|---|---|---|---|---|---|
| post-view | A post whole: words, pictures, video, poll, numbers | `/post/<id>` | `youtube-axi post view <post>` | covered | fixtures: resolve, browse; test: "a post whole: its words, its poll, its numbers, the own like"; live: 2026-12-24 |
| post-like | Like, dislike and take back on a post | `/post/<id>`, its thumbs | `youtube-axi post like <post>`, `youtube-axi post dislike <post>`, `youtube-axi post unlike <post>` | covered | fixtures: comment-act, browse; test: "like, dislike and take back, each with its own way back"; live: 2026-12-24 |
