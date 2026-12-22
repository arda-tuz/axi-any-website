import { defineGroupSkill } from "axi-site-kit";

/** What the two generated skills say about this group. */
export default defineGroupSkill({
  sections: [
    {
      heading: "The menu of a post",
      body: "`x-axi manage` changes what stands around a post: pin and highlight (own posts, everybody sees it on the profile), who can reply, hide a reply below an own post, mute or leave a conversation, ask for a community note. `manage hide-reply` can be seen by the author of the reply; `leave` and `note-request` cannot be undone. None of them has been sent to X from this tool yet, in neither direction: the dry run and the result name the `way_back`, first the command, then what to press in the page if X refuses it. Read the `outcome` with care.",
    },
  ],
  files: [{ fact: "Pin, Highlights, who can reply, hidden replies, muted and left conversations, note requests", file: "`src/features/manage/commands.ts`" }, { fact: "The words for who can reply", file: "`src/repliers.ts`" }],
  facts: [
    { fact: "Never sent live: these writes were read from the client code and tested against the fake only. When X changes nothing or answers 404, X may take them from its own page only, as it does with a repost", reliesOn: "`src/features/manage/api.ts`" },
    { fact: "The pinned post stands in the author of every own post (`pinned_items.tweet_ids_str`); everyone may reply when `conversation_control` is absent", reliesOn: "`pinnedOf` in `src/features/manage/commands.ts`, `src/repliers.ts`" },
  ],
});
