# raw: The interfaces themselves

| ID | Feature | Where on the page | Command | Status | Evidence |
|---|---|---|---|---|---|
| raw-rest | Send any request of the official API | no page of its own; `ntn api` | `notion-axi raw rest <method> <path>` | covered | fixtures: rest-raw-get, rest-raw-post, rest-raw-patch, rest-raw-delete; test: "the official API: any method and path, a body from members, from JSON and from stdin"; live: 2026-12-24 |
| raw-mcp | Call any tool of the MCP server, list the tools, read one schema | no page of its own; MCP tools/list, tools/call | `notion-axi raw mcp <tool>`, `notion-axi raw tools [<tool>]` | covered | fixtures: mcp-raw, mcp-tools; test: "the MCP server: its tools, one schema, a call, a refusal, its guides"; live: 2026-12-24 |
| raw-guide | Read the guides of the MCP server | no page of its own; MCP resources | `notion-axi raw guide [<name>]` | covered | fixtures: mcp-resources, mcp-resource; test: "the MCP server: its tools, one schema, a call, a refusal, its guides"; live: 2026-12-24 |
| raw-page | Call any endpoint of the page | no page of its own | `notion-axi raw page <endpoint>` | covered | fixtures: page-raw; test: "the page's own API and Notion's own tool"; live: 2026-12-24 |
| raw-ntn | Run Notion's own tool: workers, Notion as code, connection tokens | no page of its own; `ntn` | `notion-axi raw ntn -- <arguments>` | covered | fixtures: none; test: "the page's own API and Notion's own tool"; live: 2026-12-24 |
