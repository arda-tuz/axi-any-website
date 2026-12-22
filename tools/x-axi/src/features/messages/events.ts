import { dict, dicts, fail, str, type Dict } from "axi-site-kit";
import { decode } from "../../format.ts";
import { site } from "../../site.ts";
import { pause } from "../../pace.ts";
import { api, nextInbox, olderThan, wholeInbox } from "./api.ts";
import { readStruct, structAt, textAt, type Struct } from "./thrift.ts";

/** Both stores as one list of conversations. */

export interface Message {
  /** Milliseconds. */
  at: number;
  /** Its place in the conversation. */
  seq: bigint;
  /** The sender's user id. */
  from: string;
  /** `undefined`: encrypted, only the page can read it. */
  text?: string;
  has: string[];
}
export interface Conversation {
  /** `<user id>-<user id>`, or one id for a group: the form in the address of the page. */
  id: string;
  group: boolean;
  /** Everybody but the owner. */
  people: string[];
  muted: boolean;
  archived: boolean;
  /** `false`: a request that the owner did not accept yet. */
  accepted: boolean;
  unread: boolean;
  /** Set for a conversation of Chat: its id as X's requests want it, the oldest event that came with the list, and whether X holds older ones. */
  chat?: { id: string; oldest: bigint; more: boolean };
  /** The store of old messages holds more of it than it gave. */
  oldMore: boolean;
  /** The other side takes messages; unknown when X does not say. */
  open?: boolean;
  /** Oldest first. */
  messages: Message[];
}
export interface Inbox {
  me: string;
  names: Map<string, string>;
  conversations: Conversation[];
  requests: { count: number; unseen: number };
  /** Chat holds more conversations below these. */
  more: boolean;
}

/** Field 7 of an event says what happened, by the number of the one field inside it. */
const MESSAGE = 1;
const READ = 12;

function eventOf(encoded: unknown): Struct {
  try {
    return readStruct(Buffer.from(str(encoded), "base64"));
  } catch (error) {
    return fail(site.changedCode, `X sends its Chat events in a form that this tool does not know: ${error instanceof Error ? error.message : "unreadable"}`);
  }
}
const big = (text: string): bigint => (/^\d+$/.test(text) ? BigInt(text) : 0n);
const oldestOf = (events: Struct[]): bigint => events.map((event) => big(textAt(event, 1))).reduce((a, b) => (b < a ? b : a));
const dashed = (id: string): string => id.replaceAll(":", "-");

function chatMessage(event: Struct): Message | undefined {
  const what = structAt(event, 7);
  if (!(MESSAGE in what)) return undefined;
  const message = structAt(what, MESSAGE);
  const base = { at: Number(textAt(event, 6)), seq: big(textAt(event, 1)), from: textAt(event, 3), has: [] };
  // 101 is the version of the key. Without it the contents (100) are plain: a struct of the same kind.
  if (101 in message) return base;
  const contents = message[100];
  try {
    return { ...base, text: Buffer.isBuffer(contents) ? textAt(structAt(structAt(readStruct(contents), 1), 1), 1) : "" };
  } catch {
    return { ...base, text: "(a kind of message that this tool cannot read)" };
  }
}

/** The text of an old message with its short links written out, and what hangs on it. */
function oldMessage(entry: Dict): Message {
  const data = dict(entry.message_data);
  let text = str(data.text);
  for (const link of dicts(dict(data.entities).urls)) if (str(link.url) && str(link.expanded_url)) text = text.split(str(link.url)).join(str(link.expanded_url));
  const has = Object.entries(dict(data.attachment)).map(([kind, value]) => {
    const file = dict(value);
    const shared = str(dict(file.status).id_str) || str(file.id_str);
    return kind === "tweet" && shared ? `post ${shared}` : [kind.replace("animated_gif", "gif").replace("card", "link preview"), str(file.media_url_https)].filter(Boolean).join(" ");
  });
  return { at: Number(str(data.time) || str(entry.time)), seq: big(str(entry.id)), from: str(data.sender_id), text: decode(text), has };
}

