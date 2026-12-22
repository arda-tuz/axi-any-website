# search: Search

| ID | Feature | Where on the page | Command | Status | Evidence |
|---|---|---|---|---|---|
| search-posts | Search posts: top, latest, media; with the site's operators | Search, tabs Top, Latest, Media; the form Advanced search | `x-axi search posts <words>` | covered | fixtures: search-results; test: "search posts turns every flag into X's own search words and prints the text it sent"; live: 2026-12-22; left out on purpose: display names, bio and place of the authors (`by` has the handle), the short codes of links |
| search-people | Search people | Search, tab People | `x-axi search people <words>` | covered | fixtures: search-results; test: "search people lists people with what X says about them, and says when there is nobody"; live: 2026-12-22 |
| search-suggest | Suggestions while typing: people and searches | the search box | `x-axi search suggest <beginning>` | covered | fixtures: search-suggestions; test: "search suggest prints searches, people, events, and stocks for a cashtag"; live: 2026-12-22 |
