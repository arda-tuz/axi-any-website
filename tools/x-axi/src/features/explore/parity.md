# explore: Explore

| ID | Feature | Where on the page | Command | Status | Evidence |
|---|---|---|---|---|---|
| explore-trends | See the trends, per tab of Explore | `/explore` | `x-axi explore`, `x-axi explore posts` | covered | fixtures: explore-page, explore-tab; test: "explore prints the trends of the first tab with the words X searches for, advertising left out, and the stories of another tab"; live: 2026-12-22 |
| explore-news | See the news stories and one story with its text and posts | `/explore`, tab News; `/i/trending/<id>` | `x-axi explore news`, `x-axi explore story <id>` | covered | fixtures: explore-news, explore-story, explore-article; test: "explore news lists the stories, explore story prints one with its text, the posts inside it and those about it"; live: 2026-12-22 |
