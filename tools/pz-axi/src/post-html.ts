import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { dict, dicts, num, parseHtml, plural, str, strings, type Dict, type HtmlElement, type HtmlNode } from "axi-site-kit";
import hljs from "highlight.js/lib/common";
import katex from "katex";
import "katex/contrib/mhchem";
import MarkdownIt from "markdown-it";
import { factsOf } from "./known.ts";
import { postUrl, when } from "./piazza.ts";
import { audienceWords, current } from "./post.ts";
import { byline, contributors, followupsOf, instructorEndorsement, LEFT_OVER, showsSlot, type Teller } from "./post-view.ts";
import { absolute, mdPieces, partsOf, PAGE_TAGS as TAGS, typedTags, VOID } from "./render.ts";

/**
 * A post drawn as one HTML file that opens without network: its formulas typeset (the page's
 * `$$...$$`), its Markdown rendered with the page's own settings, code coloured, pictures inside the
 * file. What the page would run or load is not in it: the site's HTML goes through an allow-list,
 * and the file's own policy (CSP) forbids scripts and every request.
 */

/** A picture as a `data:` address; `undefined` when it is not in the file (then its address is shown). */
export type Pictures = ReadonlyMap<string, string>;

const escape = (text: string): string => text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/** As the page makes it (the qa bundle: `html: true, breaks: false, linkify: false, typographer: true`). */
const markdown = new MarkdownIt({ html: true, xhtmlOut: false, breaks: false, langPrefix: "language-", linkify: false, typographer: true });

const PLAIN = new Set("align colspan rowspan start value title width height span dir open cite valign".split(" "));
const STYLES = /^(?:color|background-color|text-align|text-decoration(?:-line)?|font-weight|font-style|vertical-align|width|height|max-width|margin-left|padding-left|list-style-type|white-space|border(?:-(?:top|right|bottom|left|width|style|color|collapse|spacing))?)$/;

