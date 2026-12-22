# books: what the page offers and which command covers it

The feature rows of this group. How a row is filled, the five statuses and the evidence each one
needs: `docs/web-parity.md`. SCAFFOLD EXAMPLE: the bookshop is invented, so it has no live site
to compare with, and every built row says so.

| ID | Feature | Where on the page | Command | Status | Evidence |
|---|---|---|---|---|---|
| books-browse | Browse the catalogue | Catalogue page, the list | `__BIN__ books` | built: no-live-instance: the scaffold's bookshop is invented | fixtures: books-list; test: "books lists the catalogue with totals and position" |
| books-search | Search the catalogue | Catalogue page, the search box | `__BIN__ books list --q <text>` | built: no-live-instance: the scaffold's bookshop is invented | fixtures: books-search; test: "books --q searches and says so when nothing matches" |
| book-view | Look at one book | Book page | `__BIN__ books view <id>` | built: no-live-instance: the scaffold's bookshop is invented | fixtures: book-get, book-reviews; test: "books view shows one book, its reviews and the next moves", "a book opened from a list says where it stood and what is above and below" |
| book-rename | Rename a book | Book page, the pencil next to the title | `__BIN__ books rename <id> --title <text>` | built: no-live-instance: the scaffold's bookshop is invented | fixtures: book-rename; test: "books rename previews, applies with one request, and shows before and after with --diff" |
| book-sample | Download a sample | Book page, the "Free sample" button | `__BIN__ books sample <id>` | built: no-live-instance: the scaffold's bookshop is invented | fixtures: sample-file; test: "books sample downloads the file and keeps one that exists" |
| book-stock | Change how many copies are in stock | Book page, the "Stock" form | | needs-role: only shop staff get the "Stock" form; this account's book page does not show it | |
| book-read-online | Read the first chapter in the page's reader | Book page, the "Read online" button | | needs-browser | |
| book-wishlist | Put a book on the wish list | Book page, the heart next to the title | | open | |
