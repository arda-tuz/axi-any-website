import { defineGroupSkill } from "axi-site-kit";

/** What the two generated skills say about this group. */
export default defineGroupSkill({
  start: ["feeds mine", "feeds read"],
  sections: [
    { heading: "Own feeds", body: "A feed is people and topics under a name. `feeds edit` changes what is named and keeps the rest; `--topic` replaces all topics. While its one topic is a community, Threads shows a feed under the name of that community." },
  ],
  files: [
    { fact: "Feeds", file: "`src/features/feeds/commands.ts`" },
  ],
  facts: [
    { fact: "An edit replaces the whole feed; its topics come from the request of the window \"Edit feed\"", reliesOn: "`topicsOf` in `src/features/feeds/commands.ts`" },
    { fact: "A topic is shown as `Claude Threads` and named `claudethreads`; the shown words name another topic", reliesOn: "`topicWord` in `src/community.ts`" },
    { fact: "A feed with one topic, and that a community, goes under the community's name", reliesOn: "`member` in `src/features/feeds/commands.ts`" },
    { fact: "The people of a feed come as numbers; each name is one request", reliesOn: "`namedPeople` in `src/features/feeds/commands.ts`" },
  ],
});
