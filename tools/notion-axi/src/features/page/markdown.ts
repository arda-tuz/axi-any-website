import { fail, preview } from "axi-site-kit";

export interface Heading {
  level: number;
  text: string;
  /** Line numbers in the content: where it stands, and where the next heading of its level or above begins. */
  from: number;
  to: number;
}

/** The headings of a page's markdown. A `#` inside a code block is code. */
export function headings(markdown: string): Heading[] {
  const lines = markdown.split("\n");
  const all: Heading[] = [];
  let fence = "";
  lines.forEach((line, i) => {
    const mark = /^\s*(`{3,}|~{3,})/.exec(line)?.[1];
    if (mark && (!fence || line.trim().startsWith(fence))) fence = fence ? "" : mark;
    if (fence || mark) return;
    const found = /^\s*(#{1,6})\s+(.*)$/.exec(line);
    if (found) all.push({ level: (found[1] as string).length, text: (found[2] as string).replace(/\s*\{[^{}]*=[^{}]*\}\s*$/, ""), from: i, to: lines.length });
  });
  all.forEach((one, i) => (one.to = all.slice(i + 1).find((other) => other.level <= one.level)?.from ?? lines.length));
  return all;
}

/** Dotted and dotless i are one letter here: a reader types what is at hand. */
const bare = (text: string): string => text.replace(/<\/?[a-z][^<>]*>|[*_`~\\]/g, "").replace(/\s+/g, " ").trim().toLowerCase().replace(/ı|i\u0307/g, "i");

/** The part below a heading, down to the next one of its level. Every heading of that name is given: which one was meant is the reader's to say. */
export function sectionOf(markdown: string, name: string): { text: string; found: number } {
  const all = headings(markdown);
  const wanted = bare(name.replace(/^#+\s*/, ""));
  const same = all.filter((one) => bare(one.text) === wanted);
  const hits = same.length ? same : all.filter((one) => bare(one.text).includes(wanted));
  if (!hits.length) fail("NOT_FOUND", `the page has no heading '${name}'`, all.length ? all.slice(0, 40).map((one) => `${"#".repeat(one.level)} ${preview(one.text, 90)}`) : ["It has no headings at all"]);
  const lines = markdown.split("\n");
  return { text: hits.map((one) => lines.slice(one.from, one.to).join("\n").trim()).join("\n\n"), found: hits.length };
}

export const outline = (markdown: string): string[] => headings(markdown).map((one) => `${"  ".repeat(one.level - 1)}${"#".repeat(one.level)} ${one.text}`);

/** Cut at the end of a line, so that no word and no tag is torn. */
export function cutAt(text: string, max: number): string {
  if (text.length <= max) return text;
  const end = text.lastIndexOf("\n", max);
  return text.slice(0, end > max / 2 ? end : max);
}

const letters = (text: string): string => text.replace(/<br\s*\/?>/g, " ").replace(/<\/?[a-z][^<>]*>|\{[^{}\n]*="[^{}\n]*\}/g, " ").replace(/\\(.)/g, "$1").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();

/** Does the page hold these words? Notion writes markdown back in a form of its own (`*` becomes `-`), so only words are compared. */
export const holds = (markdown: string, text: string): boolean => !letters(text) || ` ${letters(markdown)} `.includes(` ${letters(text)} `);

/** The lines around a piece of text, to show what a change made. */
export function around(markdown: string, text: string): string {
  const first = text.trim().split("\n")[0]?.trim() ?? "";
  const line = first && markdown.split("\n").find((one) => one.includes(first));
  return preview((line || first).trim(), 160);
}
