# books: what needs a browser

One section per row of `parity.md` with the status `needs-browser`. The format is fixed and
checked: `docs/needs-browser.md`. SCAFFOLD EXAMPLE.

## book-read-online: Read the first chapter in the page's reader

where: Book page, the "Read online" button under the cover
why: The reader draws the pages on a canvas from an encrypted stream that the page's own script decodes; no request returns the text.
steps:
1. Open `__ORIGIN__/books/<id>` (the id is the one `__BIN__ books` prints).
2. Click "Read online" under the cover and wait for the first page to be drawn.
3. Use the arrow at the right edge to turn the page; the chapter ends with a "Buy to continue" card.
inputs: The book id.
verify: The reader's header shows the book's title, and the page counter starts at "1".
axi_help: `__BIN__ books --q <text>` finds the id; `__BIN__ books view <id>` shows whether the book has a sample to download instead.
