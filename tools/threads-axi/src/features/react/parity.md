# react: Reactions

| ID | Feature | Where on the page | Command | Status | Evidence |
|---|---|---|---|---|---|
| react-likes | See the posts you liked | `/liked` | `threads-axi react likes` | covered | fixtures: react-likes; test: "the posts the account liked"; live: 2026-12-23 |
| react-like | Like and unlike | a post, the heart | `threads-axi react like <post>`, `threads-axi react unlike <post>` | covered | fixtures: react-like, react-unlike; test: "like and repost, each with its way back, and no second change"; live: 2026-12-23 |
| react-repost | Repost and undo it | a post, the repost button | `threads-axi react repost <post>`, `threads-axi react unrepost <post>` | covered | fixtures: react-repost, react-unrepost; test: "like and repost, each with its way back, and no second change"; live: 2026-12-23 |
| react-vote | Vote in a poll | a post with a poll | `threads-axi react vote <post> --option <answer>` | built: reaches-people: a vote counts for everybody and cannot be taken back; the request itself was sent once while the tool was built | fixtures: react-vote; test: "a vote goes to the answer that was named; the own poll and a second vote are refused" |
