import { defineGroupSkill } from "axi-site-kit";

/** What the two generated skills say about this group. */
export default defineGroupSkill({
  start: ["settings notifications", "settings profile"],
  sections: [
    { heading: "Settings", body: "`settings` lists the switches, `settings notifications` what comes by e-mail and on the phone, `settings feed` and `settings topics` what the feed shows more and less of; each has its command to change it. `settings phrase` mutes a word. The account itself (e-mail address, password, picture, closing it) is not part of this tool." },
  ],
  files: [
    { fact: "Switches, notifications, feed, profile", file: "`src/features/settings/commands.ts`" },
  ],
  facts: [
    { fact: "A change of the profile sends only what changes; an empty bio empties it", reliesOn: "`profile` in `src/features/settings/commands.ts`" },
  ],
});
