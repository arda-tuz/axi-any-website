import { defineSkills } from "axi-site-kit";
import { api } from "./api.ts";

/** What the two generated skills say about Medium as a whole. After a change here or in a command: `npm run build:skills`. */
export default defineSkills({
  api,
  usage: {
    description:
      "Read and use Medium through the medium-axi CLI: stories of a writer, publication or topic, one story with its responses, the owner's home page, search, reading list and own lists, notifications, claps, responses, reposts, follows, and the owner's own drafts and stories (write from Markdown, publish, delete). Use whenever a task involves Medium, a medium.com link or a story on a publication that Medium hosts, even if the user only pastes the link.",
    start: ["people posts", "topic posts", "story view", "search", "feed home", "write list"],
    rules: [
      "Medium answers a program with its feeds only: `people posts`, `pub posts`, `topic posts` and `story view` of a fresh, free story answer at once. Every other command prints one `batch` for the browser that is signed in to Medium. Send it: for a read, the answer of its last call is the content.",
      "Begin with the feed when the ten newest stories are enough. It takes half a second, the browser takes five.",
      "Every list read by the browser ends with a line such as `-- 20 rows, there may be more`: only `no more came` means that this is all. A higher `--limit` reads on.",
      "A story or a profile can live on a domain of its own, and only Medium knows. The browser tool then stops the batch after its first call: send the other calls again, unchanged, as a second batch.",
      "Opening a story in the browser puts it on top of the owner's reading history, also for a clap or a save. `library forget <story>` takes it out; `story view` from the feed leaves no trace.",
      "A story is `<owner>/<id>` in the lists of the feeds and `<id>` alone in the lists read by the browser. Both work everywhere; only the first lets `story view` try the feed.",
    ],
  },
  maintain: {
    files: [
      { fact: "From a link, `@name` or short id to the page and the feed", file: "`src/refs.ts`" },
      { fact: "Reading a feed (RSS) and its text", file: "`src/rss.ts`, `src/listing.ts`" },
      { fact: "Every command that goes through the browser: `shows` for a read, `does` for a change", file: "`src/by-page.ts`" },
      { fact: "Markdown as what Medium's editor takes as a paste", file: "`src/markup.ts`" },
    ],
    facts: [
      { fact: "Pages, `/_/graphql` and `oembed` answer a program with 403 (Cloudflare's check for browsers); the feeds, `robots.txt` and the sitemap do not", reliesOn: "`src/site.ts`, `src/by-page.ts`" },
      { fact: "A feed holds the ten newest stories; a member story stands there as a snippet without `content:encoded`", reliesOn: "`readFeed` in `src/rss.ts`" },
      { fact: "The link of a story ends in `-<id>`, eight to twelve hexadecimal digits, and `/p/<id>` leads to it", reliesOn: "`storyRef` in `src/refs.ts`, `STORY` in `src/by-page.ts`" },
    ],
  },
});
