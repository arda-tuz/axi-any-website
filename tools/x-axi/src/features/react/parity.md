# react: Like and repost

| ID | Feature | Where on the page | Command | Status | Evidence |
|---|---|---|---|---|---|
| react-like | Like a post | a post, the heart | `x-axi react like <post>` | covered | fixtures: react-like, react-post; test: "react like and unlike change the heart, read it back, and send nothing when it is so already"; live: 2026-12-22 |
| react-unlike | Take a like back | a post, the filled heart | `x-axi react unlike <post>` | covered | fixtures: react-unlike; test: "react like and unlike change the heart, read it back, and send nothing when it is so already"; live: 2026-12-22 |
| react-repost | Repost a post | a post, the repost button, Repost | `x-axi react repost <post>` | needs-browser | fixtures: react-post; test: "react repost does not pretend: it fails with the page and the steps, and checks the result afterwards"; steps followed: 2026-12-22, by the printed batch, and the command then said "reposted already" |
| react-unrepost | Undo a repost | a post, the green repost button, Undo repost | `x-axi react unrepost <post>` | covered | fixtures: react-unrepost; test: "react unrepost undoes a repost, waiting until X shows it"; live: 2026-12-22 |
| likes-list | List the own likes | History, tab Likes | `x-axi react likes` | covered | fixtures: react-likes; test: "react likes lists the own likes, newest like first, and --after goes on without a gap or a repeat"; live: 2026-12-22 |
