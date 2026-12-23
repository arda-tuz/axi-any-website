import { defineGroupSkill } from "axi-site-kit";

/** What the two generated skills say about this group. */
export default defineGroupSkill({
  start: ["post view", "post thread", "post look"],
  sections: [
    { heading: "A post", body: "`post view <post>` prints the post with what stands above it, the author's next posts, and the first replies with their level. `post look` puts pictures and video frames on one sheet and writes down what is said; every list of posts takes `--look` for the same. Listening takes up to as long as the videos are, which `post view` says beforehand; `--no-speech` leaves it out. The counts of a poll show after a vote or its end." },
  ],
  files: [
    { fact: "Reading a post, who liked it, its files", file: "`src/features/post/commands.ts`" },
    { fact: "The page of a post taken apart: posts above, own thread, replies", file: "`src/talk.ts`" },
    { fact: "Pictures and videos as sheets, speech as words", file: "`src/look.ts`" },
  ],
  facts: [
    { fact: "The panel of likes, reposts and quotes gives one part and has no next one; Threads counts more than it names", reliesOn: "`activity` in `src/features/post/commands.ts`" },
    { fact: "A post that is gone, private or archived answers `media: null`", reliesOn: "`loadPost` in `src/refs.ts`" },
  ],
});
