# story: Stories

| ID | Feature | Where on the page | Command | Status | Evidence |
|---|---|---|---|---|---|
| story-feed | Read a fresh story whole | the page of a story | `medium-axi story view <story>` | covered | fixtures: feed, feed-own; test: "a fresh story comes from its feed: words, lists, code and links"; live: 2026-12-23 |
| story-page | Read any other story: older ones, member stories, with the page around it (`story view` prints the call) | the page of a story |  | needs-browser | test: "a story the feed does not hold whole is read through the browser"; steps followed: 2026-12-23 |
| story-responses | Read the responses | a story, the speech bubble | `medium-axi story responses <story>` | needs-browser | test: "the responses are rows with their ids"; steps followed: 2026-12-23 |
| story-clap | Clap, and take the claps back | a story, the clapping hands; its menu, Undo claps | `medium-axi story clap <story>`, `medium-axi story unclap <story>` | needs-browser | test: "claps, saves and reposts press what the page shows"; steps followed: 2026-12-23 |
| story-respond | Answer a story, or a response to it | a story, the speech bubble | `medium-axi story respond <story> --text <text>` | needs-browser | test: "an answer is handed over whole, to a story and to a response"; steps followed: 2026-12-23 |
| story-delete-response | Delete an own response | an own response, its three dots | `medium-axi story delete-response <story> --text <words>` | needs-browser | test: "an answer is handed over whole, to a story and to a response"; steps followed: 2026-12-23 |
| story-save | Save to a list, take out of a list | a story, the bookmark | `medium-axi story save <story>`, `medium-axi story unsave <story>` | needs-browser | test: "claps, saves and reposts press what the page shows"; steps followed: 2026-12-23 |
| story-repost | Repost, with or without a note, and take it back | a story, the two arrows | `medium-axi story repost <story>`, `medium-axi story unrepost <story>` | needs-browser | test: "claps, saves and reposts press what the page shows"; steps followed: 2026-12-23 |
| story-less | Show less like this, mute the topics of a story | a story, the three dots | `medium-axi story less <story>`, `medium-axi story mute-topics <story>` | needs-browser | test: "the menu of a story"; steps not followed: both change what the owner's home page recommends, and Medium offers no way back for the first |
| story-mute-pub | Mute the publication of a story, and take it back | a story, the three dots | `medium-axi story mute-pub <story>`, `medium-axi story unmute-pub <story>` | needs-browser | test: "the menu of a story"; steps followed: 2026-12-23 |
| story-report | Report a story | a story, the three dots, Report story |  | needs-browser | steps not followed: a report reaches the staff of Medium |
| story-highlight | Highlight a passage, or answer one | a story, select text |  | needs-browser | steps not followed: a highlight needs a selection made with the mouse |
| story-response-clap | Clap for a response, or for a list | a response, the clapping hands; the page of a list |  | needs-browser | steps not followed: the button has no name of its own to press by |
