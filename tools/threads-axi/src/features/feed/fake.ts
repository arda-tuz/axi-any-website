import type { Fake } from "axi-site-kit/testing";
import { codeOf } from "../../format.ts";
import { ANN, BO, CEM, connection, deskOf, FILM, ME, NEWS, POEM, POEM2, POLL, SHIP, threadOf, type Threads } from "../../../test/e2e/threads.ts";

/** Home: two parts of For you, with a box of people between the posts; Following; and the posts the account hides. */
export default function install(fake: Fake): Threads {
  const { world, read, write } = deskOf(fake);
  const hidden = new Set<string>();
  read("feed", ({ variant, after }) => {
    const thread = (code: string, ...posts: unknown[]): unknown[] => (hidden.has(code) ? [] : [{ __typename: "THFeedItem", text_post_app_thread: threadOf(...posts), suggested_users: null }]);
    const box = { __typename: "THFeedItem", text_post_app_thread: null, suggested_users: { id: "box", title: "Suggested for you", suggestion_cards: [NEWS, CEM].map((id) => ({ user_card: { user: world.person(id) } })) } };
    const all = variant === "following" ? thread(SHIP, world.post(SHIP)) : [...thread(POEM, world.post(POEM), world.post(POEM2)), box, ...thread(FILM, world.repostOf(FILM, BO, 1_795_000_000)), ...thread(POLL, world.post(POLL)), ...thread(SHIP, world.post(SHIP))];
    return { feedData: { ...connection(all, { after, size: 3 }), pagination_source: "text_post_feed_threads" } };
  });
  const order = (): string[] => [...world.tabs, ...Object.keys(world.feeds).filter((id) => (world.feeds[id].by === ME || world.feeds[id].followed) && !world.tabs.includes(id))];
  const TIMELINES: Record<string, [string, string]> = { "18100000000000001": ["For you", "for_you"], "18100000000000002": ["Following", "following"], "18100000000000003": ["Ghost posts", "ghost_posts"] };
  read("feed-tabs", () => ({ xdt_text_app_all_followed_interest_feeds: { interest_feeds: order().map((id) => ({ id, feed_name: TIMELINES[id]?.[0] ?? world.feedName(id), feed_type: TIMELINES[id]?.[1] ?? "composite_list", added_topics: { total_topics_count: world.feeds[id]?.topics.length ?? 0 }, added_users: { total_user_count: world.feeds[id]?.people.length ?? 0 }, tag_community_info: null })) } }));
  write("feed-arrange", ({ interest_feed_ids }) => {
    world.tabs = interest_feed_ids;
    return { xdt_text_app_update_interest_feeds_positions: { interest_feeds: order().map((id) => ({ id, feed_name: TIMELINES[id]?.[0] ?? world.feedName(id) })) } };
  });
  write("feed-hide", ({ m_pk, a_pk }) => (a_pk === ANN || a_pk === BO ? void hidden.add(codeOf(m_pk)) : undefined));
  write("feed-unhide", ({ m_pk }) => void hidden.delete(codeOf(m_pk)));
  write("feed-reason");
  return world;
}
