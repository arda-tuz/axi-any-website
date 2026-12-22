import { defineApi, form } from "axi-site-kit";
import { mutation, query } from "../../graphql.ts";
import { site } from "../../site.ts";

/** The menu "More" of a post: one write by the post's id each, and what reads it back. */
export const operations = {
  "manage-post": query("TweetResultByRestId", { summary: "the post, with its author's pinned post, who can reply and whether its conversation is muted" }),
  "manage-highlighted": query("highlightItemQuery", { summary: "whether a post is in Highlights" }),
  "manage-repliers": query("conversationControlSubmenuQuery", { requires: ["get_conversation_control_settings.settings:array"], summary: "which groups of repliers X offers this account" }),
  "manage-hidden": query("hiddenRepliesModeratedTimelineQuery", { requires: ["tweet_result_by_rest_id:object"], summary: "the replies the author of a post hid" }),
  "manage-asked": query("noteRequestIntroSlotQuery", { summary: "whether this account asked for a community note already, and whether there is one" }),
  "manage-pin": mutation("pinTweetMutation", { requires: ["pin_tweet:object"], summary: "pin an own post to the profile" }),
  "manage-unpin": mutation("unpinTweetMutation", { requires: ["unpin_tweet:object"], summary: "unpin it" }),
  "manage-highlight": mutation("highlightItemHighlightMutation", { requires: ["tweet_highlights_put:object"], summary: "put an own post into Highlights" }),
  "manage-unhighlight": mutation("highlightItemUndoMutation", { requires: ["tweet_highlights_delete:object"], summary: "take it out" }),
  "manage-limit": mutation("changeConversationControlPutMutation", { summary: "limit who can reply to an own post" }),
  "manage-open": mutation("changeConversationControlDeleteMutation", { summary: "let everyone reply again" }),
  "manage-hide": mutation("hideReplyItemMutation", { summary: "hide a reply below an own post" }),
  "manage-show": mutation("unhideReplyMutation", { summary: "show a hidden reply again" }),
  "manage-mute": form("POST", "/1.1/mutes/conversations/create.json", { host: "api", summary: "mute the notifications of a conversation" }),
  "manage-unmute": form("POST", "/1.1/mutes/conversations/destroy.json", { host: "api", summary: "unmute them" }),
  "manage-leave": mutation("leaveConversationMutation", { requires: ["unmention_user:string"], summary: "take the own name out of a conversation" }),
  "manage-ask-note": mutation("useNoteRequestFormMutation", { requires: ["birdwatchbatsignal_create:object"], summary: "ask for a community note" }),
};

export const api = defineApi(site, operations);
