# feed: Home, its tabs and its refresh

| ID | Feature | Where on the page | Command | Status | Evidence |
|---|---|---|---|---|---|
| home-for-you | Read the For you tab | Home, tab For you | `x-axi feed` | covered | fixtures: home-timeline; test: "feed reads For you, leaves advertising out, and brings new posts on the next run"; live: 2026-12-22 |
| home-refresh | Refresh For you and get new posts | Home, the Home button in the side bar | `x-axi feed` | covered | fixtures: home-timeline; test: "feed reads For you, leaves advertising out, and brings new posts on the next run"; live: 2026-12-22 |
| home-page-down | Go on below the last post | Home, scrolling down | `x-axi feed --after <cursor>` | covered | fixtures: home-timeline; test: "feed goes on below a page with --after and says where the end is"; live: 2026-12-22 |
| home-following | Read the Following tab, newest first or ranked | Home, tab Following | `x-axi feed --tab Following` | covered | fixtures: home-following; test: "feed --tab Following shows replies below the post they answer, newest first unless --ranked"; live: 2026-12-22 |
| home-tabs | List the pinned tabs | Home, the tab row | `x-axi feed tabs` | covered | fixtures: pinned-tabs; test: "feed tabs lists the pinned tabs, and feed --tab reads one by its name"; live: 2026-12-22 |
| home-tab | Read a pinned tab | Home, any tab after Following | `x-axi feed --tab <name>` | covered | fixtures: home-timeline, pinned-tabs; test: "feed tabs lists the pinned tabs, and feed --tab reads one by its name"; live: 2026-12-22 |
| feed-not-interested | Say "Not interested in this post" and take it back | a post in For you, More | `x-axi feed not-interested <post>` | built: account-change: it changes what X picks for the owner | fixtures: home-feedback, home-timeline; test: "feed not-interested tells X about a post that feed printed, with X's own text for it, and takes it back" |
