import { count, dict, dicts, num, str, type Output } from "axi-site-kit";
import { api } from "./api.ts";

/** This group's part of the home view: what is there right now, and the next commands worth running. SCAFFOLD EXAMPLE. */
export default async function home(): Promise<Output> {
  const [shelves, newest] = await Promise.all([api.call("shelf-list"), api.call("books-list", { query: { limit: 3, offset: 0 } })]);
  const books = dicts(dict(newest).items);
  return {
    shelves: dicts(dict(shelves).shelves).map((shelf) => ({ id: str(shelf.id), name: str(shelf.name), books: num(shelf.count) })),
    count: count(books.length, num(dict(newest).total), "book"),
    books: books.map((book) => ({ id: str(book.id), title: str(book.title), author: str(book.author) })),
    help: ["Run `__BIN__ books` for the whole catalogue", "Run `__BIN__ books view <id>` for one book"],
  };
}
