/**
 * The text of a page as a terminal shows it: one renderer for what a site stores as HTML or as
 * Markdown, so that every command of a tool prints the same text the same way, on reading it and
 * on reading it back after a write.
 *
 * `htmlText` keeps the structure the page shows: tables as `| a | b |` rows, nested lists, headings,
 * quotes, code (a fence, or `code`), raised and lowered text, entities as characters. Nothing the
 * page shows as text is left out: a link prints its address next to its words, an image, a frame or
 * a video its address in brackets. `markdownText` gives a Markdown source as its author typed it.
 *
 * `site-kit words` compares an output with the site's raw answers word by word: run it on the
 * ugliest real items (a table, a formula, code in a list), not on a tidy test one.
 */

// ---------------------------------------------------------------------------------------------
// Entities

const LATIN1 =
  "nbsp iexcl cent pound curren yen brvbar sect uml copy ordf laquo not shy reg macr deg plusmn sup2 sup3 acute micro para middot cedil sup1 ordm raquo frac14 frac12 frac34 iquest " +
  "Agrave Aacute Acirc Atilde Auml Aring AElig Ccedil Egrave Eacute Ecirc Euml Igrave Iacute Icirc Iuml ETH Ntilde Ograve Oacute Ocirc Otilde Ouml times Oslash Ugrave Uacute Ucirc Uuml Yacute THORN szlig " +
  "agrave aacute acirc atilde auml aring aelig ccedil egrave eacute ecirc euml igrave iacute icirc iuml eth ntilde ograve oacute ocirc otilde ouml divide oslash ugrave uacute ucirc uuml yacute thorn yuml";
/** Greek from U+0391 (`-` where there is no letter) and from U+03B1. */
const GREEK_UPPER = "Alpha Beta Gamma Delta Epsilon Zeta Eta Theta Iota Kappa Lambda Mu Nu Xi Omicron Pi Rho - Sigma Tau Upsilon Phi Chi Psi Omega";
const GREEK_LOWER = "alpha beta gamma delta epsilon zeta eta theta iota kappa lambda mu nu xi omicron pi rho sigmaf sigma tau upsilon phi chi psi omega";
const OTHERS =
  "amp:& lt:< gt:> quot:\" apos:' " +
  "gbreve:ğ Gbreve:Ğ scedil:ş Scedil:Ş Idot:İ inodot:ı imath:ı OElig:Œ oelig:œ Scaron:Š scaron:š Yuml:Ÿ fnof:ƒ circ:ˆ tilde:˜ thetasym:ϑ thetav:ϑ upsih:ϒ piv:ϖ phiv:ϕ epsi:ε epsiv:ϵ " +
  "ndash:– mdash:\u2014 horbar:― lsquo:‘ rsquo:’ sbquo:‚ ldquo:“ rdquo:” bdquo:„ dagger:† Dagger:‡ bull:• hellip:… permil:‰ prime:′ Prime:″ lsaquo:‹ rsaquo:› oline:‾ frasl:⁄ euro:€ trade:™ " +
  "image:ℑ weierp:℘ real:ℜ alefsym:ℵ hbar:ℏ ell:ℓ larr:← uarr:↑ rarr:→ darr:↓ harr:↔ crarr:↵ lArr:⇐ uArr:⇑ rArr:⇒ dArr:⇓ hArr:⇔ map:↦ " +
  "forall:∀ part:∂ exist:∃ nexist:∄ empty:∅ nabla:∇ isin:∈ notin:∉ ni:∋ prod:∏ sum:∑ minus:− lowast:∗ radic:√ prop:∝ infin:∞ ang:∠ and:∧ or:∨ cap:∩ cup:∪ int:∫ there4:∴ sim:∼ cong:≅ asymp:≈ approx:≈ ne:≠ equiv:≡ le:≤ ge:≥ leq:≤ geq:≥ " +
  "sub:⊂ sup:⊃ nsub:⊄ sube:⊆ supe:⊇ oplus:⊕ otimes:⊗ perp:⊥ sdot:⋅ mid:∣ lceil:⌈ rceil:⌉ lfloor:⌊ rfloor:⌋ lang:⟨ rang:⟩ langle:⟨ rangle:⟩ loz:◊ check:✓ cross:✗ spades:♠ clubs:♣ hearts:♥ diams:♦ " +
  "lbrace:{ rbrace:} lcub:{ rcub:} lbrack:[ rbrack:] lsqb:[ rsqb:] lpar:( rpar:) verbar:| vert:| bsol:\\ sol:/ num:# dollar:$ percnt:% ast:* plus:+ comma:, period:. colon:: semi:; equals:= quest:? excl:! commat:@ lowbar:_ grave:` Hat:^";

