# pub: Publications

| ID | Feature | Where on the page | Command | Status | Evidence |
|---|---|---|---|---|---|
| pub-posts | The newest stories of a publication, all or of one topic | `/<publication>`, or its own domain | `medium-axi pub posts <publication>`, `medium-axi pub posts <publication> --tag <topic>` | covered | fixtures: feed, feed-tagged, feed-own; test: "the newest stories of a publication, by name, by its own domain and by topic"; live: 2026-12-23 |
| pub-stories | All stories of a publication, older ones too | `/<publication>/all` | `medium-axi pub stories <publication>` | needs-browser | test: "a publication by name or by its own domain, through the browser"; steps followed: 2026-12-23 |
| pub-view | What a publication is: editors, topics, followers | `/<publication>/about` | `medium-axi pub view <publication>` | needs-browser | test: "a publication by name or by its own domain, through the browser"; steps followed: 2026-12-23 |
| pub-follow | Follow and stop following | the page About, Follow | `medium-axi pub follow <publication>`, `medium-axi pub unfollow <publication>` | needs-browser | test: "a publication by name or by its own domain, through the browser"; steps followed: 2026-12-23 |
| pub-submit | Submit a story to a publication | the editor, the three dots, Add to publication |  | needs-browser | steps not followed: the owner writes for no publication, and a submission reaches its editors |
