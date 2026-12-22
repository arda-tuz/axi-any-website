# comments: The comments of a post

| ID | Feature | Where on the page | Command | Status | Evidence |
|---|---|---|---|---|---|
| comments-list | Read the comments of a post, page by page | a post's page, below the post | `x-axi comments <post>` | covered | fixtures: comments-page; test: "comments pages: --limit N prints exactly N rows, nested ones too, and --after goes on with the next: none is lost or printed twice"; live: 2026-12-22; left out on purpose: the display names of the people who comment (`by` has the handle), their bio and place |
| comments-nested | Read the replies to a comment | a post's page, Show replies | `x-axi comments <post> --all` | covered | fixtures: comments-page; test: "comments --all reads every reply to the last level, the probable spam and what the author hid, each marked"; live: 2026-12-22 |
| comments-sort | Order the comments: relevant, recent, liked | a post's page, the order menu | `x-axi comments <post> --sort <order>` | covered | fixtures: comments-page; test: "comments --sort asks X for the order, --fields and --translations choose the columns"; live: 2026-12-22 |
| comments-hidden | Read the comments behind Show probable spam | the end of the comments | `x-axi comments <post> --all` | covered | fixtures: comments-page, comments-hidden-by-author; test: "comments --all reads every reply to the last level, the probable spam and what the author hid, each marked"; live: 2026-12-22 |
| comments-media | List and download the attachments of comments | a comment's pictures and videos | `x-axi comments download <post> --out <folder>` | covered | fixtures: comments-page, comments-picture; test: "comments download saves the attachments of the comments it reads, once"; live: 2026-12-22 |
