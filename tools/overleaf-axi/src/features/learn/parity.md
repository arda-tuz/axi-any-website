# learn: The help

| ID | Feature | Where on the page | Command | Status | Evidence |
|---|---|---|---|---|---|
| learn-search | Search the help | `/learn`, the search box; `/contact`, suggestions | `overleaf-axi learn search <words>` | covered | fixtures: search, page-templates; test: "the help is searched, and each hit names the page to read"; live: 2026-12-23 |
| learn-read | Read a page of the help | `/learn/latex/<page>`, `https://docs.overleaf.com/...` | `overleaf-axi learn read <page>` | covered | fixtures: learn-page, docs-page, docs-page-2, docs-page-3, docs-page-4, docs-page-5; test: "a page on LaTeX is read with its code, whole or one section"; live: 2026-12-23 |
