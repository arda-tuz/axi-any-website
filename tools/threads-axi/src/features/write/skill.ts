import { defineGroupSkill } from "axi-site-kit";

/** What the two generated skills say about this group. */
export default defineGroupSkill({
  start: ["write post", "write comment", "write delete"],
  sections: [
    { heading: "Writing", body: "A post takes 500 characters, 20 pictures or videos (`--file`, `--alt`), or a poll of 2 to 4 answers, one topic and who can reply. `write thread` publishes several, each below the one before. Everything goes by command except `write edit`: that one checks the text, prints the call for the browser and exits with 1 and `code: NEEDS_BROWSER`; nothing is changed until the call ran, and Threads allows it for 15 minutes only." },
  ],
  files: [
    { fact: "Posts, threads, quotes, replies, deleting, editing", file: "`src/features/write/commands.ts`" },
    { fact: "What a post is made of: text, files, poll, topic, who can reply", file: "`src/compose.ts`" },
    { fact: "Measuring and sending files", file: "`src/files.ts`" },
  ],
  facts: [
    { fact: "Publishing is a form to `/api/v1/media/configure_text_only_post/`, with one file `configure_text_post_app_feed`, with several JSON to `configure_text_post_app_sidecar`", reliesOn: "`postSteps` in `src/compose.ts`" },
    { fact: "A new post that was answered with an error is looked for among the own newest posts by its text", reliesOn: "`madeSince` in `src/features/write/commands.ts`" },
    { fact: "In the menu of a post an outer element reads like the item Edit and does nothing, and the editor learns with a delay what is marked", reliesOn: "`near` and `paste` in the recipe of `edit`" },
    { fact: "The operation that edits a post answers `record: null` to a program and changes nothing", reliesOn: "`edit` in `src/features/write/commands.ts`" },
  ],
});
