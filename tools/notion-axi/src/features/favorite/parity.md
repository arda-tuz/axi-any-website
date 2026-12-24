# favorite: Favorites

| ID | Feature | Where on the page | Command | Status | Evidence |
|---|---|---|---|---|---|
| favorite-change | Put pages among the favorites and take them out | star on top of a page; MCP update-page-favorites | `notion-axi favorite add <page>`, `notion-axi favorite remove <page>`, `notion-axi favorite list` | covered | fixtures: mcp-favorites; test: "pages become favorites, change places and leave again"; live: 2026-12-24 |
| favorite-order | Order the favorites | sidebar, dragging; MCP update-page-favorites (position) | `notion-axi favorite move <page>` | covered | fixtures: mcp-favorites; test: "pages become favorites, change places and leave again"; live: 2026-12-24 |
