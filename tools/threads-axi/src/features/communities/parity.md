# communities: Communities

| ID | Feature | Where on the page | Command | Status | Evidence |
|---|---|---|---|---|---|
| communities-lists | See your communities and find others | `/communities/`; `/search`, a community | `threads-axi communities mine`, `threads-axi communities explore`, `threads-axi communities find <words>` | covered | fixtures: communities-page, communities-find; test: "the own communities, the suggested ones, and those by words"; live: 2026-12-23 |
| communities-read | Read a community: what it is, its posts, its members | `/search?q=<name>&serp_type=tags` | `threads-axi communities view <community>`, `threads-axi communities read <community>`, `threads-axi communities members <community>` | covered | fixtures: communities-one, communities-posts, communities-members; test: "a community: what it is, its posts and its members"; live: 2026-12-23 |
| communities-join | Join and leave | a community, Join | `threads-axi communities join <community>`, `threads-axi communities leave <community>` | covered | fixtures: communities-join, communities-set; test: "join and leave keep the other communities"; live: 2026-12-23 |
