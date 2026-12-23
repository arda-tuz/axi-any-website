import { defineGroupSkill } from "axi-site-kit";

/** What the two generated skills say about this group. */
export default defineGroupSkill({
  start: ["messages list", "messages view", "messages send"],
  sections: [
    { heading: "Messages", body: "`messages` lists conversations and chats, `messages view @name` or `dm-...` reads one, newest first. Reading marks nothing. Writing, editing, reacting, pinning, muting and answering a request go through the browser: the command checks everything and prints the call. Deleting an own message, taking a reaction back, unpin, unmute and leaving work at once. A message to somebody who does not know the owner arrives as a request." },
  ],
  files: [
    { fact: "Conversations, messages, requests", file: "`src/features/messages/commands.ts`" },
    { fact: "Why a step goes to the page", file: "`src/by-page.ts`" },
  ],
  facts: [
    { fact: "Every POST below `/api/v1/messages/dm/` answers 403 with an empty error when it does not come from the page; the DELETEs do not", reliesOn: "the hand-overs in `src/features/messages/commands.ts`" },
    { fact: "Substack offers Edit only in a conversation the other side has accepted", reliesOn: "`messages edit`" },
  ],
});
