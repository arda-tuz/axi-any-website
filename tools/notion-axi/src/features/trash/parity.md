# trash: What was deleted

| ID | Feature | Where on the page | Command | Status | Evidence |
|---|---|---|---|---|---|
| trash-list | See what was deleted, by words, person, page, teamspace | sidebar, Trash, its search field and filters | `notion-axi trash`, `notion-axi trash <words> --by <person> --in <page> --teamspace <id>` | covered | fixtures: find; test: "the filters of the trash window"; live: 2026-12-24 |
| trash-restore | Take back several at once, databases too | sidebar, Trash, Restore; MCP restore-pages | `notion-axi trash restore <page>` | covered | fixtures: restore-record, mcp-restore-pages; test: "restore one and several, a database too"; live: 2026-12-24 |
| trash-purge | Delete several for good | sidebar, Trash, Delete from Trash | `notion-axi trash purge <page>` | covered | fixtures: delete-records; test: "delete for good, then empty the trash: what may not be deleted stays and is named"; live: 2026-12-24 |
| trash-empty | Delete everything for good, or all that the filters match | sidebar, Trash, one by one there | `notion-axi trash empty`, `notion-axi trash empty --in <page>` | covered | fixtures: delete-records, find; test: "delete for good, then empty the trash: what may not be deleted stays and is named"; live: 2026-12-24 |
