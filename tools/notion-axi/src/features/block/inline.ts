import { at, dict, list, str, type Dict } from "axi-site-kit";
import { plain } from "../../records.ts";

/** Text inside one block: from Markdown to the two forms Notion stores it in, and back. */

interface Piece {
  text: string;
  /** Marks as the page's database writes them: `["b"]`, `["a", "<address>"]`. */
  marks: unknown[][];
}

const MARKS: Array<[RegExp, (found: RegExpExecArray) => { inner: string; mark: unknown[]; whole?: boolean }]> = [
  [/^`([^`]+)`/, (found) => ({ inner: found[1] as string, mark: ["c"], whole: true })],
  [/^\*\*(?=\S)([\s\S]*?\S)\*\*(?!\*)/, (found) => ({ inner: found[1] as string, mark: ["b"] })],
  [/^~~(?=\S)([\s\S]*?\S)~~/, (found) => ({ inner: found[1] as string, mark: ["s"] })],
  [/^\*(?=[^\s*])([^*]*[^\s*])\*(?!\*)/, (found) => ({ inner: found[1] as string, mark: ["i"] })],
  [/^_(?=[^\s_])([^_]*[^\s_])_(?!\w)/, (found) => ({ inner: found[1] as string, mark: ["i"] })],
  [/^\[([^\]]+)\]\(((?:https?:|mailto:|\/)[^\s)]+)\)/, (found) => ({ inner: found[1] as string, mark: ["a", found[2]] })],
];

function pieces(source: string, marks: unknown[][] = []): Piece[] {
  const out: Piece[] = [];
  let text = "";
  const flush = (): void => void (text && out.push({ text, marks }), (text = ""));
  for (let i = 0; i < source.length; ) {
    const rest = source.slice(i);
    const escaped = /^\\([\\`*_~[\]<>$^|{}])/.exec(rest);
    if (escaped) {
      text += escaped[1];
      i += 2;
      continue;
    }
    // An underscore inside a word is part of the word (`snake_case`).
    const hit = rest[0] === "_" && /\w/.test(source[i - 1] ?? "") ? undefined : MARKS.map(([form, read]) => ({ found: form.exec(rest), read })).find((one) => one.found);
    if (!hit?.found) {
      text += source[i++];
      continue;
    }
    flush();
    const { inner, mark, whole } = hit.read(hit.found);
    if (whole) out.push({ text: inner, marks: [...marks, mark] });
    else out.push(...pieces(inner, [...marks, mark]));
    i += hit.found[0].length;
  }
  flush();
  return out;
}

/** Markdown of one block as the page's database holds it. */
export const toRich = (markdown: string): unknown[] => pieces(markdown).map(({ text, marks }) => (marks.length ? [text, marks] : [text]));

const STYLE: Record<string, string> = { b: "bold", i: "italic", s: "strikethrough", c: "code" };

/** Markdown of one block as the official API takes it: at most 2000 characters in a piece. */
export const toOfficial = (markdown: string): Dict[] =>
  pieces(markdown).flatMap(({ text, marks }) => {
    const address = marks.find((mark) => mark[0] === "a")?.[1];
    const annotations = Object.fromEntries(marks.flatMap((mark) => (STYLE[str(mark[0])] ? [[STYLE[str(mark[0])], true]] : [])));
    return (text.match(/[\s\S]{1,2000}/g) ?? []).map((content) => ({ type: "text", text: { content, ...(address ? { link: { url: address } } : {}) }, ...(Object.keys(annotations).length ? { annotations } : {}) }));
  });

/** A rich text of the page's database as Markdown. What a suggestion adds stands in {+ +}, what it takes out in [- -]. */
export function toMarkdown(rich: unknown): string {
  return list(rich)
    .map((piece) => {
      const [, marks] = list(piece);
      let text = plain([piece]);
      for (const mark of list(marks).map(list)) {
        const [kind, value] = mark;
        if (kind === "c") text = `\`${text}\``;
        else if (kind === "b") text = `**${text}**`;
        else if (kind === "i") text = `*${text}*`;
        else if (kind === "s") text = `~~${text}~~`;
        else if (kind === "a") text = `[${text}](${str(value)})`;
        else if (kind === "si") text = `{+${text}+}`;
        else if (kind === "sr") text = `[-${text}-]`;
      }
      return text;
    })
    .join("")
    .replace(/\+\}\{\+|-\]\[-/g, "");
}

/** The kinds of blocks: the name of the official API for each type of the page's database. */
export const KINDS: Record<string, string> = {
  text: "paragraph",
  header: "heading_1",
  sub_header: "heading_2",
  sub_sub_header: "heading_3",
  header_4: "heading_4",
  bulleted_list: "bulleted_list_item",
  numbered_list: "numbered_list_item",
  transclusion_container: "synced_block",
  transclusion_reference: "synced_copy",
  collection_view: "child_database",
  collection_view_page: "child_database",
  page: "child_page",
  alias: "link_to_page",
};

const NICK: Record<string, string> = { p: "text", h1: "header", h2: "sub_header", h3: "sub_sub_header", h4: "header_4", heading: "header", bullet: "bulleted_list", bulleted: "bulleted_list", numbered: "numbered_list", todo: "to_do", checkbox: "to_do", task: "to_do", picture: "image", database: "collection_view", subpage: "page", synced: "transclusion_container" };

export const kindOf = (type: unknown): string => KINDS[str(type)] ?? str(type);

