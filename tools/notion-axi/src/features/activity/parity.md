# activity: What changed

| ID | Feature | Where on the page | Command | Status | Evidence |
|---|---|---|---|---|---|
| activity-workspace | See what changed in the workspace, by whom and since when | Updates, All | `notion-axi activity`, `notion-axi activity --by <person> --since <when>` | covered | fixtures: activity-log; test: "what changed: when, who, what, where, with the text that is there now; neighbours are one row"; live: 2026-12-24 |
| activity-page | See what changed on a page | a page, Updates | `notion-axi activity <page>` | covered | fixtures: activity-log; test: "on one page, by one person, of one kind, in a time"; live: 2026-12-24 |
| activity-following | See what changed on followed pages | Updates, Following | `notion-axi activity --following` | covered | fixtures: followed-ids; test: "the changes of followed pages, which stay unread"; live: 2026-12-24 |
