import type { Fake } from "axi-site-kit/testing";
import { codeOf } from "../../format.ts";
import { connection, deskOf, threadOf, type Threads } from "../../../test/e2e/threads.ts";

/** Likes, reposts and votes, and the list of the own likes. */
export default function install(fake: Fake): Threads {
  const { world, read, write } = deskOf(fake);
  read("react-likes", ({ after }) => ({ xdt_text_app_viewer: { user: null, liked_media: connection(world.codes((post) => post.liked).map((code) => threadOf(world.post(code))), { after, size: 1 }) } }));
  write("react-like", ({ mediaID }) => void (world.posts[codeOf(mediaID)].liked = true));
  write("react-unlike", ({ mediaID }) => void (world.posts[codeOf(mediaID)].liked = false));
  write("react-repost", ({ mediaID }) => void (world.posts[codeOf(mediaID)].reposted = true));
  write("react-unrepost", ({ mediaID }) => void (world.posts[codeOf(mediaID)].reposted = false));
  write("react-vote", ({ postID, voteIndex }) => {
    const { poll } = world.posts[codeOf(postID)];
    poll.tallies[voteIndex].count++;
    Object.assign(poll, { viewer_vote: voteIndex, viewer_can_vote: false });
    return { xdt_text_app_poll_vote: poll };
  });
  return world;
}
