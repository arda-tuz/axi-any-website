import { usage } from "axi-site-kit";

/** Markdown as the HTML that Medium's editor takes as a paste: title, headings, lists, quotes, code, links, bold, italic, rules, pictures, and tables as lines of code. */
const escape = (text: string): string => text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
/** What Medium's editor makes of these signs by itself: written so already, the text is the same before and after. */
const typed = (text: string): string => text.replace(/\(c\)/gi, "©").replace(/\(r\)/gi, "®").replace(/\(tm\)/gi, "™");
function spans(text: string): string {
  // Code first: nothing inside it is a mark.
  return text
    .split(/(`[^`]+`)/)
    .map((part) =>
      /^`[^`]+`$/.test(part)
        ? `<code>${escape(part.slice(1, -1))}</code>`
        : escape(typed(part))
            .replace(/!\[([^\]]*)\]\((https?:[^\s)]+)\)/g, '<img src="$2" alt="$1">')
            .replace(/\[([^\]]+)\]\((https?:[^\s)]+)\)/g, '<a href="$2">$1</a>')
            .replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>")
            .replace(/(^|[^\w*])[*_](?!\s)(.+?)[*_](?!\w)/g, "$1<em>$2</em>"),
    )
    .join("");
}
/** An empty line would end the block of code in the editor; one that holds a space does not. */
const code = (text: string): string => `<pre>${escape(text.replace(/^$/gm, " "))}</pre>`;
const BULLET = /^\s*[-*+]\s+/;
const NUMBER = /^\s*\d+[.)]\s+/;
const PICTURE = /!\[[^\]]*\]\(([^)]*)\)/g;
const isTable = (lines: string[]): boolean => lines.length > 1 && (lines[0] as string).includes("|") && /^\s*\|?\s*:?-+:?\s*(\|\s*:?-+:?\s*)*\|?\s*$/.test(lines[1] as string) && (lines[1] as string).includes("|");
/** The rows of a table one below the other, each column as wide as its widest cell. */
function table(lines: string[]): string {
  const rows = lines.filter((_, i) => i !== 1).map((line) => line.trim().replace(/^\||\|$/g, "").split("|").map((cell) => cell.trim()));
  const wide = rows.reduce<number[]>((most, row) => row.map((cell, i) => Math.max(most[i] ?? 0, [...cell].length)).concat(most.slice(row.length)), []);
  const line = (row: string[]): string => wide.map((width, i) => (row[i] ?? "").padEnd(width + (row[i]?.length ?? 0) - [...(row[i] ?? "")].length)).join("  ").trimEnd();
  return [line(rows[0] as string[]), wide.map((width) => "-".repeat(width)).join("  "), ...rows.slice(1).map(line)].join("\n");
}
const outside = (markdown: string): string[] => markdown.replace(/\r\n/g, "\n").split(/^```[^\n]*\n[\s\S]*?^```[^\n]*$/m);
/** What of this text Medium has no form for, and what becomes of it. */
export function losses(markdown: string): string[] {
  const blocks = outside(markdown).flatMap((part) => part.split(/\n\s*\n/).map((block) => block.replace(/^\n+|\s+$/g, "").split("\n")));
  const deep = (lines: string[]): boolean => lines.every((line) => BULLET.test(line) || NUMBER.test(line)) && lines.some((line) => /^(\s{2,}|\t)/.test(line));
  return [
    ...(blocks.some(isTable) ? ["a table becomes lines of code with aligned columns: Medium has no tables"] : []),
    ...(blocks.some(deep) ? ["a list inside a list becomes one flat list: Medium has no nested lists"] : []),
    ...(/!\[[^\]]+\]\(/.test(outside(markdown).join("\n")) ? ["the words in `![...]` are not taken over: write the caption below the picture in the editor"] : []),
  ];
}
export function toHtml(markdown: string, title?: string): string {
  // Medium fetches a picture itself, so it has to be on the web.
  for (const [, address = ""] of outside(markdown).join("\n").matchAll(PICTURE)) if (!/^https?:\/\/[^\s)]+$/.test(address)) usage(`the picture '${address}' has no address on the web`, ["Medium fetches a picture from its `https://` address. One from a file is added in the editor by hand"]);
  const out: string[] = title ? [`<h3>${escape(typed(title))}</h3>`] : [];
  for (const [i, part] of markdown.replace(/\r\n/g, "\n").split(/^```[^\n]*\n([\s\S]*?)^```[^\n]*$/m).entries()) {
    if (i % 2) {
      out.push(code(part.replace(/\n$/, "")));
      continue;
    }
    for (const block of part.split(/\n\s*\n/).map((one) => one.trim()).filter(Boolean)) {
      const lines = block.split("\n");
      const heading = /^(#{1,6})\s+(.+)$/.exec(block);
      // Medium has two sizes of heading: h3 and h4.
      if (heading && lines.length === 1) out.push(`<h${(heading[1] as string).length < 2 ? 3 : 4}>${spans(heading[2] as string)}</h${(heading[1] as string).length < 2 ? 3 : 4}>`);
      else if (/^(?:-{3,}|\*{3,})$/.test(block)) out.push("<hr>");
      else if (isTable(lines)) out.push(code(table(lines)));
      else if (lines.every((line) => BULLET.test(line) || NUMBER.test(line))) {
        const kind = NUMBER.test(lines[0] as string) ? "ol" : "ul";
        out.push(`<${kind}>${lines.map((line) => `<li>${spans(line.replace(BULLET, "").replace(NUMBER, ""))}</li>`).join("")}</${kind}>`);
      }
      else if (lines.every((line) => line.startsWith(">"))) out.push(`<blockquote>${spans(lines.map((line) => line.replace(/^>\s?/, "")).join(" "))}</blockquote>`);
      else out.push(`<p>${lines.map(spans).join("<br>")}</p>`);
    }
  }
  return out.join("");
}
