import { defineGroupSkill } from "axi-site-kit";

/** What the two generated skills say about this group. */
export default defineGroupSkill({
  start: ["chat list", "chat view"],
  sections: [
    { heading: "Chats of publications", body: "A publication's chat is a channel (`ch-...`) of threads (`cp-...`) with replies (`cr-...`); `messages list` shows the chats of the owner's publications. `chat list <channel>` lists the threads, also by the name of the publication (`chat list sebastianraschka`), `chat view <thread>` reads one with its replies. Some threads and most replies are for paying readers: the output says so instead of showing an empty list. Reactions have names, not signs: `chat reactions --search heart`." },
  ],
  files: [
    { fact: "Channels, threads, replies, reactions, search", file: "`src/features/chat/commands.ts`" },
  ],
  facts: [
    { fact: "`/chat/<number of the publication>` leads to `/chat/group/<channel>`; no endpoint gives the channel of a publication", reliesOn: "`channelOf` in `src/features/chat/commands.ts`" },
    { fact: "Replies of a thread for paying readers answer 402", reliesOn: "`read` in `src/features/chat/commands.ts`" },
    { fact: "The search of a chat calls a thread `community_post` and a reply `community_comment`", reliesOn: "`search` in `src/features/chat/commands.ts`" },
    { fact: "Substack keeps a reaction with an unknown name without a word", reliesOn: "`signOf` in `src/refs.ts`" },
  ],
});
