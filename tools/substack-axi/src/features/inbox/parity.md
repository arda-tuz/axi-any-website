# inbox: Inbox and library

| ID | Feature | Where on the page | Command | Status | Evidence |
|---|---|---|---|---|---|
| inbox-read | The posts that arrived, by priority or by time; also the history, the archived and the paid ones | `/inbox`, `/history` | `substack-axi inbox list`, `substack-axi inbox list --sort recent`, `substack-axi inbox list --tab <tab>` | covered | fixtures: inbox-top, inbox-posts; test: "the inbox and its tabs: what is new, and how far a post was read"; live: 2026-12-23 |
| inbox-saved | Everything saved: posts, notes, links, lists | `/saved` | `substack-axi inbox saved` | covered | fixtures: inbox-saved; test: "saved things of one kind or all"; live: 2026-12-23 |
| inbox-put-away | Archive a post and put it back | `/inbox`, a post, Archive | `substack-axi inbox archive <post>`, `substack-axi inbox unarchive <post>` | covered | fixtures: inbox-archive, inbox-unarchive; test: "archive a post and put it back; twice is no second change"; live: 2026-12-23 |
