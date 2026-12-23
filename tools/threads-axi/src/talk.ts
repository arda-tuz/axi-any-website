import { dict, flagString, num, type Dict, type FlagSpec, type Parsed } from "axi-site-kit";
import { ask } from "./api.ts";
import { idOf, info, nodes, postRow, type Row } from "./format.ts";

/** What stands below a post: the author's own next posts, and the replies as short conversations. */

export const ORDER: FlagSpec = { name: "order", type: "string", value: "<order>", desc: "top (default) or recent", choices: ["top", "recent"] };
export const orderOf = (parsed: Parsed): "TOP" | "RECENT" => (flagString(parsed, "order") === "recent" ? "RECENT" : "TOP");

export async function below(id: string, order: "TOP" | "RECENT", first = 20): Promise<{ own: Dict[]; pinned: unknown; replies: Dict; unavailable: boolean }> {
  const about = info(dict((await ask("post-below", { postID: id, first, sortOrder: order })).media));
  return { own: nodes(dict(about.self_thread).posts), pinned: about.pinned_replies, replies: dict(about.direct_replies), unavailable: Boolean(about.has_unavailable_replies) };
}

/**
 * The rows of one connection of replies. Each entry is a reply with what Threads shows below it, and `reply_level` says how
 * deep each post stands: a post answers the nearest one before it that stands one level higher. Two posts of one level
 * answer the same post.
 */
export function replyRows(connection: unknown, full: boolean, note = ""): Row[] {
  return nodes(connection).flatMap((entry) => {
    const posts = nodes(entry.posts);
    const covered = new Set(nodes(entry.post_ids).filter((one) => dict(info(one).reply_cover_hush_info).is_post_covered).map((one) => String(one.pk)));
    const depth = (post?: Dict): number => num(info(post ?? {}).reply_level);
    return posts.map((post, i) => {
      const parent = posts.slice(0, i).findLast((one) => depth(one) < depth(post));
      const row = postRow(post, full);
      const more = [note, covered.has(String(post.pk)) ? "hidden behind a cover" : "", row.note === "-" ? "" : String(row.note)].filter(Boolean).join(", ");
      return { ...row, level: depth(post) - depth(posts[0]) + 1, answers: parent ? idOf(parent) : "post", note: more || "-" };
    });
  });
}
export const REPLY_COLUMNS = ["level", "answers", "by", "at", "text", "has", "replies", "likes", "you", "note"];
