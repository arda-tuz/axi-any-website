# write: Own stories

| ID | Feature | Where on the page | Command | Status | Evidence |
|---|---|---|---|---|---|
| write-list | The own stories: drafts, scheduled, published, unlisted, submissions | `/me/stories` | `medium-axi write list`, `medium-axi write list --tab published` | needs-browser | test: "the own stories by state"; steps followed: 2026-12-23 |
| write-new | Write a draft | `/new-story` | `medium-axi write new --title <text> --text <text>` | needs-browser | test: "Markdown arrives in the editor as Medium formats it"; steps followed: 2026-12-23 |
| write-edit | Change the text of a draft or a story | the editor | `medium-axi write edit <story> --title <text> --text <text>` | needs-browser | test: "Markdown arrives in the editor as Medium formats it"; steps followed: 2026-12-23 |
| write-publish | Publish a draft, with topics, with or without the mail | the page Publish of a draft | `medium-axi write publish <story>` | needs-browser | test: "publishing takes topics and can stay quiet"; steps followed: 2026-12-23 |
| write-schedule | Publish a draft later | the page Publish of a draft, Schedule for later | `medium-axi write schedule <story> --at <time>` | needs-browser | test: "a time to publish is checked and spelled out"; steps followed: 2026-12-23 |
| write-delete | Delete a draft or a story | `/me/stories`; the page of the story | `medium-axi write delete <story>` | needs-browser | test: "a draft and a published story are deleted in their own places"; steps followed: 2026-12-23 |
| write-import | Take a text from another site as a draft | `/p/import` | `medium-axi write import <link>` | needs-browser | test: "a draft from another site"; steps followed: 2026-12-23 |
| write-stats | Numbers of the own stories, the audience | `/me/stats`, `/me/audience` | `medium-axi write stats`, `medium-axi write stats --audience` | needs-browser | test: "the numbers of the own stories"; steps followed: 2026-12-23 |
| write-pictures | Pictures, films and embeds in a story, its cover, its address and other settings | the editor, the plus sign; the three dots, More settings |  | needs-browser | steps not followed: the editor takes files only from its own window |
