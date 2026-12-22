import type { Fake } from "axi-site-kit/testing";
import { variablesOf } from "../../../test/e2e/timeline.ts";

/** An invented inbox. The owner has the id that the fake's start page names; nobody here is real. */
const ME = "1000000000000000001";
type Json = any;
export interface MessagesState {
  /** Everything gone. */
  empty: boolean;
  /** X sends its events in another form. */
  broken: boolean;
  /** Chat gives its list in two pages. */
  long: boolean;
  /** The requests for more: the conversation and the event below which it goes on, or the cursor of the list. */
  asked: string[];
}

// The binary form of an event, written by hand: [field number, value] pairs; a string, a number (32 bit), a boolean or an inner struct.
type Field = [number, string | Buffer | boolean | Field[]];
function struct(fields: Field[]): Buffer {
  const parts: Buffer[] = [];
  for (const [id, value] of fields) {
    const head = Buffer.alloc(3);
    head.writeInt16BE(id, 1);
    let body: Buffer;
    if (typeof value === "boolean") {
      head[0] = 2;
      body = Buffer.from([value ? 1 : 0]);
    } else if (Array.isArray(value)) {
      head[0] = 12;
      body = struct(value);
    } else {
      head[0] = 11;
      const bytes = Buffer.from(value);
      const size = Buffer.alloc(4);
      size.writeInt32BE(bytes.length);
      body = Buffer.concat([size, bytes]);
    }
    parts.push(head, body);
  }
  return Buffer.concat([...parts, Buffer.from([0])]);
}
const at = (day: number): number => Date.UTC(2026, 0, day, 9, 30);
const event = (seq: number, from: string, day: number, what: Field): string => struct([[1, String(seq)], [2, "sample-uuid"], [3, from], [4, "sample"], [6, String(at(day))], [7, [what]]]).toString("base64");
const locked = (seq: number, from: string, day: number): string => event(seq, from, day, [1, [[100, Buffer.from([200, 201, 202])], [101, "1"], [102, true]]]);
const plain = (seq: number, from: string, day: number, text: string): string => event(seq, from, day, [1, [[100, struct([[1, [[1, [[1, text]]]]]])], [102, true]]]);
const readMark = (seq: number, from: string, upTo: number): string => event(seq, from, 20, [12, [[1, String(upTo)]]]);

const person = (id: string, name: string, can = true): Json => ({ __typename: "UserResults", rest_id: id, result: { __typename: "User", rest_id: id, core: { name: `The ${name}`, screen_name: name }, chat_permissions: { can_dm_on_xchat: can } } });
const direct = (other: string, name: string, events: string[], marks: string[], more: Json = {}, can = true): Json => ({
  conversation_detail: { __typename: "XChatDirectConversationDetail", conversation_id: `${ME}:${other}`, is_archived: more.archived === true, is_muted: more.muted === true, participants_results: [person(other, name, can)] },
  has_more: more.more === true,
  is_deleted_by_viewer: false,
  latest_message_events: events,
  latest_read_events_per_participant: marks.map((mark) => ({ participant_id_results: {}, latest_mark_conversation_read_event: mark })),
});

