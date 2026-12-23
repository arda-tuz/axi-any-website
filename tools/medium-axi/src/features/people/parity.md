# people: Writers

| ID | Feature | Where on the page | Command | Status | Evidence |
|---|---|---|---|---|---|
| people-posts | The newest stories of a writer | `/@<name>` | `medium-axi people posts <@name>` | covered | fixtures: feed; test: "the newest stories of a writer, by day and by number"; live: 2026-12-23 |
| people-stories | All stories of a writer, older ones too | `/@<name>` | `medium-axi people stories <@name>` | needs-browser | test: "a profile and its tabs open the right page"; steps followed: 2026-12-23 |
| people-view | A profile: about, followers, the own relation | `/@<name>/about` | `medium-axi people view <@name>` | needs-browser | test: "a profile and its tabs open the right page"; steps followed: 2026-12-23 |
| people-tabs | Reposts, activity and lists of a writer | `/@<name>/reposts`, `/activity`, `/lists` | `medium-axi people reposts <@name>`, `medium-axi people activity <@name>`, `medium-axi people lists <@name>` | needs-browser | test: "a profile and its tabs open the right page"; steps followed: 2026-12-23 |
| people-network | Followers and whom a writer follows | `/@<name>/followers`, `/following` | `medium-axi people followers <@name>`, `medium-axi people following <@name>` | needs-browser | test: "the followers leave out whose page it is"; steps followed: 2026-12-23 |
| people-follow | Follow and stop following | a profile, Follow | `medium-axi people follow <@name>`, `medium-axi people unfollow <@name>` | needs-browser | test: "follow, mute and block, and the way back"; steps followed: 2026-12-23 |
| people-mute | Mute and block, and take both back | a profile, the three dots | `medium-axi people mute <@name>`, `medium-axi people unmute <@name>`, `medium-axi people block <@name>`, `medium-axi people unblock <@name>` | needs-browser | test: "follow, mute and block, and the way back"; steps followed: 2026-12-23 |
| people-mails | Get the stories of a writer by e-mail | a profile, the envelope |  | needs-browser | steps not followed: it would change what mails the owner gets |
