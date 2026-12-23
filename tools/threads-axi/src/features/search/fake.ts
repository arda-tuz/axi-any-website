import type { Fake } from "axi-site-kit/testing";
import { connection, deskOf, threadOf, type Threads } from "../../../test/e2e/threads.ts";

/** The search page: posts by their words, people by name, and what the box suggests. */
export default function install(fake: Fake): Threads {
  const { world, read } = deskOf(fake);
  read("search-posts", ({ query, recent, after }) => {
    const codes = world.codes((post) => post.text.toLowerCase().includes(query.toLowerCase()) && !post.archived);
    if (!recent) codes.reverse();
    const topic = Object.values(world.communities).find((one) => one.name === query);
    return { searchResults: { tag_info: topic ? world.tag(topic.id) : null, ...connection(codes.map((code) => ({ __typename: "XDTSearchThread", thread: threadOf(world.post(code)) })), { after, size: 2 }) } };
  });
  read("search-people", ({ query }) => ({ xdt_api__v1__users__search_connection: connection(Object.keys(world.people).filter((id) => world.people[id].username.includes(query)).map((id) => world.person(id))) }));
  read("search-words", ({ query }) => ({ xdt_api__v1__text_feed__keyword_search: { keywords: query === "her" ? [{ name: "herbs", post_count_recent: 37, tag_community_info: { id: "7001" } }, { name: "herring", post_count_recent: 0, tag_community_info: null }] : [] } }));
  return world;
}
