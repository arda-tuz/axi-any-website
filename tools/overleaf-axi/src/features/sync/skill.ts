import { defineGroupSkill } from "axi-site-kit";

/** What the two generated skills say about this group. */
export default defineGroupSkill({
  start: ["sync pull", "sync push"],
  sections: [{ heading: "A project as a folder", body: "`sync pull <project> <folder>` once; then edit there with any tool and `sync push` (or `sync both`). Changes on both sides of one file are put together when they touch different lines; else nothing of that file is sent, `left` names the lines (`outcome` is `partial`, or `no-op` when nothing else was to do): `--mine` or `--theirs` decides these lines, and all other changes of both sides stay. A push types its changes into Overleaf's text as it is at that moment: what others write meanwhile stays and comes into the folder too. Deleted files are deleted on the other side only with `--delete`. `.overleafignore` names what stays here." }],
  files: [
    { fact: "The commands", file: "`src/features/sync/commands.ts`" },
    { fact: "What the folder remembers of the last run (`.overleaf-axi/`), merging, ignored files", file: "`src/features/sync/folder.ts`" },
  ],
  facts: [
    { fact: "The zip of the sources is made anew for each request and holds the text of this moment", reliesOn: "`src/features/sync/commands.ts`" },
    { fact: "An upload over a text undoes what somebody typed since that text was read, so a changed text goes over the live channel", reliesOn: "`change` in `src/features/sync/commands.ts`" },
  ],
});
