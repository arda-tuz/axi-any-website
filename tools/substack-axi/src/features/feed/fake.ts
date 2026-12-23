import type { Fake } from "axi-site-kit/testing";
import { ANN, BO, DAY, deskOf, HERBS, KEEL, MINT, NOTE, REMARK, SAGE, type Json, type Substack } from "../../../test/e2e/substack.ts";

/** The tab For you has two pages of mixed things, Following one item, the topic Food a leaderboard and a post. */
export const THREAD = "20000000-0000-4000-8000-000000000001";
export default function install(fake: Fake): Substack {
  const { world, read, write } = deskOf(fake);
  const because = (type: string, ...people: number[]): Json => ({ context: { type, timestamp: DAY(19), users: people.map((id) => world.by(id)) } });
  read("feed-tabs", () => ({ tabs: [{ id: "for-you", name: "For you", type: "base" }, { id: "subscribed", name: "Following", type: "secondary" }, { id: "14", name: "Food & Drink", type: "category", slug: "food" }] }));
  read("feed", ({ query }) => {
    const { tab, type, cursor } = query;
    if (tab === "subscribed" && type === "secondary") return { items: [world.postItem(SAGE)], nextCursor: null };
    if (tab === "14" && type === "category") return { items: [{ type: "categoryLeaderboard" }, world.postItem(MINT)], nextCursor: null };
    if (cursor) return { items: [world.postItem(KEEL), world.noteItem(REMARK, { post: world.post(MINT), publication: world.pub(HERBS) })], nextCursor: null };
    return {
      items: [world.noteItem(NOTE, because("comment_restack", ANN, BO)), { type: "userSuggestions" }, world.postItem(MINT, because("post_like", ANN)), { entity_key: "chat-1", type: "chat", community_post: { id: THREAD, body: "What grows on your sill?", created_at: DAY(18), user: world.by(ANN), publication_id: HERBS, comment_count: 5, reaction_count: 6 } }],
      nextCursor: "page-2",
    };
  });
  write("feed-hide", () => ({ hidden: true }));
  write("feed-unhide", () => ({ deleted: true }));
  return world;
}
