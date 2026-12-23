# feed: Home feed

| ID | Feature | Where on the page | Command | Status | Evidence |
|---|---|---|---|---|---|
| feed-home | Read the home feed, and every tab of it | `/home`, the tabs | `substack-axi feed list`, `substack-axi feed list --tab <tab>` | covered | fixtures: feed; test: "the home feed: notes, posts and chats in the page's order, why each is there, and the next page"; live: 2026-12-23 |
| feed-tabs | See which tabs there are | `/home`, the tabs | `substack-axi feed tabs` | covered | fixtures: feed-tabs; test: "the other tabs by the name the page gives them"; live: 2026-12-23 |
| feed-hide | Hide a note from the feed and take that back | a note, the three dots, Hide note | `substack-axi feed hide <note>`, `substack-axi feed unhide <note>` | covered | fixtures: feed-hide, feed-unhide; test: "hide a note and take that back"; live: 2026-12-23 |
