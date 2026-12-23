import { defineGroupSkill } from "axi-site-kit";

/** What the two generated skills say about this group. */
export default defineGroupSkill({
  start: ["people view", "people posts", "people follow"],
  sections: [
    { heading: "People", body: "A person is `@name`; `me` is the owner. Following a private account sends a request. `people bell` works only for people the owner follows. Block and restrict hold on Instagram too, because both share their accounts." },
  ],
  files: [
    { fact: "The profile", file: "`src/features/people/profile.ts`" },
    { fact: "Its tabs and the files of a person", file: "`src/features/people/tabs.ts`" },
    { fact: "Followers, following, blocked, restricted, requests", file: "`src/features/people/network.ts`" },
    { fact: "Follow, mute, block, restrict, the bell", file: "`src/features/people/relations.ts`" },
    { fact: "From a name to a number", file: "`src/refs.ts`" },
  ],
  facts: [
    { fact: "After a block Threads answers the name of the person as if nobody had it; by number it still answers", reliesOn: "`loadPerson` in `src/refs.ts` looks among the blocked ones" },
    { fact: "In the followers of a big account the search ignores the words and gives the first fifty", reliesOn: "`--find` in `src/features/people/network.ts` picks by itself" },
    { fact: "Threads names only some of the followers of a big account", reliesOn: "`it counts` in `src/listing.ts`" },
  ],
});
