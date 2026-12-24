# sidebar: Tabs, sections and shortcuts of the sidebar

| ID | Feature | Where on the page | Command | Status | Evidence |
|---|---|---|---|---|---|
| sidebar-read | See the tabs with their shortcuts and sections, and what can be added | sidebar; MCP get-sidebar-tabs | `notion-axi sidebar`, `notion-axi sidebar catalog` | covered | fixtures: mcp-sidebar; test: "the tabs with their shortcuts and sections, and what can be added"; live: 2026-12-24 |
| sidebar-tabs | Add, rename, change, move and remove tabs | sidebar, the menu of a tab; MCP update-sidebar-tabs | `notion-axi sidebar tab <action> <tab>` | built: account-change | fixtures: mcp-sidebar-set, mcp-sidebar; test: "a tab is made, renamed, moved, changed and removed" |
| sidebar-parts | Add, order, change and hide sections and shortcuts | sidebar, Customize; MCP update-sidebar-tabs | `notion-axi sidebar section <action> <section>`, `notion-axi sidebar shortcut <action> <shortcut>` | built: account-change | fixtures: mcp-sidebar-set, mcp-sidebar; test: "sections and shortcuts are added once, moved, changed and removed" |
| sidebar-set | Replace the whole sidebar | MCP update-sidebar-tabs | `notion-axi sidebar set --config <json>` | built: account-change | fixtures: mcp-sidebar-set, mcp-sidebar; test: "the whole sidebar as JSON, there and back, and what the site refuses" |

The changes were tried live as dry runs only: they replace the sidebar of the owner, which is no test content. `mcp-sidebar-set.json` is made by hand from the answer of `get-sidebar-tabs` and the output schema of the tool.
