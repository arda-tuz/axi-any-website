import { dict, str, type Dict } from "axi-site-kit";
import { authorOf } from "./format.ts";
import { isConversation, postIn, timeline, type Conversation, type Entry, type Timeline } from "./timeline.ts";
import { withheld } from "./post.ts";
import { noPost } from "./one-post.ts";
import { pause } from "./pace.ts";

/**
 * The page of a post, taken apart: the posts above it, the post, the author's own continuation below it, the
 * comments with their nested replies.
 */
export interface Place {
  id: string;
  post?: Dict | undefined;
  /** Why X shows no post here. */
  why: string;
}
export interface Comment extends Place {
  /** 1: answers the post itself; 2: answers a comment; and so on. */
  level: number;
  /** The id of the post it answers. */
  answers: string;
}
export interface Talk {
  above: Place[];
  focal?: Place | undefined;
  /** The author's next posts of the same thread. */
  below: Comment[];
  /** Cursor of the rest of that thread. */
  belowMore?: string | undefined;
  comments: Comment[];
  /** Comments whose nested replies go on behind "Show replies": the cursor, by the id of the last reply that is shown. */
  more: Array<{ comment: string; cursor: string }>;
  /** Advertising between the comments. */
  promoted: number;
  /** "Discover more": posts that have nothing to do with this one. */
  elsewhere: number;
  page: Timeline;
}

function place(entry: Entry): Place {
  const holder = dict(entry.content.tweet_results);
  const post = postIn(entry);
  return { id: post ? str(post.rest_id) : str(holder.rest_id) || (/(\d{2,})(?!.*\d{2,})/.exec(entry.id)?.[1] ?? "-"), post, why: post ? "" : withheld(dict(holder.result)) };
}

/** A conversation below a post, top to bottom: each part answers the one above it unless its own data says otherwise. */
export function chain(conversation: Conversation, root: string, startLevel = 1): Comment[] {
  const levels = new Map<string, number>([[root, startLevel - 1]]);
  let before = root;
  return conversation.items.filter((entry) => !entry.promoted).map((entry) => {
    const at = place(entry);
    const answers = str(dict(at.post?.reply_to_results).rest_id) || before;
    const level = (levels.get(answers) ?? levels.get(before) ?? 0) + 1;
    levels.set(at.id, level);
    before = at.id;
    return { ...at, level, answers };
  });
}

export function talk(answer: unknown, focalId: string): Talk {
  const page = timeline(answer);
  const out: Talk = { above: [], below: [], comments: [], more: [], promoted: 0, elsewhere: 0, page };
  let author = "";
  // Only the first page holds the post itself; on the later ones every entry is a comment.
  const first = page.entries.some((entry) => place(entry).id === focalId);
  for (const item of page.all) {
    if (!isConversation(item)) {
      if (item.type !== "TimelineTweet") continue;
      if (item.promoted) {
        out.promoted++;
        continue;
      }
      const here = place(item);
      if (here.id === focalId) {
        out.focal = here;
        author = here.post ? str(authorOf(here.post).rest_id) : "";
      } else if (out.focal || !first) out.comments.push({ ...here, level: 1, answers: focalId });
      else out.above.push(here);
      continue;
    }
    out.promoted += item.items.filter((entry) => entry.promoted).length;
    const rows = chain(item, focalId);
    if (!rows.length) continue;
    // Below the last comments X puts "Discover more", posts from elsewhere, in the same form as a conversation.
    if (item.id.startsWith("tweetdetailrelatedtweets") || (rows[0]?.post && !str(dict(rows[0].post.reply_to_results).rest_id))) {
      out.elsewhere += rows.length;
      continue;
    }
    // "SelfThread" marks the author's own continuation; X also marks the post itself with it.
    const own = author !== "" && item.items.some((entry) => entry.content.display_type === "SelfThread") && rows.every((row) => !row.post || str(authorOf(row.post).rest_id) === author);
    if (own) {
      out.below.push(...rows);
      out.belowMore = item.more ?? out.belowMore;
    } else {
      out.comments.push(...rows);
      if (item.more) out.more.push({ comment: rows.at(-1)?.id ?? "", cursor: item.more });
    }
  }
  return out;
}

/** All comments that the author of a post hid. X shows them on a page of their own; `ask` reads one page of it. */
export async function hiddenComments(ask: (cursor: string | null) => Promise<unknown>, id: string): Promise<{ comments: Comment[]; requests: number }> {
  const comments = new Map<string, Comment>();
  let cursor: string | null = null;
  for (let requests = 1; ; requests++) {
    const answer = dict(await ask(cursor));
    if (!str(dict(dict(answer.tweet_result_by_rest_id).result).__typename)) return noPost(id);
    const { comments: found, page } = talk(answer, id);
    const before = comments.size;
    for (const one of found) if (!comments.has(one.id)) comments.set(one.id, { ...one, answers: str(dict(one.post?.reply_to_results).rest_id) || id });
    if (page.ended || comments.size === before || !page.bottom) return { comments: [...comments.values()], requests };
    cursor = page.bottom;
    await pause();
  }
}
