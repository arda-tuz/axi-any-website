import { defineGroupSkill } from "axi-site-kit";

/** What the two generated skills say about this group. */
export default defineGroupSkill({
  start: ["manage options", "manage pin", "manage archive"],
  sections: [
    { heading: "Own posts", body: "`manage options <post>` changes who can reply and quote after publishing, and with `--approval on` replies wait: `manage pending` lists them, `manage approve` and `manage ignore` answer them. A post in the archive can be read, brought back or deleted, nothing else." },
  ],
  files: [
    { fact: "The menu of an own post and of the replies below it", file: "`src/features/manage/commands.ts`" },
  ],
  facts: [
    { fact: "An archived post answers no request for one post; it stands in the archive only", reliesOn: "`inArchive` and `loadAny` in `src/refs.ts`" },
    { fact: "The options of a post are sent both at once, so the one not named is read first", reliesOn: "`options` in `src/features/manage/commands.ts`" },
    { fact: "The rows of `manage pending` were never seen live: nobody replies to this account", reliesOn: "`pending` in `src/features/manage/commands.ts`" },
    { fact: "Threads hides only replies of others: for an own one it says `Cannot hush this post.`", reliesOn: "`hideReply` in `src/features/manage/commands.ts`" },
  ],
});
