import { decodeEntities, htmlText as kitText, markdownPieces, markdownText } from "axi-site-kit";
import { site } from "./site.ts";

/**
 * The one renderer of the site's stored text: what every command prints of a post, an answer, a
 * description or a message, on reading it and on reading it back after a write.
 *
 * The HTML, its tables, lists, code and entities are the kit's `htmlText`. Here is what only Piazza
 * has: a stored text may hold Markdown blocks (`<md>source</md>`), which the page renders on their own
 * wherever they stand (the qa bundle's tokenizer: `<pre>...</pre>` and `<md>...</md>`, the first that
 * comes, the rest HTML), formulas (`$$...$$`), and links to its file store (`/redirect/s3?...`). So the
 * text is split the same way: a Markdown block prints as its source, everything around it as text with
 * the structure the page shows. Nothing the page shows as text is left out; a file, an image or a frame
 * prints as its address in brackets.
 */

/** Whether the text holds something an HTML reader takes for an entity. */
export const hasEntity = (text: string): boolean => decodeEntities(text) !== text;

const words = (text: string): Set<string> => new Set(text.split(" "));
/** Elements without content and end tag. */
export const VOID = words("area base br col embed hr img input link meta param source track wbr");
/** The elements the page draws; the name of any other tag in a Markdown block shows as it was typed (seen live: `<script>`). */
export const PAGE_TAGS = words(
  "a abbr b big blockquote br caption center cite code col colgroup dd del details dfn dir div dl dt em figcaption figure font h1 h2 h3 h4 h5 h6 hr i img ins kbd li mark menu ol p pre q s samp small span strike strong sub summary sup table tbody td tfoot th thead tr tt u ul var wbr",
);
/** Markdown text with the `<` of such a tag written as `mark`; links in brackets (`<https://...>`) stay. */
export const typedTags = (text: string, mark: string): string =>
  text.replace(/<(?=\/?([a-zA-Z][\w-]*))/g, (sign, tag: string) => (PAGE_TAGS.has(tag.toLowerCase()) || /^(?:https?|mailto|iframe|embed|video|audio|input)$/i.test(tag) ? sign : mark));

// ---------------------------------------------------------------------------------------------
// Links

export interface RenderOptions {
  /** Prints a link to a file of the site by its name (`[file: name]`), where a list of the files follows; else as its address. */
  fileName?: (address: string, label: string) => string;
  /** Prints a link to a file of the site, or a picture, in full (a mirror links the copy on disk). */
  file?: (address: string, label: string, image: boolean) => string;
  /** For a document another program draws as Markdown: a table without a heading row gets its line under the first one, since Markdown knows no table without it. */
  markdown?: boolean;
}

/** A link of the page as an absolute address (`/redirect/s3?...` becomes `https://piazza.com/redirect/s3?...`). */
export const absolute = (href: string): string => (href.startsWith("/") && !href.startsWith("//") ? `${site.origin}${href}` : href.startsWith("//") ? `https:${href}` : href);

const FILE = /^https:\/\/piazza\.com\/redirect\/s3\?/;

/** A file of the site as the command wants it. The text of any other picture is a leftover of the editor ("image.pngNaN"): its address alone. */
const linkAs = ({ fileName, file }: RenderOptions) => ({ address, label, image }: { address: string; label: string; image: boolean }): string | undefined => {
  if (FILE.test(address) && file) return file(address, label, image);
  if (FILE.test(address) && fileName) return image ? ` [image: ${fileName(address, label)}] ` : `[file: ${fileName(address, label)}]`;
  if (!image) return undefined;
  const inside = /^data:([^;,]*)/i.exec(address);
  return ` [image: ${inside ? `${inside[1] || "data"} inside the text, ${address.length} characters` : address}] `;
};

// ---------------------------------------------------------------------------------------------
// A stored text

export interface Part {
  kind: "html" | "md";
  /** The part as it is stored; for `md` what stands between the tags. */
  text: string;
  /** Where it starts and ends in the stored text, its tags included. */
  start: number;
  end: number;
}

/** The parts the page draws one by one: Markdown blocks, and the HTML around them (a `<md>` inside `<pre>` is text of it). */
export function partsOf(stored: string): Part[] {
  const out: Part[] = [];
  let last = 0;
  for (const m of stored.matchAll(/<pre\b[^>]*>[\s\S]*?<\/pre\s*>|<md\b[^>]*>\n?([\s\S]*?)<\/md\s*>/gi)) {
    if (m[1] === undefined) continue;
    if (m.index > last) out.push({ kind: "html", text: stored.slice(last, m.index), start: last, end: m.index });
    last = m.index + m[0].length;
    out.push({ kind: "md", text: m[1], start: m.index, end: last });
  }
  if (last < stored.length) out.push({ kind: "html", text: stored.slice(last), start: last, end: stored.length });
  return out;
}

/** `$$formula$$` on one line: the page takes these out before it reads the Markdown and puts them back as they are. */
const MATH = /\$\$.*?\$\$/g;
export interface Piece {
  kind: "text" | "code" | "math";
  text: string;
}

function mathPieces(kind: "text" | "code", text: string): Piece[] {
  const out: Piece[] = [];
  let last = 0;
  for (const m of text.matchAll(MATH)) {
    if (m.index > last) out.push({ kind, text: text.slice(last, m.index) });
    out.push({ kind: "math", text: m[0] });
    last = m.index + m[0].length;
  }
  if (last < text.length) out.push({ kind, text: text.slice(last) });
  return out;
}

/** The pieces of a Markdown source: its formulas, its code (fences, indented blocks, spans) and the text between. */
export const mdPieces = (source: string): Piece[] => markdownPieces(source).flatMap(({ kind, text }) => mathPieces(kind, text));

/**
 * The source of a Markdown block as its author typed it. A block is stored as typed, or (some old
 * posts) HTML-escaped with `<br>` for its line ends; in the second form its code is escaped as well.
 */
function markdown(text: string): string {
  // Escaped once as a whole, so decoding it once gives the source; as typed, only its text holds entities.
  if (/<br\s*\/?>/i.test(text) && !text.includes("\n")) return decodeEntities(text.replace(/<br\s*\/?>/gi, "\n")).replace(/\u00a0/g, " ").trim();
  return markdownText(text);
}

/** A stored text for output: its HTML as text, its Markdown blocks as their source, in the order of the page. */
export function htmlText(value: unknown, options: RenderOptions = {}): string {
  const kit = { origin: site.origin, link: linkAs(options), markdown: options.markdown ?? false };
  return partsOf(String(value ?? ""))
    .map((part) => (part.kind === "md" ? markdown(part.text) : kitText(part.text, kit)))
    .filter(Boolean)
    .join("\n\n");
}
