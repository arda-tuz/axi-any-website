# search: Find pages and people

| ID | Feature | Where on the page | Command | Status | Evidence |
|---|---|---|---|---|---|
| search-words | Find pages and databases by their words, with path and the piece of the text | Search (Ctrl+K); MCP search; REST POST /v1/search | `notion-axi search "<words>"` | covered | fixtures: search-find; test: "a search shows title, path, the piece of the text with the hit, the time and the id"; live: 2026-12-24 |
| search-filters | Every filter and order of the search | Search, the filters: title only, created by, teamspace, in page, date, sort | `notion-axi search --in <page>`, `notion-axi search --since <day>`, `notion-axi search --databases` | covered | fixtures: search-find; test: "every filter goes to the site, by names a person knows"; live: 2026-12-24 |
| search-all | Go on below the first results | Search, scrolling down | `notion-axi search "<words>" --all` | covered | fixtures: search-find; test: "a long list: the site counts to 100, and the rows below come without a double"; live: 2026-12-24 |
| search-people | Find people of the workspace | MCP search with query_type user; page: @ menu | `notion-axi search <name> --people` | covered | fixtures: mcp-search-people; test: "people by name, and the search of the MCP server with what it refuses"; live: 2026-12-24 |
| search-semantic | The search of the MCP server with its own ranking | MCP search | `notion-axi search "<words>" --semantic` | covered | fixtures: mcp-search; test: "people by name, and the search of the MCP server with what it refuses"; live: 2026-12-24 |

REST `POST /v1/search` knows titles only and answers 28000 characters for 10 hits: everything it finds, `search --titles` finds. It stays reachable through `raw rest`.
