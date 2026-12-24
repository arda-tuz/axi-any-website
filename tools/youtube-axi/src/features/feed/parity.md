# feed: The home page and the subscriptions

| ID | Feature | Where on the page | Command | Status | Evidence |
|---|---|---|---|---|---|
| feed-home | Read the home page, whole or one of its topics | `/`, the chips above the videos | `youtube-axi feed home`, `youtube-axi feed home --topic <name>` | covered | fixtures: page-home, browse; test: "the home page: what YouTube picks, its topics, and the next part"; live: 2026-12-23 |
| feed-subscriptions | See what the followed channels published | `/feed/subscriptions` | `youtube-axi feed subscriptions` | covered | fixtures: browse; test: "the subscriptions name the channel although the row holds no link, and the Shorts stand in their row"; live: 2026-12-23 |
| feed-not-interested | Say that a video does not interest, and take it back | the menu of a video, Not interested, Undo | `youtube-axi feed not-interested <video>`, `youtube-axi feed undo <video>` | covered | fixtures: feedback, browse; test: "not-interested hides a video, hide-channel a channel, undo takes both back"; live: 2026-12-23 |
| feed-hide-channel | Say that a channel is not to be recommended | the menu of a video, Don't recommend channel | `youtube-axi feed hide-channel <video>` | covered | fixtures: feedback, browse; test: "not-interested hides a video, hide-channel a channel, undo takes both back"; live: 2026-12-23 |
