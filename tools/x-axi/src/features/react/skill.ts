import { defineGroupSkill } from "axi-site-kit";

/** What the two generated skills say about this group. */
export default defineGroupSkill({
  start: ["react likes"],
  sections: [
    {
      heading: "Like and repost",
      body: "`x-axi react like`, `unlike` and `unrepost` read the post first, send nothing when it is so already, and read it back. The author is told of a like. `react repost` cannot repost: X takes that from its own page only. It prints the page and the steps for a browser and exits with 1; run it again afterwards to check. `x-axi react likes` lists the posts the owner likes, the newest like first; X shows nobody else's likes and no time of liking.",
    },
  ],
  files: [{ fact: "Like, unlike, undo repost, the list of likes; what a repost needs", file: "`src/features/react/`" }],
  facts: [{ fact: "X answers an undo of a repost that does not exist with 200 and the post", reliesOn: "`react unrepost` reads the state itself instead of trusting the answer" }],
});
