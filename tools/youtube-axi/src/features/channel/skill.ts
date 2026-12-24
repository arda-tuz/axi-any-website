import { defineGroupSkill } from "axi-site-kit";

/** What the two generated skills say about this group. */
export default defineGroupSkill({
  start: ["channel view", "channel videos", "channel subscribed"],
  files: [
    { fact: "A channel, its tabs, subscribing, the bell", file: "`src/features/channel/commands.ts`" },
  ],
  facts: [
    { fact: "Each tab of a channel has a fixed packed parameter; its order is a chip with a cursor of its own", reliesOn: "`TABS` in `src/features/channel/commands.ts`" },
    { fact: "The page of a channel holds the state of other channels beside its own", reliesOn: "`channel view` in `src/features/channel/commands.ts`" },
    { fact: "Subscribing carries the parameter of the page's button; without it the bell is switched off, and then only leaving and subscribing again brings it back", reliesOn: "`WITH_BELL` in `src/features/channel/commands.ts`" },
    { fact: "What the bell sends is taken from the page, not built here", reliesOn: "`channel bell` in `src/features/channel/commands.ts`" },
  ],
});