const ENTITIES = new Map<string, string>([
  ...LATIN1.split(" ").map((name, i): [string, string] => [name, String.fromCodePoint(160 + i)]),
  ...GREEK_UPPER.split(" ").map((name, i): [string, string] => [name, String.fromCodePoint(0x391 + i)]),
  ...GREEK_LOWER.split(" ").map((name, i): [string, string] => [name, String.fromCodePoint(0x3b1 + i)]),
  ...OTHERS.split(" ").map((pair): [string, string] => [pair.slice(0, pair.indexOf(":")), pair.slice(pair.indexOf(":") + 1)]),
  ["ensp", "\u2002"], ["emsp", "\u2003"], ["thinsp", "\u2009"], ["zwnj", "\u200c"], ["zwj", "\u200d"], ["lrm", "\u200e"], ["rlm", "\u200f"], ["Tab", "\t"], ["NewLine", "\n"],
]);

/** Entities as the characters they stand for; a name that is none stays as written. */
export const decodeEntities = (text: string): string =>
  text.replace(/&(#\d{1,7}|#[xX][0-9a-fA-F]{1,6}|[A-Za-z][A-Za-z0-9]*);/g, (whole, name: string) => {
    if (name[0] !== "#") return ENTITIES.get(name) ?? whole;
    const code = /^#x/i.test(name) ? Number.parseInt(name.slice(2), 16) : Number.parseInt(name.slice(1), 10);
    return code > 0 && code <= 0x10ffff && !(code >= 0xd800 && code <= 0xdfff) ? String.fromCodePoint(code) : whole;
  });

// ---------------------------------------------------------------------------------------------
// HTML as a tree

export interface HtmlElement {
  tag: string;
  attrs: Record<string, string>;
  children: HtmlNode[];
}
export type HtmlNode = string | HtmlElement;

