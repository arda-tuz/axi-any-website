import { dict, dicts, isDict, num, str, type Dict } from "axi-site-kit";
import { short, type Row } from "./format.ts";
import { all, first, said } from "./items.ts";

/**
 * Comments. The answer draws them as a list of keys, and holds what they say apart, as entities under these keys.
 */
export interface Comment {
  id: string;
  /** Of a thread: how many answers it has. */
  replies: number;
  more: string | undefined;
  said: Dict;
  state: Dict;
  acts: Dict;
  pinned: string;
}
export interface Talk {
  comments: Comment[];
  next: string | undefined;
  /** YouTube's own number, on the first part only. */
  count: number | undefined;
  /** Why there are none: "Comments are turned off". */
  says: string;
}

const ACT = (entity: Dict, name: string): string => str(first(entity[name], "performCommentActionEndpoint")?.action);
export function talkIn(answer: Dict): Talk {
  const held = new Map<string, Dict>();
  for (const change of dicts(dict(dict(answer.frameworkUpdates).entityBatchUpdate).mutations)) {
    const payload = dict(change.payload);
    const entity = Object.values(payload).find(isDict);
    if (entity) held.set(str(change.entityKey), entity);
  }
  const one = (view: Dict, thread?: Dict): Comment => {
    const below = dict(dict(thread?.replies).commentRepliesRenderer);
    const token = [...all(below.contents, "continuationCommand")].map((each) => str(each.token)).find(Boolean) ?? [...all(below.subThreads, "continuationCommand")].map((each) => str(each.token)).find(Boolean);
    return {
      id: str(view.commentId),
      said: held.get(str(view.commentKey)) ?? {},
      state: held.get(str(view.toolbarStateKey)) ?? {},
      acts: held.get(str(view.toolbarSurfaceKey)) ?? {},
      pinned: str(view.pinnedText),
      replies: num(Number(/[\d,]+/.exec(said(first(below.viewReplies, "buttonRenderer")?.text))?.[0].replace(/,/g, "") ?? 0)),
      more: token,
    };
  };
  const out: Talk = { comments: [], next: undefined, count: undefined, says: "" };
  const header = first(answer.onResponseReceivedEndpoints, "commentsHeaderRenderer");
  const counted = Number(said(header?.countText).replace(/\D/g, ""));
  if (header) out.count = counted;
  for (const action of dicts(answer.onResponseReceivedEndpoints).flatMap((each) => Object.values(each).filter(isDict)))
    for (const item of dicts(action.continuationItems)) {
      const thread = dict(item.commentThreadRenderer);
      const view = dict(dict(thread.commentViewModel).commentViewModel);
      if (view.commentId) out.comments.push(one(view, thread));
      else if (isDict(item.commentViewModel)) out.comments.push(one(dict(item.commentViewModel).commentViewModel ? dict(dict(item.commentViewModel).commentViewModel) : item.commentViewModel));
      else if (item.continuationItemRenderer) out.next = [...all(item.continuationItemRenderer, "continuationCommand")].map((each) => str(each.token)).find(Boolean);
      const message = first(item, "messageRenderer");
      if (message) out.says = said(message.text);
    }
  return out;
}

const VOTE: Record<string, string> = { TOOLBAR_LIKE_STATE_LIKED: "liked", TOOLBAR_LIKE_STATE_DISLIKED: "disliked", TOOLBAR_LIKE_STATE_INDIFFERENT: "neither" };
export const voteOf = (comment: Comment): string => VOTE[str(comment.state.likeState)] ?? "neither";
export const textOf = (comment: Comment): string => said(dict(comment.said.properties).content);
export const authorOf = (comment: Comment): string => str(dict(comment.said.author).displayName);
export const isMine = (comment: Comment): boolean => dict(comment.said.author).isCurrentUser === true;
/** What the page's buttons of a comment send. */
export const actsOf = (comment: Comment): { like: string; unlike: string; dislike: string; undislike: string; reply: string; remove: string; edit: string } => ({
  like: ACT(comment.acts, "likeCommand"),
  unlike: ACT(comment.acts, "unlikeCommand"),
  dislike: ACT(comment.acts, "dislikeCommand"),
  undislike: ACT(comment.acts, "undislikeCommand"),
  reply: str(first(comment.acts.replyCommand, "createCommentReplyEndpoint")?.createReplyParams),
  remove: ACT(comment.acts, "menuCommand"),
  edit: str(first(comment.acts.menuCommand, "updateCommentEndpoint")?.updateCommentParams) || str(first(comment.acts.menuCommand, "updateCommentReplyEndpoint")?.updateReplyParams),
});
export const CREATOR = "wrote the video";
export function commentRow(comment: Comment, full: boolean, level = 1): Row {
  const facts = dict(comment.said.properties);
  const author = dict(comment.said.author);
  const bar = dict(comment.said.toolbar);
  const vote = voteOf(comment);
  return {
    id: comment.id,
    level,
    by: authorOf(comment) || "-",
    text: short(textOf(comment), full, 400),
    when: str(facts.publishedTime) || "-",
    likes: str(vote === "liked" ? bar.likeCountLiked : bar.likeCountNotliked).trim() || "0",
    replies: comment.replies,
    you: [vote === "neither" ? "" : vote, isMine(comment) ? "yours" : ""].filter(Boolean).join(", ") || "-",
    note: [comment.pinned && "pinned", author.isCreator === true ? CREATOR : "", comment.state.heartState === "TOOLBAR_HEART_STATE_HEARTED" ? "heart from the creator" : "", author.isVerified === true ? "verified" : ""].filter(Boolean).join(", ") || "-",
  };
}
