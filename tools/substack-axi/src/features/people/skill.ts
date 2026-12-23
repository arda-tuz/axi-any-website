import { defineGroupSkill } from "axi-site-kit";

/** What the two generated skills say about this group. */
export default defineGroupSkill({
  start: ["people view", "people notes", "people posts"],
  sections: [
    { heading: "People", body: "A person is `@handle`, the address of their profile, or `<number>-<name>` as the lists of likes print it; `me` is the owner. `people view` says what is between the two, the tabs are `notes`, `posts`, `podcasts`, `replies`, `likes`, `reads`; the tab Chat is `chat list <their publication>`. `people notes` has their latest post on top, whatever its date. Following somebody and subscribing to their publication are two things: `people follow`, `pub subscribe`. The lists of followers need the browser." },
  ],
  files: [
    { fact: "Profiles, tabs, follow, mute, block", file: "`src/features/people/commands.ts`" },
  ],
  facts: [
    { fact: "`/user/<id>/subscriber-lists` stands behind a check for a browser", reliesOn: "`followers` in `src/features/people/commands.ts`" },
    { fact: "Mute and block are one endpoint with a `type`; taking either back is the same request", reliesOn: "`people-block` in `src/features/people/api.ts`" },
  ],
});
