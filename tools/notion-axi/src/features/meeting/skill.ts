import { defineGroupSkill } from "axi-site-kit";

export default defineGroupSkill({
  sections: [{ heading: "Meeting notes", body: "`meeting show` prints summary, to-dos and notes; the transcript only with `--transcript`, because it is long. A recording that exists goes through `meeting transcribe`; to record live, `ui record <note>`." }],
  files: [{ fact: "Meeting notes", file: "`src/features/meeting/commands.ts`, the filter in `query.ts`, the text of a note in `note.ts`" }],
  facts: [
    { fact: "The filter takes groups only: one bare condition is refused", reliesOn: "`filterOf` in `src/features/meeting/query.ts`" },
    { fact: "A note is a `<meeting-notes>` tag with sections for summary, notes and transcript in the text of a page", reliesOn: "`notesIn` in `src/features/meeting/note.ts`" },
    { fact: "The endpoints under `/v1/blocks/meeting_notes` need a plan with the notetaker; `/v1/meeting_notes` and the MCP tools do not", reliesOn: "`src/features/meeting/api.ts`" },
  ],
});
