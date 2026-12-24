# connect: The connections of this tool

| ID | Feature | Where on the page | Command | Status | Evidence |
|---|---|---|---|---|---|
| connect-show | See the three connections, whose they are, and how long they last | Settings, Connections lists them; MCP notion-get-self; REST GET /v1/users/me | `notion-axi connect show` | covered | fixtures: connect-page, rest-connect, mcp-connect, connect-tokens; test: "the three connections, with workspace and end"; live: 2026-12-24 |
| connect-rest | Connect the official API, through `ntn` or with a token | the page `ntn login` opens; Settings, Connections, Personal access tokens | `notion-axi connect rest` | built: account-change: a person allows it | fixtures: rest-connect; test: "the official API is connected through ntn" |
| connect-mcp | Connect the MCP server | the page of mcp.notion.com that asks for access | `notion-axi connect mcp` | built: account-change: a person allows it | fixtures: connect-register, connect-trade, mcp-connect; test: "the MCP server is connected through the browser" |
| connect-off | Forget a connection | no place on the page; `ntn logout` | `notion-axi connect off <way>` | built: account-change | fixtures: mcp-connect; test: "a connection that is missing or refused is told apart"; never live: the connections are in use |
