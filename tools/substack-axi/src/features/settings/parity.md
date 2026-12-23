# settings: Settings

| ID | Feature | Where on the page | Command | Status | Evidence |
|---|---|---|---|---|---|
| settings-switches | See and turn the switches of the page | `/settings` | `substack-axi settings list`, `substack-axi settings set <switch> <on|off>` | covered | fixtures: settings-read, settings-set; test: "the switches: read, turned, and turned again without a request"; live: 2026-12-23 |
| settings-notifications | See and turn the notifications | `/settings`, Notifications | `substack-axi settings notifications`, `substack-axi settings notify <notification> <on|off>` | covered | fixtures: notifications, notifications-set; test: "a notification by e-mail or on the phone"; live: 2026-12-23 |
| settings-feed | More and less of something, of a topic, of a word in the feed | `/home`, Feed settings | `substack-axi settings feed`, `substack-axi settings feed-set <what> <how>`, `substack-axi settings topics`, `substack-axi settings topic <topic> <how>`, `substack-axi settings phrase <words> <on|off>` | covered | fixtures: feed-controls, feed-controls-set; test: "what the feed shows: preferences, topics and muted words"; live: 2026-12-23 |
| settings-profile | Change name and bio | `/settings`, Edit profile | `substack-axi settings profile --bio <text>` | covered | fixtures: profile-set; test: "name and bio of the profile: only what was given is sent, and an empty bio empties it"; live: 2026-12-23 |
