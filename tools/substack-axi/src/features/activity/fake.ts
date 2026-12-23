import type { Fake } from "axi-site-kit/testing";
import { ANN, BO, COMMENT, DAY, deskOf, MINT, OWN, REPLY, type Json, type Substack } from "../../../test/e2e/substack.ts";

/** Three things happened: a like by two people, an answer, a follower. The numbers of what is new, and what marks them as seen. */
export interface ActivityState {
  world: Substack;
  fresh: number;
}
export default function install(fake: Fake): ActivityState {
  const { world, read, write } = deskOf(fake);
  const state: ActivityState = { world, fresh: 3 };
  const item = (n: number, type: string, people: number[], more: Json = {}): Json => ({ item_key: `${type}-${n}`, type, created_at: DAY(n), updated_at: DAY(n), recent_sender_ids: people, recent_sender_display_names: people.map((id) => world.people[id].name), sender_count: people.length, comment_id: null, target_comment_id: null, target_post_id: null, ...more });
  read("activity", ({ query }) => {
    const all = [item(20, "note_like", [ANN, BO], { target_comment_id: OWN, sender_count: 5 }), item(19, "note_reply", [ANN], { comment_id: REPLY, target_comment_id: OWN }), item(18, "comment_like", [BO], { target_comment_id: COMMENT, target_post_id: MINT }), item(17, "follow", [BO])];
    const from = Number(query.cursor ?? 0);
    return { activityItems: all.slice(from, from + 3), more: from + 3 < all.length, nextCursor: from + 3 < all.length ? String(from + 3) : null, users: [ANN, BO].map((id) => world.by(id)), comments: [OWN, REPLY, COMMENT].map((id) => world.note(id)), posts: [world.post(MINT)] };
  });
  read("activity-unread", () => ({ count: state.fresh, max: false, lastViewedAt: DAY(16) }));
  read("messages-unread", () => ({ unreadCount: 2, pubChatUnreadCount: 1, pendingInviteCount: 4 }));
  write("activity-seen", () => ((state.fresh = 0), { count: 0, max: false, lastViewedAt: DAY(21) }));
  return state;
}
