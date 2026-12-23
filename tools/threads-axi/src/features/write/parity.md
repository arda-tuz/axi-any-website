# write: Write

| ID | Feature | Where on the page | Command | Status | Evidence |
|---|---|---|---|---|---|
| write-post | Publish a post, under a topic, with who can reply | New thread, Post | `threads-axi write post --text <text>` | covered | fixtures: post-text; test: "a post of words, with a topic and who can reply; the longest text goes, one more sign does not"; live: 2026-12-23 |
| write-files | Publish pictures and videos | New thread, Attach media | `threads-axi write post --file <path>` | covered | fixtures: upload-picture, upload-video, post-file, post-files; test: "pictures and a video: each file is sent first, then the post that names them"; live: 2026-12-23 |
| write-poll | Publish a poll | New thread, Add a poll | `threads-axi write post --text <text> --poll <answer>` | covered | fixtures: post-text; test: "a poll"; live: 2026-12-23 |
| write-thread | Publish a thread | New thread, Add to thread | `threads-axi write thread --post <text>` | covered | fixtures: post-text; test: "a thread goes out post by post, each below the one before"; live: 2026-12-23 |
| write-quote | Quote a post | a post, the repost button, Quote | `threads-axi write quote <post> --text <text>` | covered | fixtures: post-text; test: "a quote, a reply, and the deletion of an own post; another person's stays"; live: 2026-12-23 |
| write-comment | Reply to a post | a post, Reply | `threads-axi write comment <post> --text <text>` | covered | fixtures: post-text; test: "a quote, a reply, and the deletion of an own post; another person's stays"; live: 2026-12-23 |
| write-delete | Delete an own post | an own post, More, Delete | `threads-axi write delete <post>` | covered | fixtures: post-delete; test: "a quote, a reply, and the deletion of an own post; another person's stays"; live: 2026-12-23 |
| write-edit | Change the text of an own post in its first 15 minutes | an own post, More, Edit | `threads-axi write edit <post> --text <text>` | needs-browser | fixtures: post-one; test: "the change of a text is checked, and the page does it by the printed steps"; steps followed: 2026-12-23 |