/** `enough` is asked after each page of Chat's list whether the next one is needed; without it one page is read. */
export async function readInbox(enough: (inbox: Pick<Inbox, "me" | "names"> & { found: Conversation[] }) => boolean = () => true): Promise<Inbox> {
  const client = api.client();
  const me = client.user?.id ?? (await site.hooks.whoami(client)).id ?? fail(site.changedCode, "X's start page does not say which account is signed in");
  const [chatAnswer, oldAnswer] = await Promise.all([api.call("messages-chat", { body: wholeInbox }), api.call("messages-old")]);
  const chat = dict(dict(chatAnswer).get_initial_chat_page);
  const old = dict(dict(oldAnswer).inbox_initial_state);
  const names = new Map<string, string>();
  for (const [id, user] of Object.entries(dict(old.users))) if (str(dict(user).screen_name)) names.set(id, `@${str(dict(user).screen_name)}`);

  const found = new Map<string, Conversation>();
  const add = (item: Dict): void => {
    if (item.is_deleted_by_viewer === true) return;
    const detail = dict(item.conversation_detail);
    const people = dicts(detail.participants_results);
    for (const person of people) if (str(dict(dict(person.result).core).screen_name)) names.set(str(person.rest_id), `@${str(dict(dict(person.result).core).screen_name)}`);
    const given = str(detail.conversation_id);
    const id = dashed(given);
    if (found.has(id)) return;
    const events = (Array.isArray(item.latest_message_events) ? item.latest_message_events : []).map(eventOf);
    const marks = [...events, ...dicts(item.latest_read_events_per_participant).map((mark) => eventOf(mark.latest_mark_conversation_read_event))].filter((event) => READ in structAt(event, 7) && textAt(event, 3) === me);
    const read = marks.map((mark) => big(textAt(structAt(structAt(mark, 7), READ), 1))).reduce((a, b) => (b > a ? b : a), 0n);
    const messages = events.map(chatMessage).filter((message) => message !== undefined);
    const permissions = dict(dict(people[0]?.result).chat_permissions);
    found.set(id, {
      id,
      group: str(detail.__typename) !== "XChatDirectConversationDetail",
      people: people.map((person) => str(person.rest_id)).filter((person) => person !== me),
      muted: detail.is_muted === true,
      archived: detail.is_archived === true,
      accepted: true,
      unread: messages.some((message) => message.from !== me && message.seq > read),
      ...(events.length ? { chat: { id: given, oldest: oldestOf(events), more: item.has_more === true } } : {}),
      oldMore: false,
      ...(typeof permissions.can_dm_on_xchat === "boolean" ? { open: permissions.can_dm_on_xchat } : {}),
      messages,
    });
  };
  for (const item of dicts(chat.items)) add(item);
  let cursor = dict(chat.inboxCursor);
  const goesOn = (): boolean => cursor.__typename === "XChatGetInboxPageContinueCursor";
  while (goesOn() && !enough({ me, names, found: [...found.values()] })) {
    await pause();
    const [page, before] = [dict(dict(await api.call("messages-more", { body: nextInbox(cursor) })).get_inbox_page), found.size];
    for (const item of dicts(page.items)) add(item);
    cursor = dict(page.inboxCursor);
    if (found.size === before) break;
  }

  const entries = dicts(old.entries).map((entry) => dict(entry.message)).filter((entry) => str(entry.id));
  for (const conversation of Object.values(dict(old.conversations)).map(dict)) {
    const id = dashed(str(conversation.conversation_id));
    const messages = entries.filter((entry) => str(entry.conversation_id) === str(conversation.conversation_id)).map(oldMessage);
    const known = found.get(id);
    if (known) {
      // The same old message can stand in both stores, with one id and times up to a second apart; the old one has its links and attachments.
      known.messages = [...messages, ...known.messages.filter((message) => !messages.some((m) => m.seq === message.seq))];
      known.accepted = conversation.trusted !== false;
      known.oldMore = str(conversation.status) !== "AT_END";
      continue;
    }
    const read = big(str(conversation.last_read_event_id));
    found.set(id, {
      id,
      group: str(conversation.type) === "GROUP_DM",
      people: dicts(conversation.participants).map((p) => str(p.user_id)).filter((person) => person !== me),
      muted: conversation.muted === true || conversation.notifications_disabled === true,
      archived: false,
      accepted: conversation.trusted !== false,
      unread: messages.some((message) => message.from !== me && message.seq > read),
      oldMore: str(conversation.status) !== "AT_END",
      messages,
    });
  }
  const conversations = [...found.values()].map((conversation): Conversation => ({ ...conversation, messages: conversation.messages.sort((a, b) => a.at - b.at) }));
  conversations.sort((a, b) => (b.messages.at(-1)?.at ?? 0) - (a.messages.at(-1)?.at ?? 0));
  return { me, names, conversations, requests: { count: Number(chat.message_requests_count ?? 0), unseen: Number(dict(chat.message_requests_info).unseen_count ?? 0) }, more: goesOn() };
}

/** One command asks for so many pages of a conversation at most. */
const PAGES_MAX = 50;
export interface Older {
  /** Oldest first. */
  messages: Message[];
  /** Where to go on: everything below this event is not printed yet. */
  below?: bigint;
  requests: number;
}
/**
 * The newest `limit` messages below an event (from the end without one), read down page by page; without a limit what one page
 * of X adds. What the list and the old store gave is used first; an old message counts only where Chat's own events reach it, so there is no gap.
 */
export async function readDown(conversation: Conversation, limit: number | undefined, below?: bigint): Promise<Older> {
  const pool = new Map(conversation.messages.filter((message) => below === undefined || message.seq < below).map((message) => [message.seq, message]));
  const { chat } = conversation;
  let more = chat?.more ?? false;
  let floor = chat?.oldest ?? 0n;
  if (chat && below !== undefined && below <= floor) [more, floor] = [true, below];
  const reached = (): Message[] => [...pool.values()].filter((message) => !more || message.seq >= floor).sort((a, b) => (a.seq < b.seq ? -1 : 1));
  let requests = 0;
  while (chat && more && requests < PAGES_MAX && (limit === undefined ? requests === 0 : reached().length < limit)) {
    if (requests) await pause();
    const page = dict(dict(await api.call("messages-older", { body: olderThan(chat.id, floor) })).get_conversation_page);
    requests++;
    const events = (Array.isArray(page.encoded_message_events) ? page.encoded_message_events : []).map(eventOf);
    const next = events.length ? oldestOf(events) : floor;
    for (const message of events.map(chatMessage)) if (message && !pool.has(message.seq) && (below === undefined || message.seq < below)) pool.set(message.seq, message);
    // X says "more" for a last page too; the empty one after it ends the conversation.
    more = page.has_more === true && next < floor;
    floor = next;
  }
  const all = reached();
  const messages = limit === undefined ? all : all.slice(-limit);
  const first = messages[0];
  return { messages, requests, ...(first && messages.length < all.length ? { below: first.seq } : more ? { below: floor } : {}) };
}
