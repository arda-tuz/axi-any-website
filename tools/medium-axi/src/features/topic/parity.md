# topic: Topics

| ID | Feature | Where on the page | Command | Status | Evidence |
|---|---|---|---|---|---|
| topic-posts | The newest stories on a topic | `/tag/<topic>` | `medium-axi topic posts <topic>` | covered | fixtures: feed-topic; test: "the newest stories on a topic, however it is spelled"; live: 2026-12-23 |
| topic-stories | The recommended stories of a topic, and its archive | `/tag/<topic>/recommended`, `/archive` | `medium-axi topic stories <topic>`, `medium-axi topic stories <topic> --year <year>` | needs-browser | test: "the archive, the page of a topic and all topics"; steps followed: 2026-12-23 |
| topic-view | A topic: its numbers and neighbours | `/tag/<topic>` | `medium-axi topic view <topic>` | needs-browser | test: "the archive, the page of a topic and all topics"; steps followed: 2026-12-23 |
| topic-explore | All topics | `/explore-topics` | `medium-axi topic explore` | needs-browser | test: "the archive, the page of a topic and all topics"; steps followed: 2026-12-23 |
| topic-follow | Follow and mute a topic, and take both back | `/tag/<topic>`, Follow, Mute | `medium-axi topic follow <topic>`, `medium-axi topic unfollow <topic>`, `medium-axi topic mute <topic>`, `medium-axi topic unmute <topic>` | needs-browser | test: "follow and mute press the button of this topic only"; steps followed: 2026-12-23 |
