# context: What Notion knows for a task

| ID | Feature | Where on the page | Command | Status | Evidence |
|---|---|---|---|---|---|
| context-task | Instructions, skills, memory and related pages for a task | MCP get-context | `notion-axi context "<intent>"` | covered | fixtures: mcp-context; test: "what Notion knows for a task, small: ids for addresses, texts cut"; live: 2026-12-24 |
| context-brief | Wait for the brief from the background | MCP get-async-task; REST GET /v1/async_tasks/{task_id} | `notion-axi context "<intent>" --wait`, `notion-axi context --task <id>` | built: no-live-instance | fixtures: mcp-task, mcp-context; test: "the brief from the background, waited for or asked for by its id" |
| context-self | Who this is and what the plan allows | MCP get-self, fetch (id self); REST GET /v1/users/me | `notion-axi context --self` | covered | fixtures: mcp-self, mcp-fetch-self; test: "nothing known, nothing said, and who this is"; live: 2026-12-24 |

This account gets no brief (`context_task` is absent), so `mcp-task.json` is made by hand from the output schema of the tool.