const words = (text: string): Set<string> => new Set(text.split(" "));
const VOID = words("area base br col embed hr img input link meta param source track wbr");
/** Elements that stand on lines of their own; the second set has a blank line around it, as the page's margins. */
const BLOCK = words("address article aside blockquote center dd details dir div dl dt fieldset figcaption figure footer form h1 h2 h3 h4 h5 h6 header hr legend li main menu nav ol p pre section summary table ul");
const SPACED = words("blockquote dl h1 h2 h3 h4 h5 h6 ol p pre table ul hr");
const TABLE_PARTS = words("caption colgroup thead tbody tfoot tr td th");
/** Elements whose content is not text of the page. */
const UNSHOWN = words("script style template noscript head title");
const TAG = /^<(\/?)([a-zA-Z][^\s/>]*)((?:[^>"']|"[^"]*"|'[^']*')*)>/;

function attributes(text: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const m of text.matchAll(/([^\s"'<>/=]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g)) out[(m[1] as string).toLowerCase()] ??= decodeEntities(m[2] ?? m[3] ?? m[4] ?? "");
  return out;
}

/** Which open element a new tag closes by itself, as an HTML reader does it, and where the search stops. */
function closes(tag: string): { these: Set<string>; until: Set<string> } | undefined {
  if (tag === "li") return { these: words("li"), until: words("ul ol menu dir") };
  if (tag === "dt" || tag === "dd") return { these: words("dt dd"), until: words("dl") };
  if (tag === "td" || tag === "th") return { these: words("td th"), until: words("table") };
  if (tag === "tr") return { these: words("tr"), until: words("table") };
  if (tag === "thead" || tag === "tbody" || tag === "tfoot") return { these: words("thead tbody tfoot caption colgroup"), until: words("table") };
  if (BLOCK.has(tag)) return { these: words("p"), until: words("li td th blockquote div table dd") };
  return undefined;
}

/** HTML as a tree. `<` starts a tag only before a letter, `/letter` or `!`; anywhere else it is text, as an HTML reader takes it. */
export function parseHtml(html: string): HtmlNode[] {
  const root: HtmlElement = { tag: "", attrs: {}, children: [] };
  const open: HtmlElement[] = [root];
  const top = (): HtmlElement => open[open.length - 1] as HtmlElement;
  const text = (value: string): void => {
    if (value) top().children.push(decodeEntities(value));
  };
  let at = 0;
  while (at < html.length) {
    const next = html.indexOf("<", at);
    if (next < 0) {
      text(html.slice(at));
      break;
    }
    text(html.slice(at, next));
    const rest = html.slice(next);
    if (rest.startsWith("<!--")) {
      const end = rest.indexOf("-->", 4);
      at = end < 0 ? html.length : next + end + 3;
      continue;
    }
    if (/^<[!?][^>]*>/.test(rest)) {
      at = next + rest.indexOf(">") + 1;
      continue;
    }
    const m = TAG.exec(rest);
    if (!m) {
      text("<");
      at = next + 1;
      continue;
    }
    at = next + m[0].length;
    const tag = (m[2] as string).toLowerCase();
    if (m[1]) {
      if (tag === "br") top().children.push({ tag: "br", attrs: {}, children: [] });
      const index = open.findLastIndex((one) => one.tag === tag);
      if (index > 0) open.length = index;
      continue;
    }
    const element: HtmlElement = { tag, attrs: attributes(m[3] ?? ""), children: [] };
    const implied = closes(tag);
    if (implied) {
      for (let i = open.length - 1; i > 0; i--) {
        const one = open[i] as HtmlElement;
        if (implied.these.has(one.tag)) {
          open.length = i;
          break;
        }
        if (implied.until.has(one.tag)) break;
      }
    }
    top().children.push(element);
    if (VOID.has(tag)) continue;
    if (UNSHOWN.has(tag)) {
      const end = new RegExp(`</${tag}\\s*>`, "i").exec(html.slice(at));
      at = end ? at + end.index + end[0].length : html.length;
      continue;
    }
    open.push(element);
  }
  return root.children;
}

// ---------------------------------------------------------------------------------------------
// The tree as text

export interface TextOptions {
  /** The origin a relative address of the text belongs to: `site.origin`. Without it such an address stays as it is stored. */
  origin?: string;
  /** Prints a link or a picture in the caller's own way (a file by its name, a copy on disk); `undefined` leaves it as it is. `address` is absolute. */
  link?: (link: { address: string; label: string; image: boolean }) => string | undefined;
  /** For a document another program draws as Markdown: a table without a heading row gets its line under the first one, since Markdown knows no table without it. */
  markdown?: boolean;
}

/** An address of the text as an absolute one; `#part`, `mailto:` and what is no address stay. */
function absolute(address: string, { origin }: TextOptions): string {
  if (!origin || !address || address.startsWith("#")) return address;
  try {
    // An absolute address is printed as it is written, not as the parser would spell it.
    return /^[a-z][a-z0-9+.-]*:/i.test(address) ? address : new URL(address, origin).href;
  } catch {
    return address;
  }
}

const isElement = (node: HtmlNode | undefined): node is HtmlElement => typeof node === "object";
const isBlock = (node: HtmlNode | undefined): boolean => isElement(node) && (BLOCK.has(node.tag) || TABLE_PARTS.has(node.tag));

/** Whether anything of these nodes is to be seen: text, an image, a frame, a line. */
const shows = (nodes: HtmlNode[]): boolean =>
  nodes.some((node) => (typeof node === "string" ? /[^\s\u00a0]/.test(node) : !UNSHOWN.has(node.tag) && ((VOID.has(node.tag) && node.tag !== "br") || /^(?:iframe|video|audio|object)$/.test(node.tag) || shows(node.children))));

/** Text as it was typed: tags away, line breaks kept (what stands in `<pre>` and `<code>`). */
function verbatim(nodes: HtmlNode[]): string {
  return nodes.map((node) => (typeof node === "string" ? node : node.tag === "br" ? "\n" : UNSHOWN.has(node.tag) ? "" : `${verbatim(node.children)}${node.tag === "div" || node.tag === "p" ? "\n" : ""}`)).join("");
}

/** Text put together line by line: `gap` asks for so many line ends before what comes next. */
class Lines {
  text = "";
  private wanted = 0;
  private started = false;
  gap(count: number): void {
    this.wanted = Math.max(this.wanted, count);
  }
  add(piece: string): void {
    if (!piece) return;
    if (this.wanted && this.started) {
      this.text = this.text.replace(/[ \t]+$/, "");
      const have = /\n*$/.exec(this.text)?.[0].length ?? 0;
      this.text += "\n".repeat(Math.max(0, this.wanted - have));
    }
    const fresh = this.wanted > 0 || !this.started || this.text.endsWith("\n");
    this.wanted = 0;
    const kept = fresh ? piece.replace(/^[ \t]+/, "") : this.text.endsWith(" ") ? piece.replace(/^ +/, "") : piece;
    if (!kept) return;
    this.text += kept;
    this.started = true;
  }
  /** A finished block: its own spaces at the start of a line stay. */
  block(piece: string, around: number): void {
    this.gap(around);
    if (piece) {
      this.add("\u0000");
      this.text = this.text.slice(0, -1) + piece;
    }
    this.gap(around);
  }
}

const raised = (sign: string, text: string): string => (text ? (/^[\p{L}\p{N}+\-−*]+$/u.test(text) && (text.length === 1 || /^[+\-−]?\p{N}+$/u.test(text)) ? `${sign}${text}` : `${sign}(${text})`) : "");
const indent = (text: string, first: string, others: string): string => text.split("\n").map((line, i) => (i === 0 ? first + line : line ? others + line : line)).join("\n");
const codeSpan = (text: string): string => (text.includes("`") ? `\`\` ${text} \`\`` : `\`${text}\``);

function fence(text: string): string {
  const body = text.replace(/^\n/, "").replace(/\s+$/, "");
  if (!body.trim()) return "";
  const ticks = "`".repeat(Math.max(3, ...[...body.matchAll(/`+/g)].map((m) => m[0].length + 1)));
  return `${ticks}\n${body}\n${ticks}`;
}

/** A table as `| a | b |` rows: every cell in its column (an empty one too), with a line under a heading row (in a Markdown document under the first row, whatever it is). */
function table(element: HtmlElement, options: TextOptions): string {
  const rows: Array<{ cells: HtmlElement[] }> = [];
  const before: string[] = [];
  const walk = (nodes: HtmlNode[]): void => {
    for (const node of nodes) {
      if (!isElement(node)) {
        if (node.trim()) before.push(node.trim());
      } else if (node.tag === "tr") rows.push({ cells: node.children.filter((one): one is HtmlElement => isElement(one) && (one.tag === "td" || one.tag === "th")) });
      else if (node.tag === "td" || node.tag === "th") rows.push({ cells: [node] });
      else if (node.tag === "thead" || node.tag === "tbody" || node.tag === "tfoot") walk(node.children);
      else if (node.tag !== "colgroup" && node.tag !== "col") {
        const text = flow([node], options);
        if (text) before.push(text);
      }
    }
  };
  walk(element.children);
  const cellText = (cell: HtmlElement): string => flow(cell.children, options).replace(/\s*\n\s*/g, " / ").replace(/\|/g, "\\|");
  const span = (value: string | undefined): number => Math.min(100, Math.max(1, Number.parseInt(value ?? "1", 10) || 1));
  // A cell that spans rows keeps its place in the rows below it, so that every value stays in its column.
  const held: number[] = [];
  const lines = rows.map(({ cells }) => {
    const line: string[] = [];
    const skip = (): void => {
      while ((held[line.length] ?? 0) > 0) {
        held[line.length] = (held[line.length] as number) - 1;
        line.push("");
      }
    };
    for (const cell of cells) {
      skip();
      const text = cellText(cell);
      const down = span(cell.attrs.rowspan) - 1;
      for (let i = 0, wide = span(cell.attrs.colspan); i < wide; i++) {
        if (down) held[line.length] = down;
        line.push(i === 0 ? text : "");
      }
    }
    skip();
    return line;
  });
  const width = Math.max(0, ...lines.map((line) => line.length));
  const headed = lines.length > 1 && rows[0]?.cells.length && rows[0].cells.every((cell) => cell.tag === "th");
  const out: string[] = [];
  lines.forEach((line, i) => {
    if (!line.length) return;
    out.push(`| ${[...line, ...Array<string>(width - line.length).fill("")].join(" | ")} |`);
    if (options.markdown ? out.length === 1 : i === 0 && headed) out.push(`|${" --- |".repeat(width)}`);
  });
  return [...before, out.join("\n")].filter(Boolean).join(options.markdown ? "\n\n" : "\n");
}

function list(element: HtmlElement, options: TextOptions): string {
  let number = Number.parseInt(element.attrs.start ?? "1", 10) || 1;
  const out: string[] = [];
  for (const node of element.children) {
    if (!isElement(node)) {
      if (node.trim()) out.push(node.trim());
      continue;
    }
    const text = flow([...(node.tag === "li" ? node.children : [node])], options);
    if (node.tag !== "li") {
      if (text) out.push(indent(text, "  ", "  "));
      continue;
    }
    if (node.attrs.value) number = Number.parseInt(node.attrs.value, 10) || number;
    const mark = element.tag === "ol" ? `${number++}. ` : "- ";
    out.push(indent(text.replace(/\n{2,}(?=\s*(?:- |\d+\. ))/g, "\n"), mark, " ".repeat(mark.length)));
  }
  return out.join("\n");
}

const media = (address: string, options: TextOptions): string => (/^data:/i.test(address) ? `${/^data:([^;,]*)/i.exec(address)?.[1] || "data"} inside the text, ${address.length} characters` : absolute(address, options));

function put(node: HtmlNode, siblings: HtmlNode[], index: number, lines: Lines, options: TextOptions): void {
  if (typeof node === "string") {
    // Line ends between two blocks are the source's layout, not text; anywhere else the page breaks the line.
    if (!node.trim() && node.includes("\n") && (isBlock(siblings[index - 1]) || isBlock(siblings[index + 1]) || index === 0 || index === siblings.length - 1)) return;
    const piece = node.replace(/\r\n?/g, "\n").replace(/[ \t\f]+/g, " ").replace(/ ?\n ?/g, "\n").replace(/\n{3,}/g, "\n\n");
    lines.add(piece);
    return;
  }
  const { tag, attrs, children } = node;
  if (UNSHOWN.has(tag)) return;
  if (tag === "br") {
    lines.text = lines.text.replace(/[ \t]+$/, "");
    if (!lines.text.endsWith("\n\n")) lines.add("\n");
    return;
  }
  if (tag === "img") {
    const src = attrs.src ?? "";
    const own = src ? options.link?.({ address: absolute(src, options), label: attrs.alt ?? "", image: true }) : undefined;
    if (own !== undefined) lines.add(own);
    else if (src) lines.add(` [image: ${attrs.alt ? `${attrs.alt}, ` : ""}${media(src, options)}] `);
    else if (attrs.alt) lines.add(` [image: ${attrs.alt}] `);
    return;
  }
  if (tag === "iframe" || tag === "embed" || tag === "video" || tag === "audio" || tag === "object" || tag === "source") {
    const src = attrs.src ?? attrs.data ?? "";
    if (src) lines.add(` [embed: ${media(src, options)}] `);
    children.forEach((child, i) => put(child, children, i, lines, options));
    return;
  }
  if (tag === "input") {
    if (/^checkbox$/i.test(attrs.type ?? "")) lines.add("checked" in attrs ? "[x] " : "[ ] ");
    return;
  }
  if (tag === "a" && attrs.href !== undefined) {
    const label = flow(children, options);
    const address = absolute(attrs.href, options);
    const own = options.link?.({ address, label, image: false });
    if (own !== undefined) lines.add(own);
    else if (!address || address.startsWith("#") || /^javascript:/i.test(address)) lines.add(label);
    else lines.add(!label || label === address || label === attrs.href || `mailto:${label}` === address ? (label.includes("@") ? label : address) : `${label} (${address})`);
    return;
  }
  if (tag === "code" || tag === "kbd" || tag === "samp" || tag === "tt") {
    const text = verbatim(children);
    if (text.includes("\n") && text.trim()) lines.block(fence(text), 1);
    else if (text.trim()) lines.add(codeSpan(text.trim()));
    else lines.add(text);
    return;
  }
  if (tag === "sup") return lines.add(raised("^", flow(children, options)));
  if (tag === "sub") return lines.add(raised("_", flow(children, options)));
  if (tag === "del" || tag === "s" || tag === "strike") {
    const text = flow(children, options);
    return lines.add(text ? `~~${text}~~` : "");
  }
  if (tag === "hr") return lines.block("---", 2);
  if (tag === "pre") return lines.block(fence(verbatim(children)), 2);
  if (tag === "table") return lines.block(table(node, options), 2);
  if (tag === "ul" || tag === "ol" || tag === "menu" || tag === "dir") return lines.block(list(node, options), 2);
  if (/^h[1-6]$/.test(tag)) {
    const text = flow(children, options);
    return lines.block(text ? `${"#".repeat(Number(tag[1]))} ${text}` : "", 2);
  }
  if (tag === "blockquote") {
    const text = flow(children, options);
    return lines.block(text ? text.split("\n").map((line) => (line ? `> ${line}` : ">")).join("\n") : "", 2);
  }
  if (tag === "li") return lines.block(indent(flow(children, options), "- ", "  "), 1);
  if (tag === "dd") return lines.block(indent(flow(children, options), "  ", "  "), 1);
  if (isBlock(node)) {
    // A block without text (`<p>&nbsp;</p>`, `<div><br></div>`) is an empty line of the page.
    if (children.length && !shows(children)) return lines.gap(2);
    const around = SPACED.has(tag) ? 2 : 1;
    lines.gap(around);
    children.forEach((child, i) => put(child, children, i, lines, options));
    lines.gap(around);
    return;
  }
  children.forEach((child, i) => put(child, children, i, lines, options));
}

function flow(nodes: HtmlNode[], options: TextOptions): string {
  const lines = new Lines();
  nodes.forEach((node, i) => put(node, nodes, i, lines, options));
  return lines.text
    .replace(/[\u00a0\u2002\u2003\u2009]/g, " ")
    .replace(/[\u00ad\u200b\u200e\u200f\ufeff]/g, "")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/^\n+/, "")
    .replace(/\s+$/, "");
}

// ---------------------------------------------------------------------------------------------
// Markdown, and the whole text

const FENCE = /^[>\s]*(?:(?:[-*+]|\d+[.)])\s+)?(`{3,}|~{3,})([^\n]*)$/;

export interface MarkdownPiece {
  kind: "text" | "code";
  text: string;
}

/** The pieces of a Markdown source: its code (fences, indented blocks, spans) and the text between. */
export function markdownPieces(source: string): MarkdownPiece[] {
  // Blocks first, line by line: a fence runs to its closing line, an indented block follows an empty line outside a list.
  const blocks: Array<{ code: boolean; text: string }> = [];
  const push = (code: boolean, text: string): void => {
    const last = blocks[blocks.length - 1];
    if (last && last.code === code) last.text += text;
    else blocks.push({ code, text });
  };
  let fenced = "";
  let inList = false;
  let afterEmpty = true;
  let indented = false;
  for (const line of source.match(/[^\n]*\n|[^\n]+$/g) ?? []) {
    const bare = line.replace(/\n$/, "");
    if (fenced) {
      push(true, line);
      const mark = /^[>\s]*(`{3,}|~{3,})\s*$/.exec(bare)?.[1];
      if (mark && mark[0] === fenced[0] && mark.length >= fenced.length) fenced = "";
      continue;
    }
    const open = FENCE.exec(bare);
    if (open && !(open[1]?.[0] === "`" && open[2]?.includes("`"))) {
      fenced = open[1] as string;
      push(true, line);
      afterEmpty = indented = false;
      continue;
    }
    if (!bare.trim()) {
      push(indented, line);
      afterEmpty = true;
      continue;
    }
    if (/^\s{0,3}(?:[-*+]|\d+[.)])\s/.test(bare)) inList = true;
    else if (/^\S/.test(bare) && afterEmpty) inList = false;
    indented = /^(?: {4}|\t)/.test(bare) && !inList && (afterEmpty || indented);
    push(indented, line);
    afterEmpty = false;
  }
  const out: MarkdownPiece[] = [];
  for (const block of blocks) {
    if (block.code) {
      out.push({ kind: "code", text: block.text });
      continue;
    }
    let last = 0;
    for (const m of block.text.matchAll(/(?<![`\\])(`+)(?!`)((?:(?!\n\s*\n)[\s\S])*?[^`])\1(?!`)/g)) {
      if (m.index > last) out.push({ kind: "text", text: block.text.slice(last, m.index) });
      out.push({ kind: "code", text: m[0] });
      last = m.index + m[0].length;
    }
    if (last < block.text.length) out.push({ kind: "text", text: block.text.slice(last) });
  }
  return out;
}

/** A Markdown source as its author typed it: the entities of its text as characters, its code untouched. */
export const markdownText = (value: unknown): string =>
  markdownPieces(String(value ?? ""))
    .map((piece) => (piece.kind === "code" ? piece.text : decodeEntities(piece.text)))
    .join("")
    .replace(/\u00a0/g, " ")
    .trim();

/** Text without a tag (the plain text editor's): its lines and their indentation as typed. */
const asTyped = (text: string): string =>
  decodeEntities(text)
    .replace(/\r\n?/g, "\n")
    .replace(/[\u00a0\u2002\u2003\u2009]/g, " ")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .replace(/^\n+/, "")
    .trimEnd()
    .replace(/^ +(?=\S[^\n]*$)/, "");

/** A text the site stores as HTML, for output. One without a tag keeps its lines and their indentation. */
export function htmlText(value: unknown, options: TextOptions = {}): string {
  const stored = String(value ?? "");
  return /<[a-zA-Z/!?]/.test(stored) ? flow(parseHtml(stored), options) : asTyped(stored);
}
