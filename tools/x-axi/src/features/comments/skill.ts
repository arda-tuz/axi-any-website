import { defineGroupSkill } from "axi-site-kit";

/** What the two generated skills say about this group. */
export default defineGroupSkill({
  start: ["comments download"],
  sections: [
    {
      heading: "Comments",
      body: "`x-axi comments <post>` prints the comments of a post with the replies X shows below them, whole, each with its attachments, link boxes and quoted posts in `attached`. `level` and `answers` say what a row answers. The head of the output says how many replies X counts, how many are printed so far and whether the end was reached. `--all` reads to the end: every nested reply, the comments behind \"Show probable spam\" and those the author hid, marked in `shown_as`; it takes about a second per request, half a minute for 150 comments. For a post with thousands of comments read pages instead (`--limit` counts rows, nested replies too; then the `--after` line it prints). `--sort recent|liked` changes the order. A comment is a post: `x-axi comments <comment>` lists the replies to it, `x-axi post <comment>` prints it alone. `x-axi comments download <post> --out <folder>` saves the attachments of the comments it reads.",
    },
  ],
  files: [
    { fact: "Reading comments to the end: pages, nested replies, probable spam, limits, the `--after` mark", file: "`src/features/comments/read.ts`" },
  ],
  facts: [
    { fact: "X counts only direct replies to a post in `reply_count`, the author's own next post of a thread among them, and counts replies it does not show (deleted, protected, withheld)", reliesOn: "the lines `x_counts`, `printed` and `end`" },
    { fact: "Below the last comments X sends \"Discover more\" (`tweetdetailrelatedtweets-`), posts from elsewhere in the same form as comments", reliesOn: "`src/talk.ts` leaves them out" },
    { fact: "`TweetDetail` allows 300 requests in 15 minutes, the owner's browser included; one command takes at most 150", reliesOn: "`stopped_early`" },
    { fact: "Sorted by time or likes X sends no probable spam section, and some of those comments are missing", reliesOn: "the default order for `--all`" },
  ],
});
