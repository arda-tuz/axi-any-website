import { defineApi } from "axi-site-kit";
import { caller, mutation, query } from "../../graphql.ts";
import { site } from "../../site.ts";

/** What the menu of an own post does, and the replies below it. */
export const operations = {
  "manage-pin": mutation("useTHPinPostToProfileMutationPinMutation", { summary: "pin a post to the profile" }),
  "manage-unpin": mutation("useTHPinPostToProfileMutationUnpinMutation", { summary: "unpin a post" }),
  "manage-counts": mutation("useTHHideLikeCountMutationWebToggleMutation", { summary: "hide or show like and share counts" }),
  "manage-archive": mutation("useBarcelonaArchivePostMutation", { summary: "archive a post" }),
  "manage-unarchive": mutation("useBarcelonaArchivePostMutationUnarchiveMutation", { summary: "bring a post back from the archive" }),
  "manage-pin-reply": mutation("useTHPinReplyMutationPinMutation", { summary: "pin a reply below an own post" }),
  "manage-unpin-reply": mutation("useTHPinReplyMutationUnpinMutation", { summary: "unpin a reply" }),
  "manage-hide-reply": mutation("useTHHushMutationHushMutation", { summary: "hide a reply below an own post" }),
  "manage-show-reply": mutation("useTHHushMutationUnhushMutation", { summary: "show a hidden reply again" }),
  "manage-options": mutation("useBarcelonaSetPostReplyControlMutation", { requires: ["record.media.text_post_app_info"], summary: "who can reply to an own post, and whether its replies wait for a yes" }),
  "manage-pending": query("BarcelonaPostPendingRepliesDialogQuery", { requires: ["media.text_post_app_info.reply_approval_info.pending_replies_by_status.edges"], summary: "the replies to an own post that wait for a yes, or were ignored" }),
  "manage-approve": mutation("useBarcelonaPendingReplyMutationsApproveMutation", { summary: "let a waiting reply be seen" }),
  "manage-ignore": mutation("useBarcelonaPendingReplyMutationsIgnoreMutation", { summary: "leave a waiting reply unseen" }),
};
export const api = defineApi(site, operations);
export const { ask, input } = caller(api, operations);
