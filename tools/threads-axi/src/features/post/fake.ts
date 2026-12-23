import type { Fake } from "axi-site-kit/testing";
import { codeOf } from "../../format.ts";
import { ANN, BO, connection, deskOf, NEWS, type Json, type Threads } from "../../../test/e2e/threads.ts";

/** The page of a post: what stands above it, how often it was seen, and the panel of who did something with it. */
export default function install(fake: Fake): Threads {
  const { world, read } = deskOf(fake);
  read("post-above", ({ postID }) => {
    const chain: string[] = [];
    for (let code: string | undefined = codeOf(postID); code; code = world.posts[code]?.answers) chain.unshift(code);
    return { media: { id: postID, pk: postID, text_post_app_info: { id: postID, is_reply: chain.length > 1, containing_thread: { posts: connection(chain.map((code) => world.post(code))), post_ids: { edges: [] } } } } };
  });
  read("post-views", ({ postID }) => ({ media: { id: postID, text_post_app_info: { id: postID, impression_count: world.posts[codeOf(postID)]?.views ?? null } } }));
  // Threads names fewer people than it counts.
  const row = (id: string, content = "", code = ""): Json => {
    const person = world.person(id);
    return { __typename: "THFeedbackHubItem", pk: code ? world.post(code).pk : person.pk, actor: person, extra: { content, context: person.full_name, title: person.username }, timestamp: 1_794_300_000 };
  };
  read("post-activity", ({ tab_type }) => ({ feedback_hub_tab_items: connection(tab_type === "quote" ? [row(BO, "A ship is a garden that floats", "DShip000004")] : tab_type === "repost" ? [row(NEWS), row(BO)] : [row(BO), row(ANN), row(NEWS)]) }));
  return world;
}
