import { at, list, str, type Dict } from "axi-site-kit";
import { short } from "../../ids.ts";
import { plain, record, recordsOf, time } from "../../records.ts";
import { users } from "../../props.ts";
import { toMarkdown } from "../block/inline.ts";
import { wordsOf, type Tree } from "../block/tree.ts";

export interface Said {
  id: string;
  who: string;
  when: string;
  text: string;
  record: Dict;
  reactions: string;
  /** The comment it answers, on a page where each thread has answers of its own. */
  answers: string;
  files: string;
}

export interface Thread {
  id: string;
  /** What it stands on: the quoted words, the text of the block, or the page. */
  on: string;
  block: string;
  resolved: boolean;
  suggestion: boolean;
  comments: Said[];
  record: Dict;
}

/** The threads that came along with a page, in the order of the page: those of the page itself first. */
export async function threadsOf(tree: Tree): Promise<Thread[]> {
  const { map, root, nodes } = tree;
  const order = [str(root.id), ...nodes.map((node) => node.id)];
  const people = new Map(recordsOf(map, "notion_user").map((one) => [str(one.id), str(one.name)]));
  const raw = recordsOf(map, "discussion").filter((one) => order.includes(str(one.parent_id)));
  const said = raw.map((one) => list(one.comments).map((id) => record(map, "comment", str(id))).filter((comment): comment is Dict => comment !== undefined && comment.alive !== false));
  // A connection or a person who is no member any more has no record here: one kept list names them.
  if (said.flat().some((comment) => !people.get(str(comment.created_by_id)))) for (const one of await users().catch(() => [])) if (!people.get(one.id)) people.set(one.id, one.name);
  return raw
    .map((one, i): Thread => {
      const node = nodes.find((each) => each.id === one.parent_id);
      const suggestion = one.type === "suggestion";
      return {
        id: str(one.id),
        on: !suggestion && list(one.context).length ? `"${toMarkdown(one.context)}"` : node ? `block: ${wordsOf(node) || str(node.block.type)}` : str(root.type) === "page" ? "the page" : `block: ${wordsOf({ block: root, parent: {} })}`,
        block: str(one.parent_id),
        resolved: one.resolved === true,
        suggestion,
        record: one,
        comments: (said[i] as Dict[]).map((comment) => ({
          id: str(comment.id),
          who: people.get(str(comment.created_by_id)) || (comment.created_by_table === "bot" ? "a connection" : short(str(comment.created_by_id))),
          when: time(comment.created_time),
          text: toMarkdown(comment.text),
          record: comment,
          reactions: list(comment.reactions).map((id) => record(map, "reaction", str(id))).filter((each): each is Dict => each !== undefined && list(each.actors).length > 0).map((each) => `${str(each.icon)} ${list(each.actors).length}`).join(", "),
          answers: comment.reply_to_id ? short(str(comment.reply_to_id)) : "",
          files: list(comment.content).map((id) => record(map, "block", str(id))).map((block) => plain(at(block, "properties.title")) || plain(at(block, "properties.source")).split(":").pop() || "a file").map((name, i) => `${name} (${short(str(list(comment.content)[i]))})`).join(", "),
        })),
      };
    })
    .filter((one) => one.comments.length > 0)
    .sort((a, b) => order.indexOf(a.block) - order.indexOf(b.block));
}
