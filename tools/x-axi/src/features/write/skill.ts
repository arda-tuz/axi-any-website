import { defineGroupSkill } from "axi-site-kit";

/** What the two generated skills say about this group. */
export default defineGroupSkill({
  sections: [
    {
      heading: "Post, thread, quote, comment, delete",
      body: "X publishes a new post only when it comes from its own page. So `x-axi write post`, `write thread`, `write quote` and `write comment` send nothing: they check the text against the length this account may write, the files against X's rules and the post that is answered or quoted, then print the exact text, the page with the composer filled in, the steps for a browser and the command that reads the result back, and exit with 1 (`code: NEEDS_BROWSER`). `write post` also takes `--poll`, `--who-can-reply` and `--community`. Nothing is posted until the steps are done; post once: the printed `batch` does it in one browser call and answers `made: <address>`. The lists show a new post only after about 15 seconds: until then the newest one there is an OLDER post, so never take an id by its place. `write delete <post>` works here at once; there is no undo.",
    },
  ],
  files: [
    { fact: "How X counts the length of a text", file: "`src/post-text.ts`" },
    { fact: "Which files X takes", file: "`src/features/write/files.ts`" },
    { fact: "The checks, the steps and the delete", file: "`src/features/write/commands.ts`" },
  ],
  facts: [
    { fact: "`https://x.com/compose/post` takes `text`, `quote_tweet_id` and `in_reply_to`", reliesOn: "`page` of the `write` commands" },
    { fact: "A Premium account has the right `subscriptions_feature_1014` (25,000 characters) and `subscriptions_long_video_upload`; without them 280 characters, 140 s and 512 MB", reliesOn: "`readRights` in `src/post-text.ts`" },
    { fact: "`limited_action_results` of a post names what this account may not do: `Reply`, `QuoteTweet`", reliesOn: "the refusals of `write comment` and `write quote`" },
  ],
});
