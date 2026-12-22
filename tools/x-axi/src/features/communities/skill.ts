import { defineGroupSkill } from "axi-site-kit";

/** What the two generated skills say about this group. */
export default defineGroupSkill({
  start: ["communities feed", "communities read"],
  sections: [
    {
      heading: "Communities",
      body: "A community is a public group with rules and moderators: everybody reads it, members post in it. `x-axi communities` lists those the owner is in, `communities feed` the new posts of all of them, `communities read <community>` the posts of one (`--sort latest`, `--media`, `--query <words>`), `communities view` its rules and how to join, `communities members` its people. `communities find <words>` and `communities explore --topic <topic>` find others. A community is named by id, link, or the name of an own one. `communities join` and `leave` change a membership that everybody sees; neither was sent to X from this tool yet.",
    },
  ],
  files: [
    { fact: "Finding and reading communities", file: "`src/features/communities/read.ts`; what one is and what the owner may do there: `src/features/communities/one.ts`" },
    { fact: "Joining, asking to join, leaving", file: "`src/features/communities/write.ts`" },
  ],
  facts: [
    { fact: "What the owner may do in a community stands in `actions`: a type that ends in `Unavailable`, with a `reason`, means no", reliesOn: "`findCommunity` in `src/community.ts`" },
    { fact: "In a list that mixes communities the name and id stand above each post, in `social_context`, not in the post", reliesOn: "`communityOf` in `src/features/communities/read.ts`" },
    { fact: "The page's tab Top of a search inside a community asks for `Likes`; the tab Top of the community itself for `Relevance`", reliesOn: "`read` in `src/features/communities/read.ts`" },
  ],
});
