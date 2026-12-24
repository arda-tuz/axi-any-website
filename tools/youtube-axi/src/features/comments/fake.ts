import type { Fake } from "axi-site-kit/testing";
import { deskOf, ME, POST, type Json, type YouTube } from "../../../test/e2e/youtube.ts";

/** Comments below a video or a post: written, answered, changed, liked, deleted. */
export default function install(fake: Fake): YouTube {
  const { world, write } = deskOf(fake);
  const about = (params: string): string => String(params).split("|")[1] ?? "";
  // What stands between two signs of formatting is drawn, and the signs are gone.
  const put = (id: string, video: string, text: string): Json => ((world.comments[id] = { video, by: ME, text: text.replace(/(^|\s)([*_-])(\S[^\n]*?)\2(?=\s|$)/g, "$1$3"), when: "just now", likes: 0 }), world.written(id));
  const refused = { actions: [{ openPopupAction: { popup: { notificationActionRenderer: { responseText: { runs: [{ text: "Comment failed to post" }] } } } } }], actionResult: { status: "STATUS_FAILED" } };
  write("comment-write", ({ createCommentParams, commentText }) => {
    if (/refuse/.test(commentText)) return refused;
    const packed = Buffer.from(decodeURIComponent(createCommentParams), "base64url").toString("latin1");
    const below = Object.keys(world.videos).find((id) => packed.includes(id)) ?? about(createCommentParams);
    return put(`Ugxmade${String(++world.next).padStart(19, "0")}`, below, commentText);
  });
  write("comment-reply", ({ createReplyParams, commentText }) => {
    const to = about(createReplyParams);
    return put(`${to.split(".")[0]}.made${++world.next}`, world.comments[to]?.video ?? "", commentText);
  });
  const change = (params: string, text: string): Json => {
    const one = world.comments[about(params)];
    if (one) Object.assign(one, { text, when: `${one.when} (edited)` });
    return { actionResult: { status: "STATUS_SUCCEEDED" } };
  };
  write("comment-edit", ({ updateCommentParams, commentText }) => change(updateCommentParams, commentText));
  write("reply-edit", ({ updateReplyParams, replyText }) => change(updateReplyParams, replyText));
  write("comment-act", ({ actions }) => {
    const [what, id = ""] = String(actions[0]).split("|");
    if (id === POST) return (world.postVote = what === "LIKE" || what === "DISLIKE" ? what : "INDIFFERENT"), { actionResults: [{ status: "STATUS_SUCCEEDED" }] };
    const one = world.comments[id];
    if (!one) return { actionResults: [{ status: "STATUS_FAILED" }] };
    if (what === "delete") {
      for (const each of [id, ...world.below(id)]) delete world.comments[each];
      return { actions: [{ removeCommentAction: { actionResult: { status: "STATUS_SUCCEEDED" }, commentId: id } }] };
    }
    if (one.vote === "liked") one.likes--;
    delete one.vote;
    if (what === "like") Object.assign(one, { vote: "liked", likes: one.likes + 1 });
    if (what === "dislike") one.vote = "disliked";
    return { actionResults: [{ status: "STATUS_SUCCEEDED" }] };
  });
  return world;
}
