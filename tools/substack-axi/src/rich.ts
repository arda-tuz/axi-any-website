import { dict, dicts, isDict, str, type Dict } from "axi-site-kit";

/** Substack keeps the text of a note as a tree (`body_json`). Here it becomes text, and text becomes such a tree. */

const marked = (text: string, marks: Dict[]): string => {
  let out = text;
  for (const mark of marks) {
    const href = str(dict(mark.attrs).href);
    if (mark.type === "link" && href) out = out.trim() === href || !out.trim() ? href : `[${out}](${href})`;
    else if (mark.type === "bold" || mark.type === "strong") out = `**${out}**`;
    else if (mark.type === "italic" || mark.type === "em") out = `*${out}*`;
    else if (mark.type === "code") out = `\`${out}\``;
    else if (mark.type === "strike") out = `~~${out}~~`;
  }
  return out;
};

const inline = (nodes: Dict[]): string =>
  nodes
    .map((node) => {
      if (node.type === "text") return marked(str(node.text), dicts(node.marks));
      if (/^hard_?break$/i.test(str(node.type))) return "\n";
      const attrs = dict(node.attrs);
      if (node.type === "substack_mention") return `@${str(attrs.label)}${attrs.mentionType === "pub" && str(attrs.url) ? ` (${str(attrs.url)})` : ""}`;
      return node.content ? inline(dicts(node.content)) : str(attrs.label) || str(attrs.text) || str(attrs.src);
    })
    .join("");

function blocks(nodes: Dict[], indent = ""): string[] {
  return nodes.flatMap((node, i) => {
    const content = dicts(node.content);
    const type = str(node.type).replace(/_/g, "").toLowerCase();
    if (type === "bulletlist" || type === "orderedlist") return [content.map((item, n) => `${indent}${type === "bulletlist" ? "-" : `${n + 1}.`} ${blocks(dicts(item.content), `${indent}  `).join("\n").trimStart()}`).join("\n")];
    if (type === "blockquote") return [blocks(content).join("\n\n").replace(/^/gm, "> ")];
    if (type === "heading") return [`${"#".repeat(Number(dict(node.attrs).level) || 2)} ${inline(content)}`];
    if (type === "codeblock") return [`\`\`\`\n${inline(content)}\n\`\`\``];
    if (type === "horizontalrule") return ["---"];
    if (type === "paragraph") return [indent && i > 0 ? `${indent}${inline(content)}` : inline(content)];
    return content.some((child) => child.type === "paragraph") ? blocks(content, indent) : [inline([node])];
  });
}

/** The text of a note, comment or message: its tree when there is one, else the plain text Substack gives beside it. */
export function bodyText(comment: Dict): string {
  const tree = comment.body_json;
  const plain = str(comment.body);
  if (!isDict(tree)) return plain;
  return blocks(dicts(tree.content)).join("\n\n").replace(/\n{3,}/g, "\n\n").trim() || plain;
}

/**
 * One line of what a person types, as the composer keeps it: bare addresses as links, `**bold**`, `*italic*`. Substack puts the
 * address in the place of the words of a link, so `[words](address)` goes out as `words (address)`: nothing is lost.
 */
function pieces(line: string): Dict[] {
  const out: Dict[] = [];
  const add = (text: string, mark?: Dict): void => {
    if (text) out.push({ type: "text", ...(mark ? { marks: [mark] } : {}), text });
  };
  const link = (href: string): Dict => ({ type: "link", attrs: { href, target: "_blank", rel: "noopener noreferrer nofollow", class: "note-link" } });
  let at = 0;
  for (const match of line.matchAll(/\[([^\]\n]+)\]\((https?:\/\/[^\s)]+)\)|\*\*([^*\n]+)\*\*|\*([^*\s][^*\n]*)\*|https?:\/\/[^\s<>")]+[^\s<>").,;:!?]/g)) {
    add(line.slice(at, match.index));
    const [whole, words, href, bold, italic] = match;
    if (href && words !== href) {
      add(`${words as string} (`);
      add(href, link(href));
      add(")");
    } else if (href) add(href, link(href));
    else if (bold) add(bold, { type: "bold" });
    else if (italic) add(italic, { type: "italic" });
    else add(whole, link(whole));
    at = match.index + whole.length;
  }
  add(line.slice(at));
  return out;
}

/** Text as the page's composer sends it: every line a paragraph, an empty line between two paragraphs is their gap. */
export function treeOf(text: string): Dict {
  const paragraphs = text.replace(/\r\n?/g, "\n").trim().split(/\n{2,}/);
  return {
    type: "doc",
    attrs: { schemaVersion: "v1", title: null },
    content: paragraphs.flatMap((paragraph) => paragraph.split("\n")).map((line) => ({ type: "paragraph", ...(line ? { content: pieces(line) } : {}) })),
  };
}
