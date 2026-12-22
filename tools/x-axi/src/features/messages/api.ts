import { defineApi, persisted, rest, type Dict } from "axi-site-kit";
import { CHAT_OPERATIONS } from "../../operation-table.ts";
import { site } from "../../site.ts";

/**
 * The two stores of messages. Both are plain reads of the list; there is no request here that opens a
 * conversation. "Read" is an event of its own that X's page signs with the account's Chat key and sends
 * (kind 12 in `events.ts`), so nothing in this folder can mark anything as read, or tell the other side.
 */

const chat = (name: keyof typeof CHAT_OPERATIONS, requires: string, summary: string) =>
  persisted(`/graphql/${CHAT_OPERATIONS[name].id}/${name}`, name, {
    host: "api",
    method: "GET",
    write: false,
    nameInPath: true,
    surfaceKey: `${CHAT_OPERATIONS[name].id}/${name}`,
    features: { android_profile_dark_images_fetch_enabled: false },
    fixed: { headers: { accept: "application/json", "apollo-require-preflight": "true" } },
    requires: [requires],
    summary,
  });

export const operations = {
  "messages-chat": chat("GetInitialXChatPageQuery", "get_initial_chat_page:object", "Chat: the newest conversations with their last events"),
  "messages-more": chat("GetInboxPageRequestQuery", "get_inbox_page:object", "Chat: the next conversations below those"),
  "messages-older": chat("GetConversationPageQuery", "get_conversation_page:object", "Chat: the older events of one conversation"),
  "messages-old": rest("GET", "/1.1/dm/inbox_initial_state.json", { host: "api", requires: ["inbox_initial_state:object"], summary: "the older messages that are not encrypted" }),
};

export const api = defineApi(site, operations);

/** X gives this many conversations at most in one answer. */
export const INBOX = 20;
const query_settings = { conversation_event_limit: 200, inbox_conversation_event_limit: 5, inbox_conversation_limit: INBOX, user_event_limit: 500 };
/** As the page asks when it holds nothing yet: `null` means everything. */
export const wholeInbox = { max_local_sequence_id: null, query_settings, message_pull_version: 1788882958 };
/** The conversations below a page, from the cursor that the page ended with. */
export const nextInbox = (cursor: Dict): Dict => ({ continue_cursor: { cursor_id: cursor.cursor_id ?? null, graph_snapshot_id: cursor.graph_snapshot_id ?? null, graph_snapshot_restarted: cursor.graph_snapshot_restarted ?? null }, query_settings });
/** The events below the oldest one that is held. The highest number there is stands for "I hold no key", as in the page. */
export const olderThan = (conversation: string, event: bigint): Dict => ({ conversation_id: conversation, min_local_sequence_id: String(event), min_conversation_key_version: "9223372036854775807", query_settings });
