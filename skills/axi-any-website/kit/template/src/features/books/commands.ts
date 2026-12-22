import { join, resolve } from "node:path";
import {
  count,
  defineWrite,
  dict,
  dicts,
  downloadAll,
  fail,
  flagBool,
  flagString,
  formatBytes,
  fullHint,
  head,
  listView,
  moves,
  num,
  paging,
  pagingFlags,
  place,
  safeFilename,
  str,
  truncate,
  usage,
  view,
  type Command,
  type Dict,
  type Group,
  type Output,
} from "axi-site-kit";
import { api } from "./api.ts";

/**
 * SCAFFOLD EXAMPLE commands (`example: true`): a list, a detail view, a write and a download
 * against the invented bookshop. They show the pattern each kind of command follows. Delete the
 * whole folder (`src/features/books/`) once the real site's first group exists;
 * `site-kit verify-parity --final` fails while one of these commands remains.
 *
 * A group's folder and its top-level command have the same name, and this module's default
 * export is that command: one command, or a group of subcommands.
 */
const BIN = "__BIN__";
const price = (cents: number): string => `${(cents / 100).toFixed(2)}`;

const row = (book: Dict): Output => ({
  id: str(book.id),
  title: str(book.title),
  author: str(book.author),
  year: num(book.year),
  price: price(num(book.price_cents)),
  stock: book.in_stock === true ? "in stock" : "sold out",
});

const list: Command = {
  spec: {
    path: "books list",
    summary: "List the catalogue in the site's own order, or search it",
    flags: [{ name: "q", type: "string", value: "<text>", desc: "Only books whose title or author contains this text" }, ...pagingFlags(30)],
    examples: [`${BIN} books`, `${BIN} books --q river`, `${BIN} books --limit 10 --offset 30`],
    // A flag people reach for that this command spells differently: the error names the right one.
    renamed: { "--search": "Use --q <text> to search the catalogue" },
    screen: "list",
    example: true,
  },
  run: async (parsed) => {
    const { limit, offset } = paging(parsed, 100);
    const q = flagString(parsed, "q");
    const answer = dict(await api.call("books-list", { query: { limit, offset, q } }));
    const base = `${BIN} books${q ? ` --q ${JSON.stringify(q)}` : ""}${limit === 30 ? "" : ` --limit ${limit}`}`;
    return listView({
      name: "books",
      noun: "book",
      view: view(q ? `catalogue search for '${q}'` : "catalogue", "in the order of the site"),
      // The address of the same page, for the user and for a browser that has to go on from here.
      page: `${api.site.origin}/books${q ? `?q=${encodeURIComponent(q)}` : ""}`,
      // What a click on a row does. A site whose page has tabs beside the list names them in `tabs`.
      open: `${BIN} books view <id>`,
      rows: dicts(answer.items).map(row),
      total: num(answer.total),
      offset,
      limit,
      emptyScope: q ? `match '${q}' in the catalogue` : "in the catalogue",
      moreCommand: base,
    });
  },
};

const DESCRIPTION_MAX = 240;

const show: Command = {
  spec: {
    path: "books view",
    summary: "Show one book: its details, description, newest reviews and what can be done with it",
    positionals: [{ name: "id", desc: "Book id as the list prints it", required: true }],
    flags: [{ name: "full", type: "boolean", desc: "Print the whole description instead of the first 240 characters" }],
    examples: [`${BIN} books view b-101`, `${BIN} books view b-101 --full`],
    screen: "item",
    example: true,
  },
  run: async (parsed) => {
    const id = parsed.positionals[0] as string;
    const [book, reviewData] = await Promise.all([api.call("book-get", { path: { id } }).then(dict), api.call("book-reviews", { body: { bookId: id, first: 3 } }).then(dict)]);
    const reviews = dict(dict(reviewData.book).reviews);
    const nodes = dicts(reviews.nodes);
    const description = flagBool(parsed, "full") ? { text: str(book.description), truncated: false, total: str(book.description).length } : truncate(str(book.description), DESCRIPTION_MAX);
    const help: string[] = [];
    if (description.truncated) help.push(fullHint(`${BIN} books view ${id} --full`, "description", description.total));
    const hasSample = typeof book.sample_url === "string";
    const out: Output = {
      ...head(view(`book ${id}`), { page: `${api.site.origin}/books/${encodeURIComponent(id)}` }),
      // Where this book stood in the list it was opened from, and what is above and below it.
      ...place(api.site, id),
      book: { ...row(book), shelf: str(book.shelf_id, "none") },
      description: description.text || "(none)",
      reviews: nodes.length ? count(nodes.length, num(reviews.total), "review") : "0 reviews for this book",
      ...(nodes.length ? { newest_reviews: nodes.map((r) => ({ stars: num(r.stars), by: str(r.by), text: truncate(str(r.text), 120).text })) } : {}),
      ...moves(
        [{ action: "rename", command: `${BIN} books rename ${id} --title "<new title>"` }, ...(hasSample ? [{ action: "download the sample", command: `${BIN} books sample ${id} --out <folder>` }] : [])],
        hasSample ? [] : ["download the sample: this book has none"],
      ),
    };
    if (help.length) out.help = help;
    return out;
  },
};

