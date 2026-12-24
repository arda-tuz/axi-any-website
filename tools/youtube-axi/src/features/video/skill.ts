import { defineGroupSkill } from "axi-site-kit";

/** What the two generated skills say about this group. */
export default defineGroupSkill({
  start: ["video view", "video transcript", "video look", "video download"],
  sections: [
    { heading: "What is in a video", body: "Three commands answer without the film: `video view` (facts, description, chapters), `video transcript` (every word with its time; `--search \"<words>\"` prints only the places where they are said), `video look` (up to 24 frames on one picture, within two seconds; `--from` and `--to` go closer). Read the words first: they are the cheapest. `video transcript --listen` fetches the sound and writes it down when there are no subtitles. `video download` saves the film; it is the one slow command, and after several films in a short time YouTube asks for a person in a browser (`BLOCKED`): then use the words and the frames, and leave the download for later." },
  ],
  files: [
    { fact: "Facts of a video, transcript, frames, like", file: "`src/features/video/commands.ts`" },
    { fact: "The small pictures above the time bar, cut and laid on sheets", file: "`src/features/video/storyboard.ts`" },
    { fact: "Films and sound through yt-dlp", file: "`src/features/video/ytdlp.ts`" },
  ],
  facts: [
    { fact: "The answer of the transcript holds a chapter behind its lines; the start time decides", reliesOn: "`linesOf` in `src/features/video/commands.ts`" },
    { fact: "The words come from the window Transcript (`get_panel`, `PAmodern_transcript_view`). The older `get_transcript` answers `Precondition check failed`, and the address of the subtitle files answers 429 after a few quick requests", reliesOn: "`linesOf` in `src/features/video/commands.ts`" },
    { fact: "The storyboard has several sizes; the last one is the largest. Some videos have none", reliesOn: "`levelOf` in `src/features/video/storyboard.ts`" },
    { fact: "A like is answered with the new state, a dislike only with the kind of the action", reliesOn: "`likeWord` in `src/video.ts`" },
  ],
});
