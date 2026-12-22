import { defineGroupSkill } from "axi-site-kit";

/** What the two generated skills say about this group. */
export default defineGroupSkill({
  sections: [
    {
      heading: "One post",
      body: "`x-axi post <id or link>` gives a post completely in one request: its whole text, the targets of its links, all attachments with their addresses, the poll, the post it quotes (and what that one quotes), the community note, the posts above it, the author's next posts and the first comments. Nothing is cut. `--comments N` prints more or fewer comments, `x-axi comments <post>` all of them. Several ids at once read the posts alone. `x-axi post thread <any post of it>` prints the author's whole thread. **Seeing pictures and videos:** `x-axi post look <post...>` puts all pictures and the frames of all videos on labelled sheets and writes down what is said; open each path under `sheets` as a picture. `--look` on any list of posts (`feed`, `bookmarks`, `people posts`, `search posts` ...) does the same for the whole list in one step, without the words. `x-axi post download <post> --out <folder>` keeps the files in full size.",
    },
  ],
  files: [
    { fact: "Which files of a post are looked at, X's subtitles, `--look`", file: "`src/look.ts`; the sheets and the speech recognition are the kit's" },
    { fact: "Everything a post holds (text, links, files, quote, poll, preview, note), and one post as a table row", file: "`src/post.ts`" },
    { fact: "The page of a post taken apart: posts above, own thread, comments and their levels", file: "`src/talk.ts`" },
  ],
  facts: [
    { fact: "The m3u8 of a video names X's own subtitles (`TYPE=SUBTITLES`): a second playlist, then WebVTT parts. Many videos have none", reliesOn: "`post look`" },
    { fact: "The first page of `TweetDetail` holds all posts above the one asked for, the post itself, up to 30 of the author's next posts and the first comments; a longer own thread goes on behind a `ShowMore` cursor", reliesOn: "`post view`, `post thread`" },
    { fact: "The text of a long post is under `note_tweet` and is plain; the short form writes & < > as HTML entities", reliesOn: "`wholeText` in `src/post.ts`" },
    { fact: "Inside a quoted post, the post that it quotes is whole only under `nested_quoted_tweet_results`", reliesOn: "`quoteOf` in `src/post.ts`" },
    { fact: "X lists fewer quotes and reposters than it counts, and gives no total", reliesOn: "`post quotes`, `post reposters`" },
  ],
});
