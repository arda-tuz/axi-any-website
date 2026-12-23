import type { Fake } from "axi-site-kit/testing";
import { ANN, BO, connection, deskOf, DEE, FILM, ME, type Json, type Threads } from "../../../test/e2e/threads.ts";

export interface MessageState {
  world: Threads;
  threads: Record<string, Json>;
}
/** A person has a number of its own in messages. */
const fbid = (id: string): string => `1${id}`;

/** Conversations in their folders, the messages in them, and every change of both. */
export default function install(fake: Fake): MessageState {
  const { world, read, write } = deskOf(fake);
  const threads: Record<string, Json> = {
    "2700000000000001": { with: ANN, folder: "INBOX", unread: true, muted: false, messages: [
      { id: "mid.$a3", by: ANN, content: { __typename: "SlideMessageText", text_body: "Look at this" }, at: 1_794_300_300_000 },
      { id: "mid.$a2", by: ME, content: { __typename: "SlideMessageText", text_body: "Mint, please" }, at: 1_794_300_200_000, reactions: [[ANN, "👍"]] },
      { id: "mid.$a1", by: ANN, content: { __typename: "SlideMessageText", text_body: "What shall I plant?" }, at: 1_794_300_100_000 },
    ] },
    "2700000000000002": { with: BO, folder: "INBOX", unread: false, muted: true, messages: [{ id: "mid.$b1", by: BO, content: { __typename: "SlideMessageXMAContent", text_post_app_share_context: { post: world.post(FILM) }, xma: { title: "Watch it grow", target_url: "https://www.threads.com/x" } }, at: 1_794_200_000_000 }] },
    "2700000000000003": { with: DEE, folder: "PENDING", unread: true, muted: false, messages: [{ id: "mid.$c1", by: DEE, content: { __typename: "SlideMessageText", text_body: "May I ask?" }, at: 1_794_100_000_000 }] },
  };
  const member = (id: string): Json => ({ __typename: "SlideUser", id: fbid(id), as_micg_interface: { __typename: "THViewerPerson", id: fbid(id), igid: id, username: world.people[id].username, name: world.people[id].full_name, is_verified: false, blocking: false, following: false } });
  const message = (thread: string, one: Json): Json => {
    const answers = one.answers ? threads[thread].messages.find((other: Json) => other.id === one.answers) : undefined;
    return { __typename: "SlideMessage", id: one.id, as_micg_interface: { __typename: "THViewerMessage", id: one.id, message_id: one.id, thread_fbid: thread, sender_fbid: fbid(one.by), sender: member(one.by).as_micg_interface, timestamp_ms: String(one.at), offline_threading_id: "1", is_forwarded: false, msg_edit_history: [], reactions: (one.reactions ?? []).map(([by, reaction]: string[]) => ({ __typename: "SlideReaction", sender_fbid: fbid(by as string), reaction })), content: { placeholder: null, text_body: "", ...one.content }, replied_to_message: answers ? message(thread, answers).as_micg_interface : null } };
  };
  const row = (id: string): Json => {
    const one = threads[id];
    return { __typename: "SlideThread", id, as_micg_interface: { __typename: "THViewer1To1Thread", id, folder: one.folder, is_unread: one.unread, timestamp_ms: String(one.messages[0]?.at ?? 0), mute_until_ms: one.muted ? "-1" : "0", latest_snippet_activity_context: null }, members: { count: 2, nodes: [member(ME), member(one.with)] }, messages: connection(one.messages.slice(0, 1).map((other: Json) => message(id, other))) };
  };
  const box = (folder: string, after: string | null = null): Json => ({ id: "box-1", threads_by_folder: connection(Object.keys(threads).filter((id) => threads[id].folder === folder && threads[id].messages.length).map(row), { after, size: 1 }) });
  read("messages-list", ({ folder }) => ({ get_slide_mailbox_for_iris_subscription: box(folder) }));
  read("messages-more", ({ folder, after, id }) => (id === "box-1" ? { fetch__SlideMailbox: box(folder, after) } : undefined));
  read("messages-count", () => ({ get_slide_mailbox_for_iris_subscription: { id: "box-1", threads_by_folder: connection(Object.keys(threads).filter((id) => threads[id].folder === "INBOX").map(row)) } }));
  read("messages-one", ({ id, after }) => ({ fetch__SlideThread: threads[id] ? { ...row(id), messages: connection(threads[id].messages.map((one: Json) => message(id, one)), { after, size: 2 }) } : null }));
  read("messages-find", ({ query_string }) => ({ existing_chat_results: { search_results: Object.keys(threads).filter((id) => world.people[threads[id].with].username.includes(query_string)).map((id) => ({ ...row(id), members: { nodes: [member(threads[id].with)] } })) }, user_results: { search_results: Object.keys(world.people).filter((id) => world.people[id].username.includes(query_string)).map(member) } }));
  // Opening the conversation with somebody makes an empty one when there is none.
  read("messages-open", ({ recipient_fbid }) => {
    const person = recipient_fbid.slice(1);
    const known = Object.keys(threads).find((id) => threads[id].with === person) ?? "2700000000000009";
    threads[known] ??= { with: person, folder: "INBOX", unread: false, muted: false, messages: [] };
    return { create_slide_1to1_thread: row(known) };
  });
  write("messages-send", ({ thread_fbid, text_body, replied_to_message_id }) => {
    const made = { id: `mid.$new${++world.next}`, by: ME, content: { __typename: "SlideMessageText", text_body }, at: 1_794_400_000_000 + world.next, answers: replied_to_message_id };
    threads[thread_fbid].messages.unshift(made);
    return { send_slide_text_message: { ...message(thread_fbid, made), message_id: made.id, timestamp_ms: String(made.at) } };
  });
  const each = (id: string): Json => Object.values(threads).flatMap((one) => one.messages).find((one) => one.id === id);
  write("messages-react", ({ message_id, reaction }) => void (each(message_id).reactions = [...(each(message_id).reactions ?? []).filter(([by]: string[]) => by !== ME), [ME, reaction]]));
  write("messages-unreact", ({ message_id }) => void (each(message_id).reactions = each(message_id).reactions.filter(([by]: string[]) => by !== ME)));
  write("messages-unsend", ({ message_id }) => {
    for (const one of Object.values(threads)) one.messages = one.messages.filter((other: Json) => other.id !== message_id);
    return {};
  });
  write("messages-mute", ({ thread_id, mute_duration_seconds }) => void (threads[thread_id].muted = mute_duration_seconds !== 0));
  write("messages-read", ({ thread_fbid }) => {
    threads[thread_fbid].unread = false;
    return { slide_mark_thread_read: { id: thread_fbid, as_micg_interface: { id: thread_fbid, is_unread: false } } };
  });
  write("messages-accept", ({ thread_fbid }) => void (threads[thread_fbid].folder = "INBOX"));
  write("messages-delete", ({ thread_fbid }) => void delete threads[thread_fbid]);
  return { world, threads };
}
