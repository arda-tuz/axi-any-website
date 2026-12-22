import { defineGroupSkill } from "axi-site-kit";

/** What the two generated skills say about this group. */
export default defineGroupSkill({
  start: ["post-write create", "post-write edit"],
  sections: [
    {
      heading: "Writing posts reaches the class",
      body: [
        "`__BIN__ post-write create --summary <text> --body <text> --folders <a,b>` posts at once to everyone in the class (one request); `--to instructors` or `--to <user ids>` posts privately, `--attach <file>` uploads a file and links it in the details, `--draft <id>` posts a saved draft (`__BIN__ feed drafts` lists them). Try a write with `--dry-run` first: it shows the request and sends nothing.",
        "`--body` is Markdown as the page's editor takes it. `--text <text>` sends plain text instead: every character arrives as typed (`*`, `<`, `#` mean nothing; only `$$formula$$` is typeset, as the page does everywhere); `--to me` posts to the account alone.",
        "`edit`, `convert`, `history`, `delete` and `edit-draft` read the post first and send it with its current version number, so they are 2 requests; an edit that meets a newer version fails and changes nothing (run it again). What a write changed is in `changed` (before and after). Editing or converting a post marks it read for the account, as on the page.",
        "`delete` cannot be undone, and `duplicate` merges a question into another post for good: name the post with care. `files` lists the account's uploads of a class; `file-remove` takes one off that list, but the file stays downloadable where a post links it.",
      ].join("\n\n"),
    },
  ],
  files: [{ fact: "Posting, editing, deleting, drafts, uploads, history switch, convert and duplicate", file: "`src/features/post-write/`" }],
});
