import { defineGroupSkill } from "axi-site-kit";

/** What the two generated skills say about this group. */
export default defineGroupSkill({
  sections: [
    {
      heading: "People and all of their posts",
      body: "`x-axi people <@name, link, id:<number> or me>` opens a profile with its numbers and your relation to it. Its tabs are commands: `people posts` (own posts, threads, quotes), `replies` (each below the post it answers), `reposts`, `media` (one row per file, `--videos` for the videos), `articles`, `highlights`. All take `--limit N` across X's pages, `--after` to go on, and `--all`. X's tabs stop without a word (after about 2000 posts); the output then says `reached`, how many posts X counts, and the command that goes on below: `people posts <person> --until <day>`, which reaches back to the first post; `--since` and `--until` also read any span of days. List text is cut at 280 characters: `--full` prints every word and all attachment addresses, `--fields at,text,likes` keeps a long list short. `people download` saves the media.",
    },
    {
      heading: "Who follows whom, mute, block",
      body: "`people followers <person>` lists followers (`--verified`, `--known` for those you follow), `people following <person>` whom they follow; for your own account the person is `me`; `people affiliates <organisation>` the accounts that belong to it. `--limit N` and `--all` read page by page; an account with many followers does not fit in one run (50 requests in 15 minutes, 50 people each). `people mute`, `bell <person> on`, `hide-reposts <person> on` and their undo read the state before and after. `people muted`, `blocked` and `requests` are your own lists. A block ends the follow in both directions for good, and X refuses the unblock over HTTP: `people unblock` prints the steps for a browser. `remove-follower` and `refuse` have no undo. While you block somebody, X shows you nothing of them; an empty list then says `why_nothing`.",
    },
  ],
  files: [
    { fact: "The tabs, the search by days, media and its download", file: "`src/features/people/lists.ts`" },
    { fact: "Followers, following, muted, blocked, requests", file: "`src/features/people/network.ts`; one row per person, shared with other groups: `src/people-list.ts`" },
    { fact: "Mute, block, remove a follower, bell, hide reposts, accept, refuse", file: "`src/features/people/relations.ts`" },
    { fact: "Profile, about, follow, unfollow", file: "`src/features/people/profile.ts`" },
  ],
  facts: [
    { fact: "A profile tab ends after 100 pages (about 2000 posts) although the account has more; the search `from:<name> since_time: until_time:` reaches all of them, 50 requests in 15 minutes", reliesOn: "`--until` of `people posts` and `people replies`" },
    { fact: "X repeats the pinned post on every page of the tab Posts", reliesOn: "`places` in `src/features/people/lists.ts`" },
    { fact: "An unknown account answers `{}` with status 200, a suspended one `UserUnavailable`", reliesOn: "`readUser` in `src/person.ts`" },
    { fact: "The page draws the Message button also for an account whose inbox is closed; Chat itself then refuses with `InboxClosed`, as `can_dm` says", reliesOn: "`can_message` in `people view`" },
    { fact: "Lists of people carry X's end mark on every page; only the cursor `<place>|<time>` with the place 0 is the end", reliesOn: "`timeline` in `src/timeline.ts`" },
    { fact: "`notifications` and `want_retweets` of a profile are false for every account that is not followed", reliesOn: "`flip` in `src/features/people/relations.ts`, `standing` in `src/features/people/profile.ts`" },
    { fact: "X takes a block over HTTP and answers the unblock with 404 `that page does not exist`; it works in the page", reliesOn: "`unblock` in `src/features/people/relations.ts`" },
    { fact: "The answer of follow and unfollow tells the state before the call", reliesOn: "the read-back of both" },
  ],
});
