import { defineGroupSkill } from "axi-site-kit";

/** What the two generated skills say about this group. */
export default defineGroupSkill({
  start: ["share list"],
  sections: [{ heading: "Sharing", body: "Invitations, roles and removals reach real people. The links (`share link <project> on`) let everybody in who has them." }],
  files: [
    { fact: "Members, invitations, links, requests", file: "`src/features/share/commands.ts`" },
  ],
  facts: [
    { fact: "An invitation that Overleaf does not send is answered with 200 and `invite: null` with an `error`", reliesOn: "`invite` in `src/features/share/commands.ts`" },
  ],
});