export default function install(fake: Fake): MessagesState {
  const state: MessagesState = { empty: false, broken: false, long: false, asked: [] };
  const items = [
    direct("20", "locked_friend", [locked(9, "20", 12), locked(8, ME, 11)], [readMark(7, ME, 8), readMark(10, "20", 9)]),
    // The first message is in the old store too.
    direct("21", "old_shop", [locked(500, ME, 9), plain(401, "21", 8, "Your parcel is here https://t.co/a")], [readMark(501, ME, 401)], { more: true, muted: true }),
    direct("22", "shy_person", [plain(3, "22", 7, "Bye")], [readMark(4, ME, 3)], {}, false),
    { conversation_detail: { __typename: "XChatGroupConversationDetail", conversation_id: "g77", is_archived: false, is_muted: false, participants_results: [person(ME, "sample_reader"), person("20", "locked_friend"), person("22", "shy_person")] }, has_more: false, is_deleted_by_viewer: false, latest_message_events: [locked(2, "22", 6)], latest_read_events_per_participant: [{ latest_mark_conversation_read_event: readMark(3, ME, 2) }] },
  ];
  fake.handle("messages-chat", () => ({
    unchecked: true,
    body: { data: { get_initial_chat_page: { __typename: "X", message_requests_count: state.empty ? 0 : 3, message_requests_info: { unseen_count: state.empty ? 0 : 1 }, inboxCursor: state.long ? { __typename: "XChatGetInboxPageContinueCursor", cursor_id: "c2", graph_snapshot_id: "s1", graph_snapshot_restarted: false } : { __typename: "XChatGetInboxPageEndCursor", graph_snapshot_id: "s1" }, items: state.empty ? [] : state.broken ? [direct("20", "locked_friend", [Buffer.from([99, 0, 1, 5]).toString("base64")], [])] : items } } },
  }));
  // The second page of the list repeats a conversation of the first.
  fake.handle("messages-more", (request) => {
    const { cursor_id, graph_snapshot_id } = variablesOf(request).continue_cursor;
    state.asked.push(`${cursor_id} ${graph_snapshot_id}`);
    const next = [items[1], direct("24", "far_friend", [locked(1, "24", 3)], [readMark(2, ME, 1)], { archived: true })];
    return { unchecked: true, body: { data: { get_inbox_page: { __typename: "X", inboxCursor: { __typename: "XChatGetInboxPageEndCursor", graph_snapshot_id: "s1" }, items: next } } } };
  });
  // Below the shop's two events, newest first: three on a page. X says "more" for the last page as well; only the empty one after it says no.
  const below: Array<[number, string]> = [[390, plain(390, "21", 6, "It is on its way")], [385, readMark(385, ME, 380)], [380, plain(380, "21", 5, "We packed it")], [300, plain(300, ME, 4, "One moss, please")]];
  fake.handle("messages-older", (request) => {
    const { conversation_id, min_local_sequence_id } = variablesOf(request);
    state.asked.push(`${conversation_id} ${min_local_sequence_id}`);
    const encoded_message_events = below.filter(([seq]) => conversation_id === `${ME}:21` && seq < Number(min_local_sequence_id)).slice(0, 3).map(([, encoded]) => encoded);
    const has_more = encoded_message_events.length > 0;
    return { unchecked: true, body: { data: { get_conversation_page: { __typename: "X", encoded_message_events, missing_conversation_key_change_events: [], has_more, message_request_state: null } } } };
  });
  const old = (id: string, conversation: string, from: string, day: number, text: string, more: Json = {}): Json => ({ message: { id, time: String(at(day)), conversation_id: conversation, message_data: { id, time: String(at(day) - 700), sender_id: from, text, ...more } } });
  const conversation = (id: string, trusted: boolean, readTo: string): Json => ({ conversation_id: id, type: "ONE_TO_ONE", participants: id.split("-").map((user_id) => ({ user_id })), last_read_event_id: readTo, trusted, muted: false, status: "AT_END" });
  fake.handle("messages-old", () => ({
    unchecked: true,
    body: {
      inbox_initial_state: state.empty
        ? { entries: [], users: {}, conversations: {} }
        : {
            users: { [ME]: { screen_name: "sample_reader" }, "21": { screen_name: "old_shop" }, "23": { screen_name: "new_stranger" } },
            conversations: { [`${ME}-21`]: conversation(`${ME}-21`, true, "401"), [`${ME}-23`]: conversation(`${ME}-23`, false, "0") },
            entries: [
              old("401", `${ME}-21`, "21", 8, "Your parcel is here https://t.co/a", { entities: { urls: [{ url: "https://t.co/a", expanded_url: "https://shop.example/a" }] } }),
              old("400", `${ME}-21`, ME, 7, "Where is it &amp; when?", { attachment: { photo: { media_url_https: "https://ton.twitter.com/dm/1.jpg" } } }),
              old("402", `${ME}-23`, "23", 5, "Hello, may I ask something?"),
            ],
          },
    },
  }));
  return state;
}
