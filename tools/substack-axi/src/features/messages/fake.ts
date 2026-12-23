import type { Fake } from "axi-site-kit/testing";
import { ANN, BO, CEM, DAY, deskOf, HERBS, ME, missing, type Json, type Substack } from "../../../test/e2e/substack.ts";

/** A conversation with Ann of three messages on two pages, a request of Cem, one taken for spam, and the chat of a publication. */
export const TALK = "40000000-0000-4000-8000-000000000001";
export const ASKED = "40000000-0000-4000-8000-000000000002";
export const SPAM = "40000000-0000-4000-8000-000000000003";
export const CHANNEL = "10000000-0000-4000-8000-000000000001";
export const at = (n: number): string => `${TALK}-2026-11-19T09:0${n}:00.000Z`;
export interface MessagesState {
  world: Substack;
  /** The conversation is pinned. */
  pinned: boolean;
  left: boolean;
  deleted: Set<string>;
}
export default function install(fake: Fake): MessagesState {
  const { world, read, write } = deskOf(fake);
  const state: MessagesState = { world, pinned: true, left: false, deleted: new Set() };
  const part = (path: string, back = 0): string => decodeURIComponent(path.split("/").at(-1 - back) as string);
  const talk = (): Json => ({ type: "direct-message", id: TALK, title: "Ann Herb", subtitleName: "Ann Herb", subtitleBody: "Yes, on Monday", timestamp: DAY(19), unreadCount: 2, isPinned: state.pinned, muteStatus: { is_muted: true } });
  const chat = { type: "chat", id: `chat-${CHANNEL}`, channel_id: CHANNEL, title: "Herb talk", subtitleName: "", subtitleBody: "What grows on your sill?", timestamp: DAY(18), unreadCount: 0, isPinned: false, muteStatus: { is_muted: false }, publication_id: HERBS };
  read("messages-list", ({ query }) => {
    if (query.query) return { threads: !state.left && "herb_ann".includes(String(query.query)) ? [talk()] : [], more: false, publications: {} };
    if (query.tab === "unread") return { threads: [talk()], more: false, publications: {} };
    if (query.tab === "people" || query.cursor) return { threads: query.cursor ? [chat] : [talk()], more: false, publications: {} };
    return { threads: state.left ? [chat] : [talk()], more: !state.left, ...(state.left ? {} : { nextCursor: "m2" }), publications: {} };
  });
  read("messages-invites", () => ({ threads: [{ id: ASKED, type: "direct-message", title: "Cem Quiet", subtitleBody: "Do you know me?", timestamp: DAY(17) }], spamThreads: [{ id: SPAM, type: "direct-message", title: "Win now", subtitleBody: "You won", timestamp: DAY(16) }], more: false, pendingInviteCount: 2 }));
  const message = (id: string, user: number, body: string, more: Json = {}): Json => ({ comment: { id, user_id: user, body, created_at: id.slice(TALK.length + 1), status: "published", reactions: {}, mediaAttachments: [], ...more }, user: world.by(user), ...(state.deleted.has(id) ? { is_deleted: true } : {}) });
  read("messages-one", ({ path, query }) => {
    const id = part(path);
    if (![TALK, ASKED, SPAM].includes(id)) return missing(id);
    const other = id === TALK ? ANN : id === ASKED ? CEM : BO;
    const members = [ME, other].map((one) => ({ user_id: one, membership_state: "active", user: world.by(one) }));
    const replies = id !== TALK ? [message(`${id}-1`, other, "Do you know me?")] : query.cursor ? [message(at(1), ANN, "Hello")] : [message(at(2), ME, "Shall we meet?", { reactions: { upvote: 1, ant: 0 } }), message(at(3), ANN, "Yes, on Monday", { mediaAttachments: [{ url: "https://files.example/map.png" }] })];
    return { thread: { id, members, is_pinned: id === TALK && state.pinned, name: null }, replies, pastCursor: id === TALK && !query.cursor ? "older" : null, profile: world.by(other) };
  });
  write("messages-delete", ({ path }) => void state.deleted.add(part(path, 1)));
  write("messages-unreact");
  write("messages-unpin", () => void (state.pinned = false));
  write("messages-unmute");
  write("messages-leave", () => void (state.left = true));
  return state;
}
