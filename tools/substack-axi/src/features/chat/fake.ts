import type { Fake } from "axi-site-kit/testing";
import { ANN, BO, DAY, deskOf, HERBS, ME, missing, type Json, type Substack } from "../../../test/e2e/substack.ts";

/** One channel with three threads; the first has replies, one of them the reader's own, the second is closed to who does not pay. */
export const CHANNEL = "10000000-0000-4000-8000-000000000001";
export const [OPEN, CLOSED, OLD] = ["20000000-0000-4000-8000-000000000001", "20000000-0000-4000-8000-000000000002", "20000000-0000-4000-8000-000000000003"] as const;
export const [THEIRS, MINE] = ["30000000-0000-4000-8000-000000000001", "30000000-0000-4000-8000-000000000002"] as const;
export interface ChatState {
  world: Substack;
  replies: Json[];
  reactions: Array<{ user: number; reaction: string }>;
}
export default function install(fake: Fake): ChatState {
  const { world, read, write } = deskOf(fake);
  const reply = (id: string, user_id: number, body: string, more: Json = {}): Json => ({ comment: { id, user_id, body, created_at: DAY(19), status: "published", reactions: {}, media_assets: [], ...more }, user: world.by(user_id) });
  const state: ChatState = { world, replies: [reply(THEIRS, BO, "The mint", { reactions: { upvote: 2 } }), reply(MINE, ME, "Sage for me", { quote_id: THEIRS })], reactions: [{ user: ANN, reaction: "upvote" }] };
  const thread = (id: string): Json => {
    const base = { id, publication_id: HERBS, channel_id: CHANNEL, user_id: ANN, user: world.by(ANN), status: "published", type: "default", reactions_mine: state.reactions.filter((one) => one.user === ME).map((one) => one.reaction) };
    if (id === OPEN) return { ...base, body: "What grows on your sill?", created_at: DAY(18), comment_count: state.replies.length, most_recent_comment_created_at: DAY(19), audience: "all_subscribers", reactions: { upvote: 4 }, mediaAttachments: [{ type: "image", url: "https://files.example/sill.png" }] };
    if (id === CLOSED) return { ...base, body: "For who pays", created_at: DAY(17), comment_count: 7, audience: "only_paid", reactions: {} };
    return { ...base, body: "An old one", created_at: DAY(3), comment_count: 0, audience: "all_subscribers", reactions: {}, reaction_count: 0 };
  };
  const last = (path: string, back = 0): string => path.split("/").at(-1 - back) as string;
  // The page of a chat by the publication's number leads to the channel, whose address it holds.
  fake.handle("chat-page", ({ path }) => (path.endsWith(`/${HERBS}`) ? { body: `<meta property="og:image" content="https://substack.com/chat/group/${CHANNEL}/card.png">` } : { status: 404, body: "" }));
  read("chat-channel", ({ path }) => (last(path) === CHANNEL ? { channel: { id: CHANNEL, publication_id: HERBS, name: "Herb talk", post_permission: "contributors", reply_permission: "free", member_count_string: "1.2K", is_member: true } } : missing(last(path))));
  read("chat-threads", ({ query }) => {
    const rows = (query.before ? [OLD] : [OPEN, CLOSED]).map((id) => ({ communityPost: thread(id), user: world.by(ANN) }));
    return { threads: rows, more: !query.before, moreBefore: !query.before };
  });
  read("chat-thread", ({ path }) => ([OPEN, CLOSED, OLD].includes(last(path) as typeof OPEN) ? { publication: world.pub(HERBS), channel: { id: CHANNEL, name: "Herb talk" }, communityPost: thread(last(path)), user: world.by(ANN) } : missing(last(path))));
  read("chat-replies", ({ path }) => (last(path, 1) === CLOSED ? { status: 402, body: { error: "Payment Required" } } : { replies: state.replies, more: false }));
  read("chat-reactions", () => ({ reactions: state.reactions.map(({ user, reaction }) => ({ user: world.by(user), reaction, created_at: DAY(18) })) }));
  read("chat-search", ({ query }) => ({ results: query.query === "mint" ? [{ type: "community_comment", id: THEIRS, post_id: OPEN, publication_id: HERBS, user_id: BO, user_name: "Bo Sails", body_text: "The mint", created_at: DAY(19), updated_at: DAY(19), audience: "all_subscribers" }, { type: "community_post", id: OLD, publication_id: HERBS, user_id: ANN, user_name: "Ann Herb", body_text: "An old one with mint", created_at: DAY(3), updated_at: DAY(3), audience: "all_subscribers" }] : [] }));
  write("chat-reply", ({ body }) => {
    const { id, body: text, quote_id } = body as Json;
    state.replies.push(reply(id, ME, text, quote_id ? { quote_id } : {}));
    return state.replies.at(-1);
  });
  write("chat-delete", ({ path }) => void (state.replies = state.replies.filter((one) => one.comment.id !== last(path))));
  write("chat-react", ({ body }) => void state.reactions.push({ user: ME, reaction: (body as Json).reaction }));
  write("chat-unreact", ({ query }) => void (state.reactions = state.reactions.filter((one) => one.user !== ME || one.reaction !== query.reaction)));
  for (const id of ["chat-mute", "chat-pin", "chat-unpin"]) write(id);
  return state;
}
