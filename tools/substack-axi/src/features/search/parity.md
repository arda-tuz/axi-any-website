# search: Search

| ID | Feature | Where on the page | Command | Status | Evidence |
|---|---|---|---|---|---|
| search-top | The best hits of every kind | `/search/<words>`, Top | `substack-axi search top <words>` | covered | fixtures: search-top; test: "the best hits of every kind, each with the id its command takes, over two pages"; live: 2026-12-23 |
| search-tabs | The tabs Recent, People, Publications, Podcasts | `/search/<words>` | `substack-axi search recent <words>`, `substack-axi search people <words>`, `substack-axi search pubs <words>`, `substack-axi search podcasts <words>` | covered | fixtures: search-recent, search-people, search-pubs, search-podcasts; test: "each tab of the search page"; live: 2026-12-23 |
| search-posts | Posts by words, days, language, own publications | `/search/<words>`, Posts, the filters | `substack-axi search posts <words> --since <when> --language <language> --in <where>` | covered | fixtures: search-posts; test: "the filters of the post search reach the site"; live: 2026-12-23 |
| search-trending | What people look for now | the search box before typing | `substack-axi search trending` | covered | fixtures: search-trending; test: "each tab of the search page"; live: 2026-12-23 |
