import type { Fake } from "axi-site-kit/testing";
import { FILES, SESSION } from "../../../test/e2e/harness.ts";

/**
 * This group's part of the fake site. The answers come from the recon fixtures in `fixtures/`;
 * this file adds only what a fixture cannot hold: state that changes (a renamed book is renamed
 * in the next read), paging and search over more rows than one capture has. An answer built here
 * is checked against the fixture's contract shape by the fake itself, so it cannot drift away
 * from what the real site was seen sending.
 *
 * The default export installs the handlers and returns the state; a test reads it with
 * `world.stateOf<BooksState>("books")`.
 *
 * SCAFFOLD EXAMPLE: an invented bookshop.
 */
export interface Book {
  id: string;
  title: string;
  author: string;
  year: number;
  price_cents: number;
  in_stock: boolean;
  description: string;
  shelf_id: string;
  sample_url: string;
}

export interface BooksState {
  books: Book[];
  newsletter: boolean;
  covers: Array<{ book: string; caption: string; bytes: number }>;
}

const FIRST = ["Glass", "Quiet", "Lantern", "Salt", "Paper", "Winter", "Copper", "Hollow", "Amber"];
const SECOND = ["Orchard", "Rivers", "Nights", "Harbour", "Gardens", "Letters", "Maps", "Bridges", "Clocks"];
const AUTHORS = ["Mara Lindqvist", "Tomas Arell", "Ines Corvo", "Per Halden", "Sofia Brandt"];

export function freshState(): BooksState {
  const books: Book[] = [];
  for (let i = 0; i < 45; i++) {
    const id = `b-${101 + i}`;
    books.push({
      id,
      title: i === 0 ? "The Glass Orchard" : `${FIRST[i % FIRST.length]} ${SECOND[(i * 2 + Math.floor(i / FIRST.length)) % SECOND.length]}`,
      author: AUTHORS[i % AUTHORS.length] as string,
      year: 1990 + ((i * 7) % 35),
      price_cents: 900 + ((i * 137) % 2000),
      in_stock: i % 4 !== 2,
      description: i === 0 ? "A family of glassblowers keeps an orchard that only fruits in winter. ".repeat(8).trim() : "A short description.",
      shelf_id: i % 2 === 0 ? "s-1" : "s-2",
      sample_url: `${FILES}/samples/${id}.pdf`,
    });
  }
  return { books, newsletter: false, covers: [] };
}

const summary = ({ id, title, author, year, price_cents, in_stock }: Book): Record<string, unknown> => ({ id, title, author, year, price_cents, in_stock });
const missing = { status: 404, body: { error: { code: "no_such_book", message: "there is no book with this id" } } };

export default function install(fake: Fake): BooksState {
  const state = freshState();
  // The sample files are public: the file host gets no session cookie.
  fake.allowAnonymous(["sample-file"]);

  fake.handle(["books-list", "books-search"], (request) => {
    const q = typeof request.query.q === "string" ? request.query.q.toLowerCase() : "";
    const offset = Number(request.query.offset ?? 0);
    const limit = Number(request.query.limit ?? 30);
    const found = state.books.filter((book) => !q || book.title.toLowerCase().includes(q) || book.author.toLowerCase().includes(q));
    return { body: { total: found.length, items: found.slice(offset, offset + limit).map(summary) } };
  });

  const bookOf = (path: string): Book | undefined => state.books.find((book) => book.id === path.split("/")[3]);

  fake.handle("book-get", (request) => {
    const book = bookOf(request.path);
    return book ? { body: { ...book } } : missing;
  });

  fake.handle("book-rename", (request) => {
    if (request.headers["x-csrf-token"] !== SESSION.csrf) return { status: 403, body: { error: { code: "not_allowed", message: "the request carries no valid token (scaffold example: this fake wants the csrf token that session.tokens in src/site.ts declares; edit this handler in src/features/books/fake.ts together with it)" } } };
    const book = bookOf(request.path);
    if (!book) return missing;
    const title = (request.body as { title?: unknown }).title;
    if (typeof title !== "string" || !title.trim()) return { status: 422, body: { error: { code: "invalid_title", message: "a title cannot be empty" } } };
    book.title = title;
    return { body: { id: book.id, title: book.title, updated_at: "2026-01-05T10:00:00Z" } };
  });

  fake.handle("newsletter-set", (request) => {
    state.newsletter = (request.body as { subscribed?: string }).subscribed === "true";
    return { body: { subscribed: state.newsletter } };
  });

  fake.handle("cover-upload", (request) => {
    const fields = request.body as { caption?: string; cover?: { bytes: number } };
    const book = bookOf(request.path);
    if (!book || !fields.cover) return missing;
    state.covers.push({ book: book.id, caption: fields.caption ?? "", bytes: fields.cover.bytes });
    return { body: { id: book.id, cover_url: `${FILES}/covers/${book.id}.png`, bytes: fields.cover.bytes } };
  });

  return state;
}
