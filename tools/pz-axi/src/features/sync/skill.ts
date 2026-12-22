import { defineGroupSkill } from "axi-site-kit";

/** What the two generated skills say about this group. */
export default defineGroupSkill({
  start: ["sync run"],
  sections: [
    {
      heading: "A mirror of a class on disk",
      body: "`__BIN__ sync --out <folder>` writes a class as files: `index.md`, `posts/@N.md` (the post with its answers and followups), the files beside them, `resources.md` and `resources/`. A second run fetches only what changed. It marks nothing read: posts whose reading would leave a mark are named and left out (`--mark-read` takes them too). Editing an old followup, or a helpful mark on it, does not move the post in the feed, so only `--fresh` (reads every post again) sees that change. For many questions about one class, sync once and search the folder.",
    },
  ],
  files: [{ fact: "The mirror of a class", file: "`src/features/sync/`, `src/post-markdown.ts`, `src/class-posts.ts`" }],
});
