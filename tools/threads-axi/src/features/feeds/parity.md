# feeds: Own feeds

| ID | Feature | Where on the page | Command | Status | Evidence |
|---|---|---|---|---|---|
| feeds-read | See the own feeds, what is in one, and its posts | `/`, a feed; `/custom_feed/<id>/` | `threads-axi feeds mine`, `threads-axi feeds view <feed>`, `threads-axi feeds read <feed>` | covered | fixtures: my-feeds, feeds-one, feeds-parts, feeds-posts, person-id; test: "the own feeds, what is in one, and its posts"; live: 2026-12-23 |
| feeds-make | Make, change and delete a feed | `/`, New feed; a feed, Edit | `threads-axi feeds create <name>`, `threads-axi feeds edit <feed>`, `threads-axi feeds delete <feed>` | covered | fixtures: feeds-create, feeds-edit, feeds-parts, communities-one, feeds-delete; test: "a feed is made, changed and deleted"; live: 2026-12-23 |
| feeds-fill | Add people and topics, and take them out | a feed, Edit; a profile, More, Add to feed | `threads-axi feeds add <feed>`, `threads-axi feeds take-out <feed>` | covered | fixtures: feeds-add, feeds-take-out; test: "people and topics go in and out"; live: 2026-12-23 |
| feeds-follow | Follow and leave a feed of somebody | a public feed, Follow | `threads-axi feeds follow <feed>`, `threads-axi feeds unfollow <feed>` | built: no-live-instance: no public feed of somebody else was found from this account | fixtures: feeds-follow, feeds-unfollow; test: "a feed of somebody is followed and left" |
