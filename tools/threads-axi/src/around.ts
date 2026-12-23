import { dict, dicts, moves, num, type Action, type Dict, type Output } from "axi-site-kit";
import { at, BIN, idOf, info, mediaOf, pollOf, quoted } from "./format.ts";
import { tabRow } from "./listing.ts";

/** What stands beside a post or a person on the page, and what can be done with a post: its buttons and its menu, as commands. */

export const postTabs = (id: string, current: "Post" | "Thread" | "Replies" | "Likes" | "Reposts" | "Quotes" | ""): string =>
  tabRow(current, [["Post", `post view ${id}`], ["Thread", `post thread ${id}`], ["Replies", `comments list ${id}`], ["Likes", `post likers ${id}`], ["Reposts", `post reposters ${id}`], ["Quotes", `post quotes ${id}`]]);

export const personTabs = (name: string, current: "Profile" | "Threads" | "Replies" | "Media" | "Reposts" | "Followers" | "Following" | ""): string =>
  tabRow(current, [["Profile", `people view @${name}`], ["Threads", `people posts @${name}`], ["Replies", `people replies @${name}`], ["Media", `people media @${name}`], ["Reposts", `people reposts @${name}`], ["Followers", `people followers @${name}`], ["Following", `people following @${name}`]]);

export const homeTabs = (current: string): string => tabRow(current, [["For you", "feed list"], ["Following", "feed list following"], ["Your own feeds", "feeds mine"], ["Communities", "communities mine"], ["Search", 'search posts "<words>"'], ["Activity", "notifications list"], ["Messages", "messages list"], ["Saved", "saved list"], ["Liked", "react likes"]]);

/** `actions`, and what Threads does not let the account do with this post, with why. */
export function postMoves(post: Dict, own: boolean, archived = false): Output {
  const id = idOf(post);
  const share = dict(info(post).share_info);
  const poll = pollOf(post);
  const quote = quoted(post);
  const either = (on: unknown, undo: [action: string, command: string], act: [action: string, command: string]): Action => {
    const [action, command] = on ? undo : act;
    return { action, command: `${BIN} ${command} ${id}` };
  };
  const files = [...mediaOf(post), ...(quote ? mediaOf(quote) : [])];
  const seconds = files.reduce((sum, one) => sum + one.seconds, 0);
  // Listening to a video takes this computer up to as long as the video is, which has to be known before.
  const looks: Action[] = files.length ? [{ action: seconds ? `look at the pictures and videos, and read what is said (${seconds} s of video: up to as long; with --no-speech some seconds)` : "look at the pictures", command: `${BIN} post look ${id}` }, { action: "save the files", command: `${BIN} post download ${id} --out <folder>` }] : [];
  const canRepost = share.can_repost !== false || share.is_reposted_by_viewer;
  if (archived)
    return moves([
      { action: "bring it back from the archive", command: `${BIN} manage unarchive ${id}` },
      ...looks,
      { action: "delete", command: `${BIN} write delete ${id}` },
    ], ["everything else: Threads does nothing with a post in the archive"]);
  const actions: Action[] = [
    ...(info(post).can_reply === false ? [] : [{ action: "reply", command: `${BIN} write comment ${id} --text "<text>"` }]),
    either(post.has_liked, ["take your like back", "react unlike"], ["like", "react like"]),
    ...(canRepost ? [either(share.is_reposted_by_viewer, ["undo your repost", "react unrepost"], ["repost", "react repost"])] : []),
    ...(share.can_quote_post === false ? [] : [{ action: "quote", command: `${BIN} write quote ${id} --text "<text>"` }]),
    either(post.has_viewer_saved, ["take it out of the saved posts", "saved remove"], ["save", "saved add"]),
    ...(poll?.viewer_can_vote && !poll.finished ? [{ action: "vote", command: `${BIN} react vote ${id} --option <1-${dicts(poll.tallies).length}>` }] : []),
    ...looks,
    ...(num(info(post).direct_reply_count) ? [{ action: "read all replies", command: `${BIN} comments list ${id} --all` }] : []),
    ...(quote ? [{ action: "open the quoted post", command: `${BIN} post view ${idOf(quote)}` }] : []),
    { action: "open the author", command: `${BIN} people view ${at(dict(post.user))}` },
    ...(own
      ? [
          either(dict(info(post).pinned_post_info).is_pinned_to_profile, ["unpin it from your profile", "manage unpin"], ["pin it to your profile", "manage pin"]),
          either(post.like_and_view_counts_disabled, ["show its counts again", "manage show-likes"], ["hide its like and share counts", "manage hide-likes"]),
          ...(info(post).is_reply ? [] : [{ action: "choose who can reply, and whether replies wait for your yes", command: `${BIN} manage options ${id} --who <everyone|followers|following|mentioned> --approval <on|off>` }]),
          ...(info(post).is_reply_approval_enabled ? [{ action: "read the replies that wait for your yes", command: `${BIN} manage pending ${id}` }] : []),
          { action: "archive", command: `${BIN} manage archive ${id}` },
          { action: "edit, in the first 15 minutes", command: `${BIN} write edit ${id} --text "<text>"` },
          { action: "delete", command: `${BIN} write delete ${id}` },
        ]
      : [{ action: "see less like this", command: `${BIN} feed not-interested ${id}` }]),
  ];
  return moves(actions, [info(post).can_reply === false ? "reply: the author lets only some people" : "", canRepost ? "" : "repost: Threads does not allow it for this post", share.can_quote_post === false ? "quote: Threads does not allow it for this post" : ""].filter(Boolean));
}
