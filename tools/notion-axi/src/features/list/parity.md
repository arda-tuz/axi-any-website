# list: The lists of the sidebar

| ID | Feature | Where on the page | Command | Status | Evidence |
|---|---|---|---|---|---|
| list-recent | See the pages opened last | sidebar, Recents; MCP list-pages (recent) | `notion-axi list recent` | covered | fixtures: recent-visits; test: "the pages opened last, page by page"; live: 2026-12-24 |
| list-sidebar | See favorites, shared and private pages | sidebar; MCP list-pages (favorites, shared, private) | `notion-axi list favorites`, `notion-axi list shared`, `notion-axi list private` | covered | fixtures: mcp-list-pages; test: "favorites, private and shared pages, in the order of the sidebar"; live: 2026-12-24 |
| list-teamspaces | See the teamspaces and the pages of one | sidebar, Teamspaces; MCP get-teams | `notion-axi list teamspaces`, `notion-axi list teamspace <teamspace>` | covered | fixtures: teams; test: "teamspaces, and the pages of one by its name"; live: 2026-12-24 |
| list-library | See every page of the workspace | `/library` | `notion-axi list library` | covered | fixtures: list-find; test: "the library is every page, and meetings are the meeting notes"; live: 2026-12-24 |
| list-meetings | See the meeting notes | `/meeting-notes`; MCP query-meeting-notes | `notion-axi list meetings` | covered | fixtures: mcp-meetings; test: "the library is every page, and meetings are the meeting notes"; live: 2026-12-24 |
| list-tree | See what is below a page, several levels at once | sidebar, the arrow before a page | `notion-axi list tree <page>` | covered | fixtures: list-find; test: "the tree below a page: levels, order, rows only when asked for"; live: 2026-12-24 |
