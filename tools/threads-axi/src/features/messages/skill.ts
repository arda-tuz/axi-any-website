import { defineGroupSkill } from "axi-site-kit";

/** What the two generated skills say about this group. */
export default defineGroupSkill({
  start: ["messages list", "messages read", "messages send"],
  sections: [
    { heading: "Messages", body: "`messages read @name` reads a conversation, newest first, and marks nothing. A message to somebody who does not follow the owner arrives as a request. Threads searches names, not what was written." },
  ],
  files: [
    { fact: "Conversations and messages", file: "`src/features/messages/commands.ts`" },
  ],
  facts: [
    { fact: "The number of a message holds a `$`, which a shell replaces: printed commands quote it", reliesOn: "`word` in `src/listing.ts`" },
    { fact: "A person has a second number for messages, `interop_messaging_user_fbid`", reliesOn: "`threadOf` in `src/features/messages/commands.ts`" },
    { fact: "Opening a conversation with somebody makes an empty one that nobody sees", reliesOn: "`threadOf` in `src/features/messages/commands.ts`" },
  ],
});
