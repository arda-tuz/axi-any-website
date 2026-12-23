import type { Fake } from "axi-site-kit/testing";
import { ANN, BO, connection, deskOf, NEWS, POEM, POLL, threadOf, type Json, type Threads } from "../../../test/e2e/threads.ts";

/** Communities: what one is, its posts and members, joining and leaving. */
export default function install(fake: Fake): Threads {
  const { world, read, write } = deskOf(fake);
  const viewer = (): Json => ({ user: { id: "1", profile_tags: { edges: world.joined.map((id) => ({ node: world.tag(id) })) } } });
  const named = (name: string): Json => Object.values(world.communities).find((one) => one.name === name);
  read("communities-page", () => ({ viewer: viewer(), xdt_community_discovery_connection: connection(Object.keys(world.communities).map((id) => world.tag(id))) }));
  read("communities-find", ({ query }) => ({
    xdt_text_app_tags_search: connection([
      ...Object.values(world.communities).filter((one) => `${one.name} ${one.tag_cluster_name}`.toLowerCase().includes(query.toLowerCase())).map((one) => ({ is_community: true, entity: { id: one.id, display_text: one.name }, tag_info: one })),
      { is_community: false, entity: { id: "7999", display_text: query }, tag_info: { id: "7999", tag_cluster_name: "", posts_with_tag_count: null, users_with_tag_count: 0 } },
    ]),
  }));
  read("communities-posts", ({ tagID, after, recent }) => ({ searchResults: { tag_info: world.tag(tagID), ...connection((recent ? [POLL, POEM] : [POEM, POLL]).map((code) => ({ __typename: "XDTSearchThread", thread: threadOf(world.post(code)) })), { after, size: 1 }) } }));
  read("communities-members", ({ after }) => ({ tagData: { id: "7001", community_members_connection: connection([ANN, BO, NEWS].map((id) => world.person(id)), { after, size: 2 }) } }));
  write("communities-join", ({ tag_name }) => {
    world.joined.push(named(tag_name).id);
    return { data: { added: true, user: viewer().user } };
  });
  write("communities-set", ({ profile_tags }) => {
    world.joined = profile_tags.map((name: string) => named(name).id);
    return { data: viewer() };
  });
  return world;
}
