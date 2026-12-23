import { defineGroupSkill } from "axi-site-kit";

/** What the two generated skills say about this group. */
export default defineGroupSkill({
  start: ["pub list", "pub posts", "pub subscribe"],
  sections: [
    { heading: "Publications", body: "A publication is its short name (`importai`), its address or its number. `pub posts` lists and searches its archive, `pub recommends` has what it recommends, `pub lists` the lists it keeps. `pub subscribe` takes the free subscription; paying is for the owner, in the browser. `pub emails-off` stops the e-mails, and Substack then shows a free subscription nowhere until `pub emails-on`." },
  ],
  files: [
    { fact: "A publication, its archive, lists, subscriptions", file: "`src/features/pub/commands.ts`" },
    { fact: "From a name to a number", file: "`ofPub` and `spaceFor` in `src/refs.ts`" },
  ],
  facts: [
    { fact: "Substack gives at most 20 publications of a list and has no second part", reliesOn: "`oneList` in `src/features/pub/commands.ts`" },
    { fact: "`/recommendations/from/<id>` leaves out what the account subscribes to; the list `0` has it", reliesOn: "`recommendations` in `src/features/pub/commands.ts`" },
    { fact: "A subscription needs the account's e-mail address, which the settings page carries", reliesOn: "`my-address` in `src/features/pub/api.ts`" },
    { fact: "A free subscription without e-mails is missing in every list", reliesOn: "`emails-off` in `src/features/pub/commands.ts`" },
  ],
});
