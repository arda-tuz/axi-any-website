# memory: What Notion remembers about the user

| ID | Feature | Where on the page | Command | Status | Evidence |
|---|---|---|---|---|---|
| memory-list | Read the memories | the Memories database; MCP fetch (memory) | `notion-axi memory` | covered | fixtures: memory-fetch, rest-memories, memory-records; test: "the memories with their type and text, of one type, page by page"; live: 2026-12-24 |
| memory-search | Find memories by words | MCP memory-search | `notion-axi memory search <words>` | covered | fixtures: mcp-memory-search; test: "save a memory, find it, change it and forget it"; live: 2026-12-24 |
| memory-show | Read one memory whole | the page of a memory; MCP fetch | `notion-axi memory show <memory>` | covered | fixtures: memory-subtree; test: "save a memory, find it, change it and forget it"; live: 2026-12-24 |
| memory-change | Save, change and forget memories | the Memories database; MCP create-pages (parent memory), update-page, delete-pages | `notion-axi memory add <memory>`, `notion-axi memory set <memory>`, `notion-axi memory forget <memory>` | covered | fixtures: mcp-memory-add, mcp-memory-change, memory-records, rest-page-update; test: "save a memory, find it, change it and forget it"; live: 2026-12-24 |
| memory-about | Read and write the About page | the About page; MCP fetch (memory), update-page | `notion-axi memory about`, `notion-axi memory about-set` | covered | fixtures: memory-fetch, mcp-memory-change; test: "the About page, read and written"; live: 2026-12-24 |
