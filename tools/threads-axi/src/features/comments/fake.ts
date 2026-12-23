import type { Fake } from "axi-site-kit/testing";
import { codeOf } from "../../format.ts";
import { connection, deskOf, PINNED, POEM2, type Threads } from "../../../test/e2e/threads.ts";

/** The replies behind the first part, which the shared "post-below" gives. */
export default function install(fake: Fake): Threads {
  const { world, read } = deskOf(fake);
  read("comments-next", ({ postID, after, sortOrder }) => {
    const code = codeOf(postID);
    const direct = world.codes((post, one) => post.answers === code && !post.waits && one !== POEM2 && one !== PINNED);
    if (sortOrder === "TOP") direct.reverse();
    return { media: { id: postID, text_post_app_info: { id: postID, direct_replies: connection(direct.map((one) => world.conversation(one)), { after, size: 2 }) } } };
  });
  return world;
}
