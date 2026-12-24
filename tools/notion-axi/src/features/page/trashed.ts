import { list, str, type Dict } from "axi-site-kit";
import { treeOf, wordsOf } from "../block/tree.ts";
import { toMarkdown } from "../block/inline.ts";

const MARK: Record<string, string> = { header: "# ", sub_header: "## ", sub_sub_header: "### ", header_4: "#### ", bulleted_list: "- ", numbered_list: "1. ", quote: "> ", callout: "> ", toggle: "- ", page: "page: ", collection_view: "database: ", collection_view_page: "database: " };

/** The official API answers a page in the trash as an empty one; the page still shows what it holds, and so does this: its blocks as lines. */
export async function trashedText(id: string): Promise<string> {
  const { nodes } = await treeOf(id);
  const line = (type: string, block: Dict, text: string): string => {
    if (type === "to_do") return `- [${str(list(list((block.properties as Dict | undefined)?.checked)[0])[0]) === "Yes" ? "x" : " "}] ${text}`;
    if (type === "divider") return "---";
    if (type === "equation") return `$$\n${text}\n$$`;
    if (type === "code") return `\`\`\`\n${text}\n\`\`\``;
    return text ? `${MARK[type] ?? ""}${text}` : "";
  };
  return nodes.map((node) => ({ depth: node.depth, text: line(str(node.block.type), node.block, wordsOf(node, toMarkdown)) })).filter((one) => one.text).map((one) => one.text.replace(/^/gm, "\t".repeat(one.depth - 1))).join("\n");
}
