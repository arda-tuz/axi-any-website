import { defineApi } from "axi-site-kit";
import { caller, mutation, query } from "../../graphql.ts";
import { site } from "../../site.ts";

/** Direct messages. */
export const operations = {
  "messages-list": query("BarcelonaMessagesThreadListMailboxQuery", { requires: ["get_slide_mailbox_for_iris_subscription.threads_by_folder.edges"], summary: "the first conversations of a folder" }),
  "messages-more": query("BarcelonaMessagesThreadListPaginationQuery", { summary: "more conversations" }),
  "messages-one": query("BarcelonaMessageListPaginationQuery", { requires: ["fetch__SlideThread"], summary: "the messages of a conversation" }),
  "messages-count": query("useBarcelonaMessagesGetBadgeCountQuery", { summary: "how many conversations are unread" }),
  "messages-find": query("useBarcelonaMessagesSearchTypeaheadDataSourceQuery", { summary: "conversations and people by name" }),
  "messages-open": mutation("WmiSlideThreadMutationsCreate1To1Mutation", { summary: "open the conversation with somebody" }),
  "messages-send": mutation("WmiSlideTextMessageMutation", { requires: ["send_slide_text_message.message_id"], summary: "send a message" }),
  "messages-react": mutation("WmiSlideSetReactionMutation", { summary: "react to a message" }),
  "messages-unreact": mutation("WmiSlideRemoveReactionMutation", { summary: "take a reaction back" }),
  "messages-mute": mutation("WmiSlideThreadMutationsMuteMutation", { summary: "mute or unmute a conversation" }),
  "messages-read": mutation("WmiSlideThreadMutationsMarkReadMutation", { summary: "mark a conversation as read" }),
  "messages-accept": mutation("useBarcelonaMessagesThreadAcceptActionMutation", { summary: "accept a message request" }),
  "messages-unsend": mutation("WmiSlideUnsendForEveryoneMessageMutation", { summary: "take a message back for everyone" }),
  "messages-delete": mutation("WmiSlideThreadMutationsDeleteMutation", { summary: "delete a conversation for the account" }),
};
export const api = defineApi(site, operations);
export const { ask, input } = caller(api, operations);
