import { defineGroupSkill } from "axi-site-kit";

/** What the two generated skills say about this group. */
export default defineGroupSkill({
  sections: [
    {
      heading: "Search",
      body: "`x-axi search posts <words>` prints X's best matches (tab Top); `--latest` prints everything that fits, newest first, and goes back for years with `--limit` or `--after`. Say what you want with flags: `--exact \"a phrase\"`, `--any a,b`, `--without a,b`, `--from`, `--to`, `--mentions`, `--since`, `--until`, `--lang tr`, `--with media|photos|videos|links`, `--min-likes 100`, `--replies none`, `--followed`. They become X's own search words; `searched_for` shows the text that was sent, and such a text can be given as the words itself. For a digest: `--latest --min-likes <n> --since <day>`. To find a person: `search people <name>`, or `search suggest <beginning>` for a handle you know in part. X allows 50 search requests in 15 minutes, 20 posts each, shared with `people posts --until` and `post quotes`.",
    },
  ],
  files: [
    { fact: "The search tabs and the suggestions", file: "`src/features/search/commands.ts`" },
    { fact: "From the flags to X's search words, languages, the limit of 512 characters", file: "`src/features/search/words.ts`; the days and the request itself, shared with `people` and `post`: `src/search.ts`" },
  ],
  facts: [
    { fact: "X names Hebrew `iw`, Indonesian `in`, Filipino `tl`; under `he` and `id` it finds only posts that are weeks old, under `fil` and `zh-cn` none, without an error", reliesOn: "`OTHER_NAMES` in `src/features/search/words.ts`" },
    { fact: "A search for an account that does not exist (`from:`) gives 0 posts and no error; so does one for an account that you block", reliesOn: "`checkNames` in `src/features/search/commands.ts`, `whyNothing` in `src/person.ts`" },
  ],
});
