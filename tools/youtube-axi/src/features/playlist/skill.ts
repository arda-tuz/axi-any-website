import { defineGroupSkill } from "axi-site-kit";

/** What the two generated skills say about this group. */
export default defineGroupSkill({
  start: ["playlist list", "playlist view", "playlist add"],
  sections: [
    { heading: "Playlists", body: "`watch-later` and `liked` are names every playlist command takes. A video can stand in a playlist twice: `playlist view --fields entry` gives each place its own number, and `remove` and `move` take that number too. A mix (`RD...`) is made by YouTube for the reader and never ends: `playlist view` reads it, nothing changes it." },
  ],
  files: [
    { fact: "Playlists, watch later, liked videos", file: "`src/features/playlist/commands.ts`" },
  ],
  facts: [
    { fact: "Below a short playlist YouTube puts suggestions in the same form as its videos", reliesOn: "`playlist view` in `src/features/playlist/commands.ts`" },
    { fact: "A removal by video id is answered with success whatever stands in the list; the tool reads the list first and removes by entry", reliesOn: "`playlist remove` in `src/features/playlist/commands.ts`" },
    { fact: "One wrong id among several makes YouTube refuse them all without naming it", reliesOn: "`badOnes` in `src/features/playlist/commands.ts`" },
    { fact: "A mix has no page of its own: it is a list beside a video (`next` with `playlistId`), and goes on from its last video", reliesOn: "`mixOf` in `src/features/playlist/commands.ts`" },
    { fact: "A changed order or title is answered with `STATUS_SUCCEEDED` only; the tool reads the head again", reliesOn: "`playlist edit` in `src/features/playlist/commands.ts`" },
  ],
});
