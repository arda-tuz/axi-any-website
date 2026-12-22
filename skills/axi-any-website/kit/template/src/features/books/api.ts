import { defineApi, form, graphql, multipart, rest, rpc } from "axi-site-kit";
import { site } from "../../site.ts";

/**
 * The requests of this feature group, declared once. A command never builds a URL or a body
 * itself: it names an operation and gives the values. Each operation is backed by a recon
 * fixture in this group's `fixtures/` (what the page was seen sending); the group's check fails
 * for one that is not. Operation ids are unique across the whole project.
 *
 * `requires` lists what the commands read from the answer. It is the only drift alarm an ordinary
 * command has: when a listed member is missing or changed kind, the command stops with the
 * site's CHANGED code instead of printing something wrong.
 *
 * `surfaceKey` is the name under which the site's own client code mentions the endpoint; `discover`
 * and `doctor` use it to say which operations a change of the client code breaks. `probe` makes
 * `doctor` repeat a read against the live site and compare the answer with its stored contract.
 *
 * SCAFFOLD EXAMPLE: one operation per request style, against the invented bookshop.
 */
const REVIEWS = `query BookReviews($bookId: ID!, $first: Int!) { book(id: $bookId) { reviews(first: $first) { total nodes { id stars text by } } } }`;

export const operations = {
  // REST, path template with a {name} segment.
  "books-list": rest("GET", "/api/books", { surfaceKey: "/api/books", requires: ["total:number", "items[].id:string", "items[].title:string"], summary: "the catalogue, paged and searchable", probe: { query: { limit: 1, offset: 0 } } }),
  "book-get": rest("GET", "/api/books/{id}", { surfaceKey: "/api/books/", requires: ["id:string", "title:string"], summary: "one book" }),
  "book-rename": rest("PATCH", "/api/books/{id}", { surfaceKey: "/api/books/", summary: "change a book's title" }),
  // RPC: one URL, the method name in the body. Nothing in such a request says whether it changes something, so `write` is stated
  // (a read is retried after a network failure, a write is sent once).
  "shelf-list": rpc("/api/rpc", "shelf.list", { write: false, unwrap: "result", requires: ["shelves[].name:string"], summary: "the shelves and how many books each holds", probe: true }),
  // GraphQL: one URL, the operation name in the body; the answer is unwrapped from `data`. A `mutation` document is a write; a `query` document is a read.
  "book-reviews": graphql("/graphql", "BookReviews", REVIEWS, { requires: ["book.reviews.total:number", "book.reviews.nodes[].text:string"], summary: "reviews of one book" }),
  // A URL-encoded form post.
  "newsletter-set": form("POST", "/account/newsletter", { surfaceKey: "/account/newsletter", summary: "subscribe to or leave the newsletter" }),
  // A multipart upload: files in `input.files`, other fields in `input.body`.
  "cover-upload": multipart("/api/books/{id}/cover", { summary: "upload a cover image" }),
  // A download from another origin of the site. Commands fetch it with `download()`; declared so that the fixture is backed.
  "sample-file": rest("GET", "/samples/{file}", { host: "files", response: "text", summary: "the free sample of a book" }),
};

export const api = defineApi(site, operations);
