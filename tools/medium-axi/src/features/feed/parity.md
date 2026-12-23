# feed: Home

| ID | Feature | Where on the page | Command | Status | Evidence |
|---|---|---|---|---|---|
| feed-home | The home page: For you, Activity | `/` | `medium-axi feed home`, `medium-axi feed home --activity` | needs-browser | test: "the home page, what the followed ones wrote, and what steers it"; steps followed: 2026-12-23 |
| feed-following | What the followed writers, publications and topics published | `/me/following-feed/all` | `medium-axi feed following` | needs-browser | test: "the home page, what the followed ones wrote, and what steers it"; steps followed: 2026-12-23 |
| feed-tuning | Whom the owner follows, who is muted, whom Medium suggests | `/me/following`, `/me/settings/mute` | `medium-axi feed tuning`, `medium-axi feed tuning --all topics`, `medium-axi feed tuning --show muted` | needs-browser | test: "the home page, what the followed ones wrote, and what steers it"; steps followed: 2026-12-23 |
