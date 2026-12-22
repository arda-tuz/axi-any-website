import { usage } from "axi-site-kit";
import { hasEntity, mdPieces, partsOf, type Piece } from "./render.ts";

/**
 * Text on its way to the site, so that readers see all of it.
 *
 * The site takes `<` before a letter for the start of a tag, wherever it stands: `if a<b and c>d`
 * reaches the readers as `if ad`, `List<String>` as `List` (seen live, 2026-12-22, in every editor).
 * An `&lt;` arrives whole. So a `<` that starts no real tag is sent as `&lt;`; code in Markdown is left
 * alone, there the page escapes by itself.
 */

// ---------------------------------------------------------------------------------------------
// Tags that are meant

const words = (text: string): Set<string> => new Set(text.split(" "));
/** Elements an author may use in Markdown or HTML; any other word in `<...>` is text. */
const KNOWN = words(
  "a abbr address article aside audio b bdi bdo big blockquote br caption center cite code col colgroup dd del details dfn div dl dt em embed figcaption figure font footer " +
    "h1 h2 h3 h4 h5 h6 header hr i iframe img ins kbd li main mark nav ol p pre q rp rt ruby s samp section small source span strike strong sub summary sup table tbody td tfoot th thead tr tt u ul var video wbr",
);
const VOID = words("br col embed hr img source wbr");
/** Elements whose end tag may be left out, with the one they stand in (`p` stands anywhere). */
const LOOSE_END: Record<string, Set<string>> = {
  li: words("ul ol"), dt: words("dl"), dd: words("dl"),
  td: words("table"), th: words("table"), tr: words("table"), thead: words("table"), tbody: words("table"), tfoot: words("table"), colgroup: words("table"), caption: words("table"),
};
/** Elements that are nothing without an attribute: `<a>` or `<img>` alone is somebody writing about the tag. */
const NEEDS = words("a embed font iframe img source");
const TAG = /^<(\/?)([a-zA-Z][a-zA-Z0-9]*)((?:\s+[a-zA-Z_:@][\w:.@-]*\s*=\s*(?:"[^"]*"|'[^']*'|[^\s"'=<>`]+)|\s+(?:allowfullscreen|autoplay|checked|controls|loop|muted|nowrap|open|reversed))*)\s*\/?>/;
const AUTOLINK = /^<(?:(?:https?|ftp|mailto|tel):[^\s<>]*|[\w.+-]+@[\w-]+(?:\.[\w-]+)+)>/i;

interface Spot {
  piece: number;
  at: number;
}

/** Every `<` of these pieces that a reader would take for a tag although it is none. */
function strays(pieces: readonly Piece[], markdown: boolean): Spot[] {
  const stray: Spot[] = [];
  const open: Array<{ tag: string; spot: Spot; placed: boolean }> = [];
  pieces.forEach(({ kind, text }, piece) => {
    if (kind === "code") return;
    for (const m of text.matchAll(/<(?=[a-zA-Z/!?])/g)) {
      const at = m.index;
      const spot = { piece, at };
      const rest = text.slice(at);
      if (kind === "math") {
        stray.push(spot);
        continue;
      }
      if (markdown) {
        if ((/\\*$/.exec(text.slice(0, at))?.[0].length ?? 0) % 2) continue;
        if (AUTOLINK.test(rest) || /(?:\]\(|^ {0,3}\[[^\]\n]+\]:\s*)$/m.test(text.slice(0, at))) continue;
      }
      if (/^<!--[\s\S]*?-->/.test(rest)) continue;
      const tag = TAG.exec(rest);
      const name = tag?.[2]?.toLowerCase() ?? "";
      if (!tag || !KNOWN.has(name) || (!tag[1] && NEEDS.has(name) && !tag[3]?.trim())) {
        stray.push(spot);
      } else if (tag[1]) {
        const index = open.findLastIndex((one) => one.tag === name);
        if (index < 0) stray.push(spot);
        else open.splice(index, 1);
      } else if (!VOID.has(name)) {
        const inside = LOOSE_END[name];
        open.push({ tag: name, spot, placed: inside ? open.some((one) => inside.has(one.tag)) : name === "p" && !/[\p{L}\p{N}_)\]]$/u.test(text.slice(0, at)) });
      }
    }
  });
  for (const one of open) if (!one.placed) stray.push(one.spot);
  return stray;
}

function escapeAt(pieces: readonly Piece[], stray: readonly Spot[]): string {
  return pieces
    .map(({ text }, piece) => {
      const here = new Set(stray.filter((one) => one.piece === piece).map((one) => one.at));
      return here.size ? [...text.matchAll(/<|[^<]+/g)].map((m) => (here.has(m.index) ? "&lt;" : m[0])).join("") : text;
    })
    .join("");
}

// ---------------------------------------------------------------------------------------------
// Each kind of text

/** A Markdown source as it is stored between `<md>` and `</md>`. */
export function safeMarkdown(source: string): string {
  // An end tag of the block inside the text would end the block there.
  const pieces = mdPieces(source.replace(/<(\/?md\b)/gi, "&lt;$1"));
  return escapeAt(pieces, strays(pieces, true));
}

/** Plain text: every character of it is text. */
export const plainHtml = (text: string): string => (hasEntity(text) ? text.replace(/&(?=#?[A-Za-z0-9]+;)/g, "&amp;") : text).replace(/<(?=[a-zA-Z/!?])/g, "&lt;");

/** The plain text editor's text: as it is, but for the `<md>...</md>` blocks its hint offers. */
export const safePlain = (text: string): string =>
  partsOf(text)
    .map((part) => (part.kind === "md" ? `<md>${safeMarkdown(part.text)}</md>` : plainHtml(part.text)))
    .join("");

/** Text of a field the page draws as HTML (a description): real tags stay, any other `<` is text. */
export function safeHtml(text: string): string {
  const pieces: Piece[] = [{ kind: "text", text }];
  return escapeAt(pieces, strays(pieces, false));
}

/** The rich text editor's HTML, as given; what the site would take out of it is refused, for only its author knows what was meant. */
export function checkedHtml(html: string, flag = "--body"): string {
  for (const part of partsOf(html)) {
    if (part.kind === "md") continue;
    const pieces: Piece[] = [{ kind: "text", text: part.text }];
    const first = strays(pieces, false).sort((a, b) => a.at - b.at)[0];
    if (first) {
      const near = part.text.slice(first.at, first.at + 30).split("\n")[0];
      usage(`${flag}: the rich text editor's text is HTML, and '${near}' starts no tag the site keeps (or one that is not closed): the site would drop it with the text up to the next '>'`, [
        "Write &lt; for a < that is text, close the tag, or use --editor md or --editor plain for text as it is",
      ]);
    }
  }
  return html;
}

// ---------------------------------------------------------------------------------------------
// The summary (subject) of a post

/** New Post's longest summary (the qa bundle's `subject_long` check). */
export const SUMMARY_MAX = 100;

/** A summary as it is sent; one the site would cut at 100 characters is refused, with the page's sentence. */
export function storedSummary(summary: string): string {
  const sent = plainHtml(summary);
  if (summary.length > SUMMARY_MAX) usage(`the summary has ${summary.length} characters. Please enter a summary with no more than ${SUMMARY_MAX} characters.`, ["The site would cut it without a word"]);
  if (sent.length > SUMMARY_MAX) {
    usage(`the summary has ${summary.length} characters, but ${sent.length} as the site counts them (a '<' before a letter is sent as '&lt;', 4 characters), and it cuts at ${SUMMARY_MAX}`, ["Shorten it, or put a space after the '<' (`a < b` counts as typed)"]);
  }
  return sent;
}
