import { dict, dicts, isDict, str, type Dict } from "axi-site-kit";

/**
 * Every list of X is a "timeline": instructions that add entries, each entry a post, a person, a
 * notification, a conversation (a reply with its nested replies) or a cursor. This reads all of
 * them the same way, wherever in the answer the timeline sits.
 */
export interface Entry {
  id: string;
  /** `TimelineTweet`, `TimelineUser`, `TimelineNotification`, `TimelineLabel`, ... */
  type: string;
  /** The entry's `itemContent`. */
  content: Dict;
  /** Advertising: X mixes it into every list. */
  promoted: boolean;
  /** X's sort key. It holds a time: of the bookmark (`savedAt`), of the notification (milliseconds). Empty inside a conversation. */
  sort: string;
  /** X's own name for what the entry tells: `users_liked_your_tweet`. */
  kind: string;
  /** On top whatever its time. X repeats it on every page. */
  pinned: boolean;
}

export interface Conversation {
  id: string;
  items: Entry[];
  /** Cursor of the nested replies that are not in the answer. */
  more?: string | undefined;
}

export interface Timeline {
  /** Plain entries, in the order of the site. */
  entries: Entry[];
  /** Conversations below a post, in the order of the site. */
  conversations: Conversation[];
  /** Entries and conversations together, in the order of the site. */
  all: Array<Entry | Conversation>;
  top?: string | undefined;
  bottom?: string | undefined;
  /** "Show probable spam" below the replies. */
  hidden?: string | undefined;
  /** X says that nothing follows below. Not every list says it; `walk` also ends at a page that brings nothing new. */
  ended: boolean;
  /** Something stands here, X names no place below it, and it does not say that the list ends: nobody knows whether more follows. */
  open: boolean;
  /** The other instructions (pinned entry, alert, unread marks), by type. */
  other: Dict[];
}

function instructions(value: unknown, depth = 0): Dict[] | undefined {
  if (!isDict(value) || depth > 10) return undefined;
  if (Array.isArray(value.instructions)) return dicts(value.instructions);
  for (const inner of Object.values(value)) {
    const found = instructions(inner, depth + 1);
    if (found) return found;
  }
  return undefined;
}

const toEntry = (id: string, content: Dict, around: Dict = {}, pinned = false): Entry => ({
  id,
  type: str(content.__typename),
  content,
  promoted: id.includes("promoted") || isDict(content.promotedMetadata),
  sort: str(around.sort_index),
  kind: str(dict(dict(around.content).client_event_info).element),
  pinned,
});
export const isConversation = (item: Entry | Conversation): item is Conversation => "items" in item;

export function timeline(answer: unknown): Timeline {
  const out: Timeline = { entries: [], conversations: [], all: [], ended: false, open: false, other: [] };
  const cursor = (content: Dict): void => {
    const value = str(content.value);
    if (content.cursor_type === "Top") out.top = value;
    else if (content.cursor_type === "Bottom") out.bottom = value;
    else if (String(content.cursor_type).startsWith("ShowMoreThreads")) out.hidden = value;
  };
  const group = (id: string, parts: Dict[]): void => {
    const conversation: Conversation = { id, items: [] };
    for (const part of parts) {
      const item = dict(dict(part.item).itemContent);
      if (item.__typename === "TimelineTimelineCursor") conversation.more = str(item.value);
      else conversation.items.push(toEntry(str(part.entry_id), item));
    }
    out.conversations.push(conversation);
    out.all.push(conversation);
  };
  for (const instruction of instructions(answer) ?? []) {
    if (instruction.__typename === "TimelineTerminateTimeline") {
      if (instruction.direction !== "Top") out.ended = true;
      continue;
    }
    // The later pages of a grid, and the nested replies behind a cursor, extend a group that an earlier page began.
    if (instruction.__typename === "TimelineAddToModule") {
      group(str(instruction.module_entry_id), dicts(instruction.module_items));
      continue;
    }
    const pinned = instruction.__typename === "TimelinePinEntry";
    // One entry or many: X's search sends the cursors of every page but the first in `TimelineReplaceEntry`, which holds one.
    const added = isDict(instruction.entry) ? [instruction.entry] : dicts(instruction.entries);
    if (!added.length) out.other.push(instruction);
    for (const entry of added) {
      const id = str(entry.entry_id);
      const content = dict(entry.content);
      if (content.__typename === "TimelineTimelineCursor") cursor(content);
      else if (Array.isArray(content.items)) {
        group(id, dicts(content.items));
      } else {
        const item = dict(content.itemContent);
        if (item.__typename === "TimelineTimelineCursor") cursor(item);
        else {
          const plain = toEntry(id, item, entry, pinned);
          out.entries.push(plain);
          out.all.push(plain);
        }
      }
    }
  }
  // The lists of followers carry X's end mark on every page. Their cursor, `<place>|<time>`, tells: the place is 0 below the last row.
  const place = /^(\d+)\|\d+$/.exec(out.bottom ?? "")?.[1];
  if (place !== undefined) out.ended = place === "0";
  out.open = out.all.length > 0 && !out.ended && !out.bottom && !out.hidden;
  return out;
}

/** The post inside an entry, or undefined when X withholds it. */
export const postIn = (entry: Entry): Dict | undefined => unwrapPost(dict(entry.content.tweet_results).result);
/** A post with limited visibility comes wrapped; a deleted or withheld one has no `rest_id`. */
export function unwrapPost(result: unknown): Dict | undefined {
  const outer = dict(result);
  const post = outer.__typename === "TweetWithVisibilityResults" ? dict(outer.tweet) : outer;
  return typeof post.rest_id === "string" && isDict(post.details) ? post : undefined;
}

/** Every entry of a page in the order of the site, those inside conversations too, each with the group it belongs to. */
export const entriesIn = (page: Timeline): Array<{ entry: Entry; group: string }> => page.all.flatMap((item) => (isConversation(item) ? item.items : [item]).map((entry) => ({ entry, group: item.id })));
export const promotedIn = (page: Timeline): number => entriesIn(page).filter(({ entry }) => entry.promoted).length;

export interface Place {
  id: string;
  /** Absent when X names the post but does not show it. */
  post?: Dict | undefined;
  /** Rows of one group belong together: a reply and the post it answers. */
  group: string;
  entry: Entry;
}
/**
 * The posts of a page in the order of the site, advertising left out. A list mixes plain posts with small conversations
 * (the post that was answered, then the new reply); both belong to it. A post that X names but does not show keeps its place.
 */
export function postsIn(page: Timeline): Place[] {
  return entriesIn(page).flatMap(({ entry, group }) => {
    if (entry.type !== "TimelineTweet" || entry.promoted) return [];
    const post = postIn(entry);
    const id = post ? str(post.rest_id) : str(dict(entry.content.tweet_results).rest_id) || (/(\d{5,})$/.exec(entry.id)?.[1] ?? "");
    // A grid of pictures is one group of X's too, but its posts have nothing to do with each other.
    return id ? [{ id, post, entry, group: group.includes("grid") ? id : group }] : [];
  });
}

/** X sorts bookmarks by a number that holds the time of saving, in milliseconds above its lowest 20 bits. */
export const savedAt = (entry: Entry): number => (/^\d{15,}$/.test(entry.sort) ? Number(BigInt(entry.sort) >> 20n) : 0);
