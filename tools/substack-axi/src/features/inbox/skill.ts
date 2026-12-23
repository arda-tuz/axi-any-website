import { defineGroupSkill } from "axi-site-kit";

/** What the two generated skills say about this group. */
export default defineGroupSkill({
  start: ["inbox list", "inbox saved"],
  sections: [
    { heading: "Inbox and saved", body: "`inbox` lists the posts that arrived in Substack's order Priority, which is not by time; `--sort recent` gives the newest first. Each row says how far it was read; `--tab` gives the history, the archived and the paid ones. `inbox saved` lists everything that was saved. Reading a post here does not mark it as seen." },
  ],
  files: [
    { fact: "Inbox, history, saved, archive", file: "`src/features/inbox/commands.ts`" },
  ],
  facts: [
    { fact: "The page marks posts as seen with a request of its own (`/inbox/seen`, `/posts/<id>/seen`); no GET does it", reliesOn: "the promise that reading marks nothing" },
    { fact: "Archiving names a post `post:<id>` and answers 200 without a body", reliesOn: "`archive` in `src/features/inbox/commands.ts`" },
  ],
});
