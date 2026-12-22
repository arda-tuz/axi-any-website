import { defineGroupSkill } from "axi-site-kit";

/** What the two generated skills say about this group. */
export default defineGroupSkill({
  start: ["post-read view", "post-read timeline", "post-read draw"],
  sections: [
    {
      heading: "Reading a post leaves its unread mark as it was",
      body: [
        "Opening a post on Piazza marks it read. `__BIN__ post-read view <post>` (also `__BIN__ post-read <post>`), `timeline`, `history`, `draw`, `link --followups` and `download` keep the mark: a read post costs 2 requests, an unread one 3 (the tool marks it unread again and says so in `read_state`). An updated post (changed since it was read) is not read: its mark cannot be put back.",
        "In a class that no longer lets the account mark posts unread (an inactive class), an unread post is NOT read: the command fails with the site's sentence and says to add `--mark-read`, which opens the post as the page does and leaves it read. Decide that, do not add it by habit.",
        "`mark-unread` and `mark-read` change the mark on purpose; both take a post number or a post id and are a no-op when the post already is so.",
      ].join("\n\n"),
    },
    {
      heading: "What happened on a post, and what can be done with it",
      body: [
        "`view` ends with `actions`: everything this account can do with the post now, each as a ready command, and `unavailable`: what the site refuses here, with the reason. Its header has the post's place in the feed (`position`, `above`, `below`), its favorites, who endorsed it, the account's own marks and, for a private post, to whom it went.",
        "`timeline <post>` tells every change and reply in time order with `last_activity`; `history <post>` shows the versions of the post side by side, `history <post> --answer students|instructors` those of an answer, each with what changed (`[-out-]`, `{+in+}`).",
        "`draw <post> --out <file.html>` writes the post as one HTML file that opens without network: formulas typeset, code coloured, pictures inside. `--pdf` and `--png` add a print by a Chromium-family browser of the machine (`PZ_AXI_BROWSER` names one); without a browser the HTML is still written.",
      ].join("\n\n"),
    },
    {
      heading: "Post, followup and file references",
      body: "Followups are numbered as the page numbers them: `@59_f1`, and `@59_if1` for an instructors-only followup; `link --followups` gives each one's id and address. A file linked in a post, an answer or a followup shows as `[image: name]` or `[file: name]` in the text and in the `files` list, and `__BIN__ post-read download <post> [names...] --out <folder>` saves it.",
    },
  ],
  files: [{ fact: "Post reading, read state, files and similar posts", file: "`src/features/post-read/`" }],
});
