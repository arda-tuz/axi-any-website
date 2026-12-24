# Benchmark: notion-axi, Notion's MCP server and `ntn`

Ten everyday tasks on the same page and the same database of 40 rows, on 25 December 2026. Each task ran 7 times with each tool (5 times for the two that ask a database), the
tools taking turns, so that a slow minute at Notion met all of them. The table has medians.

- **Written** and **read** are characters: what an agent has to write to make the calls, and what comes back into its context.
- **Seconds** are those of the calls alone. `notion-axi` and `ntn` start as a new process for every call, and that is included. The MCP server was asked straight over HTTP on a
  connection that was already open; what a client adds is not counted against it.

| Task | Written: axi | mcp | ntn | Read: axi | mcp | ntn | Seconds: axi | mcp | ntn |
|---|---|---|---|---|---|---|---|---|---|
| Read a page | 52 | 57 | 50 | 3,824 | 3,782 | 3,028 | 0.61 | 0.43 | 0.86 |
| Find ten pages by words | 43 | 76 | 52 | 1,383 | 4,150 | 14,930 | 0.62 | 0.64 | 0.56 |
| Query a database: open and high, by date (6 rows) | 117 | 319 | 198 | 1,059 | 1,408 | 713 | 0.66 | 0.38 | 0.94 |
| Read 25 rows of a database not seen before | 67 | 325 | 69 | 3,470 | 8,109 | 2,942 | 0.67 | 0.71 | 0.91 |
| Add a row | 135 | 247 | 329 | 444 | 279 | 1,439 | 0.65 | 0.46 | 0.58 |
| Set two properties of a row | 82 | 145 | 147 | 328 | 50 | 1,689 | 0.68 | 0.42 | 0.62 |
| Append a paragraph and a to-do | 116 | 182 | 208 | 360 | 50 | 3,813 | 0.68 | 0.45 | 0.62 |
| Comment on a page | 83 | 130 | 145 | 305 | 130 | 783 | 0.64 | 0.41 | 0.56 |
| The 20 pages opened last | 33 | 47 | - | 3,037 | 3,057 | - | 0.61 | 0.41 | - |
| Put a picture on a page | 168 | 864 | 322 | 295 | 1,072 | 2,508 | 1.43 | 1.39 | 2.15 |

"-": `ntn` cannot do it, because the official API does not know which pages were opened. Everything else succeeded with all three, and the two database tasks gave the same rows.

## What it says

- **Less to write.** All ten tasks together: 896 characters against 2,392 for the MCP server, 63% less. The nine tasks `ntn` can do: 863 against 1,520, 43% less.
- **Less to read.** 14,505 characters against 22,087 for the MCP server, 34% less, and 11,468 against 31,845 for `ntn`, 64% less. Most of it comes from
  search and from databases; the text of a page is as long in all of them.
- **Less to know first.** The descriptions of the eight MCP tools these tasks need are 70,795 characters long; those of all 66 tools of the server are 205,347. The usage skill of
  `notion-axi`, which covers everything, is 24,990. With that counted, the ten tasks cost 40,391 characters with `notion-axi` and 95,274 with the MCP server, 58% less.
- **Fewer calls.** 10 for ten tasks, against 13. A picture on a page is one command instead of three calls, and between two calls the agent has to think and write.
- **The calls themselves are not faster than the MCP server.** On an open connection the server answers most of them in about 0.4 seconds, where `notion-axi` needs about 0.65, start of
  the process and a new connection included. All calls together: 7.3 seconds against 5.7.
- **Against `ntn`**, `notion-axi` took 6.6 seconds and `ntn` 7.8 for the nine tasks.

## What to know about the numbers

- After a write, `notion-axi` says what the site holds now, which is why it answers with more there. The MCP server gives little more than an id.
- For the 25 rows the MCP server was asked for the columns first, because its query needs their names. That answer also has their types and choices; `notion-axi` shows the names beside
  the rows and the rest with `db get`, and `ntn` shows no names.
- SQL through the MCP server has an hourly allowance for the whole workspace. On this account about ten queries used it up. `db query` with `--where`, `--group-by` and `--total` has none;
  `db query --sql` uses the MCP server and shares it.
- Many of the 275 features of `notion-axi` exist in neither of the two: the trash, publishing, automations, notifications, settings.

One account, one place, one night: read it as a direction. Characters are not tokens, but all sides are counted in the same way.
