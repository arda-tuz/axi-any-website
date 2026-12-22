# article: Articles

| ID | Feature | Where on the page | Command | Status | Evidence |
|---|---|---|---|---|---|
| article-read | Read an article in full | an article's page | `x-axi article <post>` | covered | fixtures: article-body, article-post; test: "article prints the whole text as Markdown: headings, lists, links, tables, code, pictures, embedded posts, and parts it does not know"; live: 2026-12-22; left out on purpose: bio and place of the author (`people <person>` has them), the short codes of links |
| article-media | List and download its pictures | an article's page | `x-axi article download <post> --out <folder>` | covered | fixtures: article-body, article-picture, article-video; test: "article download saves the text with its cover, pictures and videos beside it, once, and goes on after a failure"; live: 2026-12-22 |