const rename = defineWrite(api, {
  spec: {
    path: "books rename",
    summary: "Change the title of a book",
    positionals: [{ name: "id", desc: "Book id as the list prints it", required: true }],
    flags: [{ name: "title", type: "string", value: "<text>", desc: "The new title", required: true }],
    examples: [`${BIN} books rename b-101 --title "The Glass Orchard" --dry-run`, `${BIN} books rename b-101 --title "The Glass Orchard"`],
    example: true,
  },
  plan: async (parsed) => {
    const id = parsed.positionals[0] as string;
    const title = (flagString(parsed, "title") ?? "").trim();
    if (!title) usage("--title cannot be empty", [`Run \`${BIN} books rename --help\``]);
    return {
      // Where the write goes, in words, from what the command already has. Every output of the command prints it.
      target: `book ${id} in the catalogue`,
      effect: `the title of book ${id} becomes '${title}'`,
      operation: "book-rename",
      input: { path: { id }, body: { title } },
      sets: { title },
      // The site answers the rename with the book, so the state after it costs no request.
      after: (answer) => ({ title: str(dict(answer).title) }),
      // One read of the same state: used before the write only with --diff. (A plan with `noop` reads
      // before every run and sends nothing when the wanted state is already there.)
      read: async () => ({ title: str(dict(await api.call("book-get", { path: { id } })).title) }),
      done: `renamed book ${id}`,
      check: `${BIN} books view ${id}`,
      help: [`Run \`${BIN} books view ${id}\` to see the book`],
    };
  },
});

const sample: Command = {
  spec: {
    path: "books sample",
    summary: "Download the free sample of one or more books into a folder",
    positionals: [{ name: "id", desc: "Book id as the list prints it; several ids download several samples", required: true, variadic: true }],
    flags: [{ name: "out", type: "string", value: "<folder>", desc: "Folder to save into (default: the current folder)" }],
    notes: [
      "A file that exists is kept. A download that was cut off continues where it stopped when the command runs again",
      "manifest.json in the folder records every file with its size and SHA-256",
    ],
    screen: { none: "it saves files into a folder" },
    examples: [`${BIN} books sample b-101 --out ./samples`, `${BIN} books sample b-101 b-102 b-103 --out ./samples`],
    example: true,
  },
  run: async (parsed) => {
    const out = resolve(flagString(parsed, "out") ?? ".");
    const wanted = await api.map([...new Set(parsed.positionals)], async (id) => ({ id, book: dict(await api.call("book-get", { path: { id } })) }));
    const without = wanted.filter(({ book }) => typeof book.sample_url !== "string").map(({ id }) => id);
    if (without.length === wanted.length) fail("NOT_FOUND", `no sample: ${without.join(", ")}`, [`Run \`${BIN} books view <id>\` to see what a book has`]);
    const items = wanted
      .filter(({ book }) => typeof book.sample_url === "string")
      .map(({ id, book }) => ({ id, source: book.sample_url as string, path: safeFilename(`${str(book.title, id)} (${id}).pdf`, `${id}.pdf`) }));
    const { rows, manifest } = await downloadAll(api.client(), items, out);
    const failed = rows.filter((r) => r.status === "failed");
    // Some files missing is a failure of the command, even though the others are saved.
    if (failed.length) process.exitCode = 1;
    const saved = rows.length - failed.length;
    return {
      result: failed.length ? `${saved} of ${rows.length} saved, ${failed.length} failed` : rows.every((r) => r.status === "exists") ? `all ${rows.length} already downloaded (no-op)` : `${saved} saved`,
      folder: out,
      files: rows.map((r) => ({ id: r.id, file: r.path, status: r.status, size: r.status === "failed" ? (r.detail ?? "") : formatBytes(r.bytes) })),
      manifest: join(out, "manifest.json") === manifest ? "manifest.json" : manifest,
      ...(without.length ? { unavailable: without.map((id) => `${id}: this book has no sample`) } : {}),
      ...(failed.length ? { help: ["Run the same command again: files that are complete are kept, a file that was cut off continues where it stopped"] } : {}),
    };
  },
};

const books: Group = {
  name: "books",
  summary: "Browse the catalogue, look at one book, rename it, download its sample",
  subcommands: { list, view: show, rename, sample },
  fallback: "list",
};

export default books;
