# search: Search

| ID | Feature | Where on the page | Command | Status | Evidence |
|---|---|---|---|---|---|
| search-all | Search with every filter and order | `/results?search_query=`, Search filters | `youtube-axi search all <words>`, `youtube-axi search all <words> --type <kind>`, `youtube-axi search all <words> --when <span>`, `youtube-axi search all <words> --length <span>`, `youtube-axi search all <words> --features <list>`, `youtube-axi search all <words> --sort <order>` | covered | fixtures: search; test: "search prints every kind of result as the page has it, and goes on below"; live: 2026-12-24 |
| search-suggest | See what the search box offers | the search box, while typing | `youtube-axi search suggest <beginning>` | covered | fixtures: suggest; test: "suggest prints what the search box offers, without the account's cookies"; live: 2026-12-23 |
