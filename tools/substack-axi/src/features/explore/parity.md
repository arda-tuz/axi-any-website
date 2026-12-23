# explore: Explore

| ID | Feature | Where on the page | Command | Status | Evidence |
|---|---|---|---|---|---|
| explore-leaders | The leaderboard of a topic: paying, rising, all | `/leaderboard/<topic>/<ranking>` | `substack-axi explore leaders --topic <topic> --ranking <which>` | covered | fixtures: explore-topics, explore-leaders; test: "a leaderboard: of a topic by name, with its places counted on over the pages"; live: 2026-12-23 |
| explore-topics | The topics that have a leaderboard | `/leaderboard`, the row of topics | `substack-axi explore topics` | covered | fixtures: explore-topics; test: "the topics, what Substack recommends, and what there is to listen to"; live: 2026-12-23 |
| explore-recommended | Publications Substack recommends | `/explore` | `substack-axi explore recommended` | covered | fixtures: explore-recommended; test: "the topics, what Substack recommends, and what there is to listen to"; live: 2026-12-23 |
| explore-listen | Episodes, films and shows put forward | `/inbox/podcasts`, Explore | `substack-axi explore listen` | covered | fixtures: explore-listen; test: "the topics, what Substack recommends, and what there is to listen to"; live: 2026-12-23 |
