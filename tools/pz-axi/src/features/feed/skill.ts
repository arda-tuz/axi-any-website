import { defineGroupSkill } from "axi-site-kit";

/** What the two generated skills say about the feed group. */
export default defineGroupSkill({
  start: ["feed list", "feed glance", "feed search"],
  sections: [
    {
      heading: "How the class feed maps onto commands",
      body: [
        "The left column of Q&A is `__BIN__ feed` (`feed list`): the posts under the page's headings (Live Q&A while a session runs, Pinned, Today, Last Week, Week m/d - m/d) in the order the account saved, with the page's marks (unread, N updates since you last viewed this, private, the group of a group post, Instr, answers, upvotes of a live question, Added to reading list, unresolved followups).",
        "The Filters menu is `--filter <name>` and the folder bar is `--folder <name>` (one of them at a time, as on the page); `feed folders` lists the folders with their unread counts; the Search posts box is `feed search <text>`; the Drafts bin is `feed drafts` (the Scheduled bin: `instr-posting scheduled`).",
        "`--since <when>` and `--until <when>` keep a span of time (a date, a time, or an age: `2d`, `3h`) in the feed, a filter, a folder and a search; `--around <post>` shows one post with its neighbours. `count` is always `<shown> of <all>`, also in a cut list.",
        "The class landing (Class at a Glance) is `feed glance`, with the number of people online.",
        "None of these reads marks a post read: only opening a post does.",
        "`feed sort` and `feed set-option` save preferences of the account, for every class; `--sort` on `feed list` reads in another order without saving it. `feed mark-all-read` cannot be undone.",
      ].join(" "),
    },
  ],
  files: [{ fact: "The class feed, its filters, folders, search, drafts, preferences and the class landing", file: "`src/features/feed/`" }],
  facts: [
    { fact: "The saved sort and the four view options are read from window.USER.config of the class page (`feed.sort`, `feed_details`, `feed.icons`, `feed.followup_count`, `no_tips`)", reliesOn: "class-page" },
    { fact: "Most Activity and Least Activity are ordered by the page itself, by the length of each post's log; the site answers them in date order", reliesOn: "feed-rows" },
    { fact: "Only the first page of the feed (offset 0) carries the folders and the drafts", reliesOn: "feed-rows" },
  ],
});
