# search: Search

| ID | Feature | Where on the page | Command | Status | Evidence |
|---|---|---|---|---|---|
| search-posts | Find posts by words, by both tabs | `/search?q=<words>`, tabs Top and Recent | `threads-axi search posts <words>` | covered | fixtures: search-posts; test: "posts by words, by both tabs, with the community of that name"; live: 2026-12-23 |
| search-people | Find people by name | `/search?q=<words>`, tab Profiles | `threads-axi search people <words>` | covered | fixtures: search-people; test: "people by name; the words the box suggests"; live: 2026-12-23 |
| search-suggest | See what the search box suggests | `/search`, the box while typing | `threads-axi search suggest <words>` | covered | fixtures: search-words, search-people; test: "people by name; the words the box suggests"; live: 2026-12-23 |
