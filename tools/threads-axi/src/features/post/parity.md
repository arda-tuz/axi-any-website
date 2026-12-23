# post: One post

| ID | Feature | Where on the page | Command | Status | Evidence |
|---|---|---|---|---|---|
| post-read | Read a post with what stands around it | `/@<name>/post/<code>` | `threads-axi post view <post>` | covered | fixtures: post-one, post-below, post-above, post-views, posts-archived, person-id; test: "a post is read whole: its words, files, poll, quote, numbers, the posts above it, the thread and the replies"; live: 2026-12-23 |
| post-thread | Read the whole thread of an author | `/@<name>/post/<code>`, the posts joined by a line | `threads-axi post thread <post>` | covered | fixtures: post-one, post-below, post-above; test: "the thread of an author from its first post to its last"; live: 2026-12-23 |
| post-activity | See who liked, reposted and quoted a post | a post, View activity | `threads-axi post likers <post>`, `threads-axi post reposters <post>`, `threads-axi post quotes <post>` | covered | fixtures: post-activity; test: "likes, reposts and quotes of a post, and how many Threads does not name"; live: 2026-12-23 |
| post-files | Save the pictures and videos of a post | a post, a picture | `threads-axi post download <post>` | covered | fixtures: post-one; test: "the files of a post are saved once, with a list of what is what"; live: 2026-12-23 |
| post-look | See the pictures and hear the videos of a post | a post, its pictures and videos | `threads-axi post look <post>` | covered | fixtures: post-one; test: "the pictures of a post on one sheet"; live: 2026-12-23 |