function styleOf(text: string): string {
  return text
    .split(";")
    .map((one) => /^\s*([a-z-]+)\s*:\s*([\w\s#%.,()-]+?)\s*$/i.exec(one))
    .flatMap((m) => (m && STYLES.test((m[1] as string).toLowerCase()) && !/url|expression|var/i.test(m[2] as string) ? [`${(m[1] as string).toLowerCase()}:${m[2]}`] : []))
    .join(";");
}

export class Drawing {
  /** A formula was drawn: the file then carries KaTeX's styles and fonts. */
  math = false;
  /** Pictures that are not in the file, by their address. */
  readonly missing = new Set<string>();
  readonly #pictures: Pictures;

  constructor(pictures: Pictures) {
    this.#pictures = pictures;
  }

  #formula(source: string): string {
    this.math = true;
    // In the line, as the page sets every formula; a source KaTeX cannot read shows as typed, in red.
    return katex.renderToString(source, { displayMode: false, throwOnError: false, strict: false, trust: false, maxExpand: 1000 });
  }

  /** Text with its `$$...$$` typeset. */
  text(value: string): string {
    return value
      .split(/(\$\$[\s\S]+?\$\$)/)
      .map((piece, i) => (i % 2 ? this.#formula(piece.slice(2, -2)) : escape(piece)))
      .join("");
  }

  #picture(address: string, label: string, sized: string): string {
    const data = /^data:image\//i.test(address) ? address : this.#pictures.get(address);
    if (data) return `<img src="${escape(data)}" alt="${escape(label)}"${sized}>`;
    this.missing.add(address);
    return `<span class="missing">picture not in this file: <a href="${escape(address)}">${escape(label || address)}</a></span>`;
  }

  #code(element: HtmlElement): string {
    const inner = element.children.length === 1 && typeof element.children[0] === "object" && element.children[0].tag === "code" ? element.children[0] : element;
    const read = (nodes: HtmlNode[]): string => nodes.map((node) => (typeof node === "string" ? node : node.tag === "br" ? "\n" : read(node.children))).join("");
    const source = this.#restored(read(inner.children)).replace(/^\n/, "").replace(/\n$/, "");
    const language = /\blanguage-([\w+#-]+)/.exec(inner.attrs.class ?? "")?.[1];
    // The page guesses the language of code that names none; so few lines are often guessed wrong, and stay plain here.
    const coloured = language && hljs.getLanguage(language) ? hljs.highlight(source, { language, ignoreIllegals: true }).value : escape(source);
    return `<pre>${coloured}</pre>`;
  }

  #tokens = new Map<string, string>();
  #restored = (text: string): string => text.replace(/\ue000(\d+)\ue001/g, (token) => this.#tokens.get(token) ?? token);

  #nodes(nodes: HtmlNode[], inCode: boolean): string {
    return nodes.map((node) => (typeof node === "string" ? (inCode ? escape(this.#restored(node)) : this.text(this.#restored(node))) : this.#element(node, inCode))).join("");
  }

  #element({ tag, attrs, children }: HtmlElement, inCode: boolean): string {
    if (tag === "pre") return this.#code({ tag, attrs, children });
    if (tag === "iframe" || tag === "embed" || tag === "video" || tag === "audio" || tag === "object" || tag === "source") {
      const address = absolute(attrs.src ?? attrs.data ?? "");
      return /^https?:/i.test(address) ? `<span class="missing">embedded: <a href="${escape(address)}">${escape(address)}</a></span>` : this.#nodes(children, inCode);
    }
    if (tag === "input") return /^checkbox$/i.test(attrs.type ?? "") ? ("checked" in attrs ? "&#9745; " : "&#9744; ") : "";
    if (/^(?:script|style|template|noscript|head|title)$/.test(tag)) return "";
    if (!TAGS.has(tag)) return this.#nodes(children, inCode);
    let out = "";
    for (const [name, value] of Object.entries(attrs)) if (PLAIN.has(name)) out += ` ${name}="${escape(value)}"`;
    if (tag === "font" && /^#?\w+$/.test(attrs.color ?? "")) out += ` color="${attrs.color}"`;
    const style = styleOf(attrs.style ?? "");
    if (style) out += ` style="${escape(style)}"`;
    if (tag === "img") return attrs.src ? this.#picture(absolute(attrs.src), attrs.alt ?? "", out) : escape(attrs.alt ?? "");
    if (tag === "a") {
      const address = absolute(attrs.href ?? "");
      if (/^(?:https?:|mailto:)/i.test(address)) out += ` href="${escape(address)}"`;
    }
    if (VOID.has(tag)) return `<${tag}${out}>`;
    return `<${tag}${out}>${this.#nodes(children, inCode || tag === "code" || tag === "kbd" || tag === "samp" || tag === "tt")}</${tag}>`;
  }

  /** A stored text (HTML with Markdown blocks) as the page shows it. */
  html(stored: unknown): string {
    return partsOf(String(stored ?? ""))
      .map((part) => {
        if (part.kind === "html") {
          // A formula may hold what an HTML reader takes for a tag (`$$a<b$$`).
          const kept = this.#keep(part.text);
          // Text without a tag (the plain text editor's) shows its line breaks.
          return /<[a-zA-Z/!?]/.test(part.text) ? this.#nodes(parseHtml(kept), false) : part.text.trim() ? `<p class="typed">${this.#nodes(parseHtml(kept), false)}</p>` : "";
        }
        // Some old posts hold their Markdown escaped, with <br> for the line ends.
        const source = /<br\s*\/?>/i.test(part.text) && !part.text.includes("\n") ? part.text.replace(/<br\s*\/?>/gi, "\n").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&") : part.text;
        // A tag the page does not draw is shown as it was typed.
        const shown = mdPieces(source).map((piece) => (piece.kind === "text" ? typedTags(piece.text, "&lt;") : piece.text)).join("");
        return this.#nodes(parseHtml(markdown.render(this.#keep(shown))), false);
      })
      .join("");
  }

  /** The formulas as tokens that Markdown and HTML leave alone, as the page does it. */
  #keep(source: string): string {
    return source.replace(/\$\$[^\n]*?\$\$/g, (formula) => {
      const token = `\ue000${this.#tokens.size}\ue001`;
      this.#tokens.set(token, formula.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&nbsp;|&#160;/g, " ").replace(/&amp;/g, "&"));
      return token;
    });
  }
}

/** The addresses of the pictures these texts show, as the drawing asks for them. */
export function picturesIn(stored: readonly unknown[]): string[] {
  const probe = new Drawing(new Map());
  for (const text of stored) probe.html(text);
  return [...probe.missing];
}

/** Every text the drawing of a post shows. */
export function textsOf(post: Dict): unknown[] {
  const answers = dicts(post.children).filter((child) => child.type === "s_answer" || child.type === "i_answer").map((child) => current(child).content);
  const talk = followupsOf(post).flatMap(({ item }) => [item.subject, ...dicts(item.children).map((child) => child.subject)]);
  return [current(post).content, ...dicts(dict(dicts(post.questions)[0]).answers).map((one) => one.text), ...answers, ...talk];
}

const CSS = `
:root{color-scheme:light;--ink:#27292d;--soft:#5d636e;--line:#dfe2e8;--ground:#f4f5f8;--accent:#2f5fa3}
*{box-sizing:border-box}
body{margin:0;background:var(--ground);color:var(--ink);font:15px/1.55 "Helvetica Neue",Helvetica,Arial,"Liberation Sans",sans-serif;overflow-wrap:break-word}
main{max-width:860px;margin:0 auto;padding:24px 16px 32px}
section,header{background:#fff;border:1px solid var(--line);border-radius:8px;padding:20px 24px;margin:0 0 16px}
header{border-bottom-left-radius:0;border-bottom-right-radius:0;margin:0}
header+section{border-top:0;border-top-left-radius:0;border-top-right-radius:0}
.kind{margin:0 0 6px;font-size:13px;color:var(--soft)}
.kind b{color:var(--accent);font-weight:600}
header h1{font-size:23px;line-height:1.3;margin:0 0 10px;font-weight:650}
.meta{margin:0;font-size:13px;color:var(--soft)}
.meta+.meta{margin-top:2px}
section>h2{font-size:16px;line-height:1.3;margin:0 0 2px}
section>h2+.meta{margin-bottom:12px}
.none{margin:6px 0 0;color:var(--soft)}
.students,.instructors{border-left:4px solid #d59a1c;padding-left:21px}
.instructors{border-left-color:#4a9a62}
article{border-top:1px solid var(--line);padding:14px 0 0;margin:14px 0 0}
article .by{margin:0 0 6px;font-size:13px;color:var(--soft)}
article .by b{color:var(--ink)}
.state{display:inline-block;border:1px solid var(--line);border-radius:10px;padding:0 8px;font-size:12px;line-height:18px;margin-left:6px;color:var(--soft)}
.state.open{border-color:#d9a3a0;color:#a3322c}
.reply{border-left:2px solid var(--line);margin:12px 0 0 6px;padding:0 0 0 16px}
.text>:first-child,.text>div:first-child>:first-child{margin-top:0}
.text>:last-child,.text>div:last-child>:last-child{margin-bottom:0}
.text p{margin:0 0 12px}
.text .typed{white-space:pre-wrap}
.text h1{font-size:20px}.text h2{font-size:18px}.text h3{font-size:16px}.text h4,.text h5,.text h6{font-size:15px}
.text h1,.text h2,.text h3,.text h4,.text h5,.text h6{line-height:1.3;margin:18px 0 8px}
.text ul,.text ol{margin:0 0 12px;padding-left:26px}
.text li>ul,.text li>ol{margin-bottom:0}
.text li>p:last-child{margin-bottom:4px}
.text blockquote{margin:0 0 12px;padding:2px 0 2px 14px;border-left:4px solid var(--line);color:var(--soft)}
.text blockquote>:last-child{margin-bottom:0}
.text img{max-width:100%;height:auto;vertical-align:middle}
.text table{border-collapse:collapse;margin:0 0 12px;max-width:100%}
.text td,.text th{border:1px solid #c9cdd6;padding:4px 10px;vertical-align:top}
.text th{background:var(--ground);text-align:left}
.text hr{border:0;border-top:1px solid var(--line);margin:16px 0}
pre,code,kbd,samp,tt{font-family:SFMono-Regular,Menlo,Monaco,Consolas,"Liberation Mono","Courier New",monospace;font-size:13px}
pre{margin:0 0 12px;padding:12px;border:1px solid var(--line);border-radius:6px;background:#fafbfc;line-height:1.5;white-space:pre-wrap;tab-size:4}
:not(pre)>code{background:var(--ground);border-radius:4px;padding:1px 5px}
a{color:var(--accent)}
.missing{color:var(--soft);font-size:13px}
.katex{font-size:1.12em}
.hljs-comment,.hljs-quote{color:#6a737d;font-style:italic}
.hljs-keyword,.hljs-selector-tag,.hljs-literal,.hljs-type{color:#a3245c}
.hljs-string,.hljs-regexp,.hljs-addition{color:#1c6b3a}
.hljs-number,.hljs-symbol,.hljs-bullet{color:#8a4b00}
.hljs-title,.hljs-section,.hljs-name{color:#2f5fa3}
.hljs-built_in,.hljs-attr,.hljs-attribute,.hljs-variable{color:#6b3fa0}
.hljs-deletion{color:#a3322c}
footer{font-size:12px;color:var(--soft);padding:0 4px}
footer p{margin:0 0 2px}
@page{margin:14mm}
@media print{body{background:#fff}main{max-width:none;padding:0}section,header{border-color:#cfd3db}header+section{border-top:0}pre,img,table,.reply{break-inside:avoid}section>h2,.by{break-after:avoid}}
`;

/** KaTeX's own styles with its fonts inside (woff2 alone: every browser of today reads it). */
function mathStyles(): string {
  const dir = dirname(createRequire(import.meta.url).resolve("katex/dist/katex.min.css"));
  return readFileSync(join(dir, "katex.min.css"), "utf8").replace(/src:url\((fonts\/[\w-]+\.woff2)\) format\("woff2"\)[^;}]*/g, (_whole, file: string) => `src:url(data:font/woff2;base64,${readFileSync(join(dir, file)).toString("base64")}) format("woff2")`);
}

const marks = (uids: unknown, word: string): string => (strings(uids).length ? ` · ${plural(strings(uids).length, word)}` : "");

/** The whole file, and the pictures it had to leave out. */
export function postHtml(post: Dict, ctx: Teller & { className: string }, pictures: Pictures, drawnAt: Date): { html: string; missing: string[]; math: boolean } {
  const draw = new Drawing(pictures);
  const nr = num(post.nr);
  const type = str(post.type, "post");
  const history = dicts(post.history);
  const box = (stored: unknown): string => `<div class="text">${draw.html(stored) || '<p class="none">(empty)</p>'}</div>`;
  // A subject is stored as HTML text; it holds formulas, no tags.
  const title = (stored: unknown): string => draw.text(parseHtml(String(stored ?? "")).map((node) => (typeof node === "string" ? node : "")).join(""));
  const plainTitle = parseHtml(str(current(post).subject)).filter((node) => typeof node === "string").join("");
  const out: string[] = [];
  const posted = `posted ${when(post.created)}${history.length > 1 ? `, updated ${when(current(post).created)} (${history.length} versions)` : ""}`;
  out.push(
    "<header>",
    `<p class="kind"><b>@${nr}</b> · ${post.status === "private" ? "private " : ""}${escape(type)} · ${escape(ctx.className)}</p>`,
    `<h1>${title(current(post).subject) || "(no summary)"}</h1>`,
    `<p class="meta">${escape(contributors(history, ctx))} · ${escape(posted)}${marks(post.tag_good_arr, `good ${type}`)}</p>`,
    `<p class="meta">folders: ${escape(strings(post.folders).map((one) => one.replace(/\u2215/g, " / ")).join(", ") || "none")} · visible to: ${escape(audienceWords(post, ctx.nid, factsOf(ctx.nid)?.groups, ctx.names))}</p>`,
    "</header>",
    `<section>${box(current(post).content)}`,
  );
  const choices = dicts(dict(dicts(post.questions)[0]).answers).filter((one) => !one.deleted);
  if (choices.length) out.push(`<div class="text"><ul>${choices.map((one) => `<li>${draw.html(one.text)}</li>`).join("")}</ul></div>`);
  out.push("</section>");
  for (const [slot, name, words] of ([["s_answer", "students", "Students' Answer"], ["i_answer", "instructors", "Instructors' Answer"]] as const).filter(([one]) => showsSlot(post, one))) {
    const answer = dicts(post.children).find((child) => child.type === slot);
    if (!answer) {
      out.push(`<section class="${name}"><h2>${words}</h2><p class="none">no answer yet</p></section>`);
      continue;
    }
    const endorsed = instructorEndorsement(answer.tag_endorse_arr, ctx);
    out.push(`<section class="${name}"><h2>${words}</h2><p class="meta">${escape(contributors(dicts(answer.history), ctx))} · ${when(current(answer).created)}${endorsed ? ` · endorsed by ${escape(endorsed)}` : ""}${marks(answer.tag_endorse_arr, "endorsement")}${type === "question" ? "" : ` · ${LEFT_OVER}`}</p>${box(current(answer).content)}</section>`);
  }
  const followups = followupsOf(post);
  if (followups.length) {
    out.push(`<section><h2>Followup Discussions</h2>`);
    for (const { ref, item } of followups) {
      const only = dict(item.config).ionly;
      const state = only ? "only visible to Instructors" : item.no_answer ? "Unresolved" : "Resolved";
      out.push(`<article><p class="by">${ref} · <b>${escape(byline(item, ctx))}</b> · ${when(item.created)}${marks(item.tag_good_arr, "helpful mark")}<span class="state${item.no_answer && !only ? " open" : ""}">${state}</span></p>${box(item.subject)}`);
      for (const child of dicts(item.children)) {
        if (child.type === "dupe") out.push(`<p class="by">marked a duplicate of this ${escape(type)} by ${escape(byline(child, ctx))} · ${when(child.created)}</p>`);
        if (child.type === "feedback") out.push(`<div class="reply"><p class="by"><b>${escape(byline(child, ctx))}</b> · ${when(child.created)}${marks(child.tag_good_arr, "helpful mark")}</p>${box(child.subject)}</div>`);
      }
      out.push("</article>");
    }
    out.push("</section>");
  }
  const address = postUrl(ctx.nid, nr, post.id);
  out.push(`<footer><p><a href="${escape(address)}">${escape(address)}</a></p><p>as it was on ${when(drawnAt.toISOString())}</p></footer>`);
  const html = [
    "<!DOCTYPE html>",
    '<html><head><meta charset="utf-8">',
    `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src data:; font-src data:">`,
    '<meta name="viewport" content="width=device-width, initial-scale=1">',
    `<title>@${nr} ${escape(plainTitle)}</title>`,
    `<style>${draw.math ? mathStyles() : ""}${CSS}</style></head>`,
    `<body><main>${out.join("\n")}</main></body></html>`,
    "",
  ].join("\n");
  return { html, missing: [...draw.missing], math: draw.math };
}

