# drafts: Drafts of notes

| ID | Feature | Where on the page | Command | Status | Evidence |
|---|---|---|---|---|---|
| drafts-read | List and read the drafts, the scheduled ones with their time | the composer, Drafts | `substack-axi drafts list`, `substack-axi drafts view <draft>` | covered | fixtures: drafts, draft; test: "drafts list and view: what is in a draft, who may answer, and when it goes out"; live: 2026-12-23 |
| drafts-save | Keep a note as a draft: text, links, marks, who may answer | the composer, closing it with Save | `substack-axi drafts save --text <text>` | covered | fixtures: note-draft; test: "drafts save sends text, links and marks the way the page's composer does"; live: 2026-12-23 |
| drafts-attach | A picture, a link or a poll in a draft | the composer, the buttons below the text | `substack-axi drafts save --image <file>`, `substack-axi drafts save --poll <answers>`, `substack-axi drafts save --link <address>` | covered | fixtures: note-attach, note-poll; test: "a picture and a poll are made first, then named by the draft; what Substack would drop is refused"; live: 2026-12-23 |
| drafts-change | Change the text of a draft | the composer, a draft | `substack-axi drafts edit <draft> --text <text>` | covered | fixtures: draft-edit; test: "a changed text leaves the time, the pictures and who may answer as they were"; live: 2026-12-23 |
| drafts-time | Schedule a draft and take the time away | the composer, Schedule | `substack-axi drafts schedule <draft> --at <time>`, `substack-axi drafts unschedule <draft>` | covered | fixtures: draft-edit; test: "schedule takes a time with or without a zone, unschedule takes it away"; live: 2026-12-23 |
| drafts-delete | Delete a draft | the composer, Drafts, Delete | `substack-axi drafts delete <draft>` | covered | fixtures: draft-delete; test: "schedule takes a time with or without a zone, unschedule takes it away"; live: 2026-12-23 |
| drafts-publish | Publish a draft now | the composer, Post | `substack-axi drafts publish <draft>` | needs-browser | fixtures: draft; test: "publishing is the browser's step: the command names the draft and sends nothing"; steps followed: 2026-12-23 |
