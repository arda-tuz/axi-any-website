# feed: Home

| ID | Feature | Where on the page | Command | Status | Evidence |
|---|---|---|---|---|---|
| feed-read | Read For you and Following | `/for_you`, `/following` | `threads-axi feed list`, `threads-axi feed list <tab>` | covered | fixtures: feed; test: "Home: both timelines by pages, a repost under its author, and the people between the posts"; live: 2026-12-23 |
| feed-tabs | See the tabs of Home | `/`, the names above the posts | `threads-axi feed tabs` | covered | fixtures: feed-tabs; test: "the tabs of Home hold the own feeds, each with the command that opens it"; live: 2026-12-23 |
| feed-order | Choose the tab that Home opens with, and the order of the others | `/`, the tabs, More, Edit feeds | `threads-axi feed arrange <tab>` | covered | fixtures: feed-arrange, feed-tabs; test: "the tabs of Home are put into another order, and back"; live: 2026-12-23 |
| feed-less | Not interested, with a reason, and back | a post, More, Not interested | `threads-axi feed not-interested <post>`, `threads-axi feed show-again <post>` | covered | fixtures: feed-hide, feed-reason, feed-unhide; test: "not interested hides a post and says why; show-again takes it back"; live: 2026-12-23 |
