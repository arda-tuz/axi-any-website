import { defineGroupSkill } from "axi-site-kit";

/** What the two generated skills say about this group. */
export default defineGroupSkill({
  start: ["note view", "note post", "note reply", "note like", "note delete"],
  sections: [
    { heading: "Notes", body: "A note and a comment under a post are the same thing for Substack: `c-<id>`, read with `note view`. Publishing goes through the browser: `note post` keeps the note as a draft and prints the call, `note reply` prints it for an answer. Everything else (edit, delete, like, restack, save, vote, mute) works at once. Substack keeps no words on a link: `[words](address)` arrives as `words (address)`. `note restacks` has the restacks with words first, then who restacked without. A vote cannot be taken back. `note view --translate` gives the text in the owner's language, and says so when there is nothing to translate. A comment under a post is answered with `post comment`, not with `note reply`; the printed action is the right one." },
  ],
  files: [
    { fact: "Reading, publishing, changing", file: "`src/features/note/commands.ts`" },
    { fact: "The text of a note as Substack's tree, and back", file: "`src/rich.ts`" },
    { fact: "Pictures, links and polls", file: "`src/compose.ts`" },
  ],
  facts: [
    { fact: "POST `/api/v1/comment/feed` answers 403 with a page of Cloudflare when it does not come from the page", reliesOn: "`post` and `reply` in `src/features/note/commands.ts`" },
    { fact: "A note is edited at `/feed/comment/<id>`, a comment under a post at `/comment/<id>`", reliesOn: "`edit` in `src/features/note/commands.ts`" },
    { fact: "`/note/c-<id>/restacks` has only the restacks with words, `/comment/<id>/restackers` everybody without the words", reliesOn: "`restacks` in `src/features/note/commands.ts`" },
    { fact: "A text in the reader's own language is not translated: 422 with an empty reason for a note, `{}` for a post", reliesOn: "`translationOf` in `src/features/note/commands.ts`, `read` in `src/features/post/commands.ts`" },
    { fact: "The words of a link are dropped in notes, comments and drafts", reliesOn: "`pieces` in `src/rich.ts`" },
    { fact: "The lists of who liked something name fewer people than the number beside it", reliesOn: "`defineList` in `src/listing.ts`" },
    { fact: "The lists of who liked something leave the handle out", reliesOn: "`src/reactors.ts`" },
    { fact: "An edit has to name the attachments that stay", reliesOn: "`edit` in `src/features/note/commands.ts`" },
  ],
});