/** A kind as somebody types it (`heading_2`, `h2`, `sub_header`, `todo`), as the page's database calls it. */
export function typeOf(given: string): string {
  const name = given.trim().toLowerCase().replace(/[\s-]+/g, "_");
  return NICK[name] ?? Object.entries(KINDS).find(([, kind]) => kind === name)?.[0] ?? name;
}

const COLORS = ["default", "gray", "brown", "orange", "yellow", "green", "blue", "purple", "pink", "red"];
export const COLOR_HELP = `${COLORS.join(", ")}; with \`_background\` behind the name for the background`;

/** The page writes green as `teal`. */
export function colorIn(given: string): string | undefined {
  const [, name = "", back] = /^(\w+?)([_ -]?(?:background|bg))?$/.exec(given.trim().toLowerCase()) ?? [];
  if (!COLORS.includes(name) && name !== "teal") return undefined;
  return `${name === "green" ? "teal" : name}${back ? "_background" : ""}`;
}
export const colorOut = (stored: unknown): string => str(stored).replace(/^teal/, "green");

const simple = /[<$^{}|]|!\[|\\$/;

/**
 * Markdown as blocks of the official API, which takes them at any place and answers with their ids. Only what is certain to come out the
 * way Notion reads it: undefined for anything else (tables, tags, nesting), which Notion's own reader then gets.
 */
export function simpleBlocks(markdown: string): Dict[] | undefined {
  const lines = markdown.replace(/\r\n/g, "\n").trimEnd().split("\n");
  const out: Dict[] = [];
  const block = (type: string, text: string, more: Dict = {}): void => void out.push({ type, [type]: { rich_text: toOfficial(text), ...more } });
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i] as string;
    const fence = /^```([\w+#-]*)$/.exec(line);
    if (fence) {
      const end = lines.indexOf("```", i + 1);
      // A language the official API has no name for is refused there, while Notion's reader finds the nearest.
      if (end < 0 || (fence[1] && !/^(bash|css|diff|docker|go|html|java|javascript|json|kotlin|latex|markdown|mermaid|php|python|ruby|rust|sql|swift|typescript|xml|yaml)$/.test(fence[1]))) return undefined;
      const code = lines.slice(i + 1, end).join("\n");
      out.push({ type: "code", code: { language: fence[1] || "plain text", rich_text: (code.match(/[\s\S]{1,2000}/g) ?? []).map((content) => ({ type: "text", text: { content } })) } });
      i = end;
      continue;
    }
    if (!line.trim()) continue;
    if (/^\s/.test(line) || simple.test(line)) return undefined;
    if (/^---+$/.test(line)) {
      out.push({ type: "divider", divider: {} });
      continue;
    }
    const todo = /^[-*] \[([ xX])\] (.*)$/.exec(line);
    const head = /^(#{1,4}) (.*)$/.exec(line);
    const bullet = /^[-*+] (.*)$/.exec(line);
    const number = /^\d+[.)] (.*)$/.exec(line);
    const quote = /^> (.*)$/.exec(line);
    if (todo) block("to_do", todo[2] as string, { checked: todo[1] !== " " });
    else if (head) block(`heading_${(head[1] as string).length}`, head[2] as string);
    else if (bullet) block("bulleted_list_item", bullet[1] as string);
    else if (number) block("numbered_list_item", number[1] as string);
    else if (quote) {
      if (/^>/.test(lines[i + 1] ?? "")) return undefined;
      block("quote", quote[1] as string);
    } else if (/^[>#]/.test(line)) return undefined;
    else block("paragraph", line);
  }
  return out.length && out.length <= 100 ? out : undefined;
}

/** What a block shows besides its text, in few words. */
export function noteOf(block: Dict, children: Dict[] = []): string {
  const format = dict(block.format);
  const type = str(block.type);
  const said: string[] = [];
  if (type === "to_do") said.push(at(list(list(at(block, "properties.checked"))[0]), "0") === "Yes" ? "done" : "open");
  if (type === "code") said.push(plain(at(block, "properties.language")) || "plain text");
  if (type === "callout" && format.page_icon) said.push(str(format.page_icon));
  if (type === "table") said.push(`${children.length} rows x ${list(format.table_block_column_order).length} columns${format.table_block_column_header ? ", header row" : ""}${format.table_block_row_header ? ", header column" : ""}`);
  if (type === "column" && format.column_ratio) said.push(`width ${Math.round(Number(format.column_ratio) * 100)}%`);
  if (/header/.test(type) && format.toggleable) said.push("toggle");
  if (type === "transclusion_reference") said.push(`copy of ${str(at(format, "transclusion_reference_pointer.id")).replace(/-/g, "")}`);
  if (type === "bookmark") said.push(plain(at(block, "properties.link")));
  const source = plain(at(block, "properties.source"));
  if (source) said.push(source.startsWith("attachment:") ? source.split(":").slice(2).join(":") : source);
  if (plain(at(block, "properties.size"))) said.push(plain(at(block, "properties.size")));
  if (format.block_color) said.push(colorOut(format.block_color));
  return said.filter(Boolean).join(", ");
}

/** The words of a block: its text, a table row with ` | ` between the cells, the caption or name of a file. */
export function textOf(block: Dict, order: string[] = [], read: (rich: unknown) => string = plain): string {
  const properties = dict(block.properties);
  if (block.type === "table_row") return (order.length ? order : Object.keys(properties)).map((column) => read(properties[column])).join(" | ");
  return read(properties.title) || read(properties.caption) || read(properties.description);
}
