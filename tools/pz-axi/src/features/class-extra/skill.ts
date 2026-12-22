import { defineGroupSkill } from "axi-site-kit";

/** What the two generated skills say about the class-extra group. */
export default defineGroupSkill({
  start: ["class-extra reading-list", "class-extra live", "class-extra teammates"],
  sections: [
    {
      heading: "Class extras: groups, polls, the reading list, Live Q&A, teammates, statistics",
      body: [
        "`__BIN__ class-extra groups` is the class profile's Groups tab (the account's membership, the Join and Drop Group buttons as the page offers them); `group-join` / `group-leave` change the account's own membership (a student only when the class lets students do it); `post-write create --to group:<name>` posts to one of the account's groups (`--to group:all` is the page's \"All my groups\": one post per group of the class). A group's posts are filed under a folder named after the group (`feed list --folder <group>`), and Hide Group Posts is `feed list --filter hide-group-posts`.",
        "`class-extra poll <post>` shows a poll as the open post does (choices, the account's vote, when it closes, the results as far as the page shows them to this account); `poll-vote <post> <choice...>` votes, a choice by its number or text. Polls and `class-extra stats` (the Statistics tab) are paid features: a class without the licence shows only a notice, which `stats` prints as FORBIDDEN.",
        "`class-extra reading-list` is the feed's Reading List filter (required and expiring entries, and for a student whether each is confirmed); `reading-confirm` is the student's \"I've read this\", `reading-unconfirm` \"Add back to reading list bin\".",
        "`class-extra live` lists the Live Q&A sessions, the running one first, each with its questions by upvotes; the class feed leaves out the questions of ended sessions, so this is the only list of them. `live-upvote <post>` upvotes a question of the running session: there is no undo.",
        "`class-extra teammates` is the teammate search (the Search for Teammates! post): every request with its responses. `teammate-respond` answers an open request with the account's name and email unless `--name` / `--email` are given, and `teammate-unrespond` deletes the account's own response; `teammate-status`, `teammate-edit` change the account's own request; `teammate-add` posts one, which the site can close but never delete.",
        "Commands that open a post (`poll`, `poll-vote`, `live-upvote`) keep its read state, as `post-read view` does; an updated post is not opened unless `--mark-read` is given. Listing (`live`, `reading-list`, `teammates`, `groups`) marks nothing read.",
      ].join("\n\n"),
    },
  ],
  files: [{ fact: "Class groups, polls, the reading list, Live Q&A, the teammate search and class statistics", file: "`src/features/class-extra/`" }],
  facts: [
    { fact: "The class's groups, whether students may join them, its licence and the account's role and groups are read from window.USER of the class page (`networks[].config.class_sections`, `networks[].licensing`, `can_admin`, `config.feed_groups`)", reliesOn: "class-page" },
    { fact: "The Live Q&A filter answers the class's sessions (`live.sessions`, `live.current`) next to its questions; the Reading List filter gives each entry `mr`, `mrp`, `mrx` and `mru`", reliesOn: "posts-filter" },
    { fact: "`network.add_response` answers the new response's id and `network.add_group` the new request's id; the page offers no way to delete a request, only to close it", reliesOn: "class-extra-teammate-respond" },
  ],
});
