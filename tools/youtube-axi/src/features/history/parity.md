# history: The watch history

| ID | Feature | Where on the page | Command | Status | Evidence |
|---|---|---|---|---|---|
| history-read | Read the watch history by days | `/feed/history` | `youtube-axi history list` | covered | fixtures: browse; test: "the history by days, with its next part, and the search in it"; live: 2026-12-24 |
| history-search | Search the watch history | `/feed/history`, Search watch history | `youtube-axi history search <words>` | covered | fixtures: browse; test: "the history by days, with its next part, and the search in it"; live: 2026-12-24 |
| history-remove | Take a video out of the history | `/feed/history`, the menu of a video, Remove from watch history | `youtube-axi history remove <video>` | covered | fixtures: history-change, browse; test: "a video is taken out: with what its row held, and without a list before it"; live: 2026-12-23 |
| history-keep | Stop and go on keeping what is watched | `/feed/history`, Pause watch history, Turn on | `youtube-axi history pause`, `youtube-axi history resume` | covered | fixtures: history-change, browse; test: "pause and resume: the state is read first, and once more when the page is behind"; live: 2026-12-23 |
| history-clear | Delete the whole history | `/feed/history`, Clear all watch history | `youtube-axi history clear` | built: account-change: it deletes all that the owner ever watched, and nothing brings it back | fixtures: history-change, browse; test: "clear empties the history, and its dry run sends nothing"; never live: it deletes all that the owner ever watched |
