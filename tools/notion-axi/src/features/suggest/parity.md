# suggest: Suggested edits

| ID | Feature | Where on the page | Command | Status | Evidence |
|---|---|---|---|---|---|
| suggest-list | Read the suggested edits of a page | a page with suggestions, the cards beside the text; MCP get-suggested-edit | `notion-axi suggest <page>`, `notion-axi suggest show <suggestion>` | covered | fixtures: suggest-subtree, suggest-records; test: "the suggested edits of a page: the text before and after, who and why"; live: 2026-12-24 |
| suggest-add | Suggest other words, more words or fewer | Suggest edits, typing; MCP create-suggested-edit | `notion-axi suggest add <page>` | covered | fixtures: suggest-subtree, suggest-records, transact; test: "suggest other words, words beside them, and taking words out; reject leaves the text as it was"; live: 2026-12-24 |
| suggest-accept | Accept a suggestion | the tick on the card; MCP resolve-suggested-edit | `notion-axi suggest accept <suggestion>` | covered | fixtures: suggest-records, transact; test: "accept one: the new words stand there, the old ones are gone, and it leaves the page"; live: 2026-12-24 |
| suggest-reject | Reject a suggestion | the cross on the card; MCP resolve-suggested-edit | `notion-axi suggest reject <suggestion>` | covered | fixtures: suggest-records, transact; test: "suggest other words, words beside them, and taking words out; reject leaves the text as it was"; live: 2026-12-24 |
