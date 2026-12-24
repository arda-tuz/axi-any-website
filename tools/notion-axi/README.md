<p align="center"><img src="../../assets/notion-axi.png" alt="notion-axi: Notion from the command line, for agents" width="100%"></p>

# notion-axi

A command line for Notion that an AI agent uses instead of a browser, the Notion connector and the `ntn` command. It works on your own signed-in
account and prints compact screens that say where you are, what is there and what can be done next.

**One tool instead of three.** Notion has an official API, an MCP server and a page that can do more than both. Each knows things the others do not.
`notion-axi` joins them, takes the right one for each command, and gives browser steps for the little that is left.

**205** of the 275 features were tried on a live account. 57 more are built and tested against a stand-in of the site only, and 13 are handed
to your browser with exact steps. `notion-axi coverage` lists every one.

## What it saves

Ten everyday tasks, the same for each tool, medians of several runs ([how, and every number](docs/benchmark.md)):

| | notion-axi | Notion's MCP server | |
|---|---|---|---|
| Characters the agent writes | 896 | 2,392 | 63% less |
| Characters it reads back | 14,505 | 22,087 | 34% less |
| Characters to know first | 24,990 (the skill, for everything) | 70,795 (the 8 tools needed here) | 65% less |
| Calls | 10 | 13 | 3 fewer |
| Seconds in the calls | 7.3 | 5.7 | 1.6 more |

The calls themselves are not faster than those of the MCP server on an open connection; what is saved is what the agent writes, reads and has to know. Against the official `ntn`, an
agent writes 43% less and reads 64% less for the nine tasks that `ntn` can do.

## Install

Needs [Node.js](https://nodejs.org) 22.18 or newer, and a browser on the same machine that is signed in to Notion.

```bash
git clone https://github.com/arda-tuz/axi-any-website.git
cd axi-any-website/tools/notion-axi
npm install
npm run build
node dist/bin/notion-axi.js setup install   # puts notion-axi on PATH and installs its two agent skills
notion-axi auth import --browser any        # takes the session from your signed-in browser, no password
notion-axi connect rest                     # the official API: through Notion's own `ntn login`, or with a token
notion-axi connect mcp                      # the MCP server: you allow it once, on Notion's page
```

`notion-axi connect` shows which of the three connections stand, and which command makes a missing one.

Keep the folder: the command and the skills are links into it. To update, run `git pull`, `npm install` and `npm run build` here.

## Use

Ask your agent in plain words. The installed skill tells it which command to run:

> *What is due this week in my Tasks database? Move what is done to the archive page, and add a note about it to my journal.*

Or run it yourself:

| You want | Command |
|---|---|
| A page, or one part of it | `notion-axi page <link>`, `--section "Next steps"` |
| Find something | `notion-axi search "pricing notes"` |
| Rows of a database | `notion-axi db query Tasks --where "Status != Done and Due <= today" --sort Due` |
| Count and add up | `notion-axi db query Tasks --group-by Status --total sum:Hours` |
| Add a row, change one | `notion-axi db add Tasks "Name=Call the bank" Status=Todo Due=2027-01-15`, `notion-axi db set <row> Status=Done` |
| Write a page, change words in it | `notion-axi page create "Trip" --in <page> --file trip.md`, `notion-axi page edit <page> --replace "old" --with "new"` |
| Tick a to-do by its words | `notion-axi block tick <page> "book the tickets"` |
| Comment, answer, resolve | `notion-axi comment add <page> "Looks good"` |
| Put a picture on a page | `notion-axi file upload photo.png --to <page>` |
| What changed, and an older version | `notion-axi history <page>`, `notion-axi history restore <page> --at 2h` |
| Share, publish, export | `notion-axi share <page>`, `notion-axi share publish <page>`, `notion-axi page export <page> --format pdf` |
| Anything Notion's APIs can do | `notion-axi raw rest GET users/me`, `notion-axi raw mcp fetch -p id=<link>` |

Every list, flag and example: `notion-axi --help`, or [the usage skill](skills/notion-axi/SKILL.md).

## Good to know

- **A command acts at once and does not ask**, also when it deletes for good. `--dry-run` shows what would be sent. The usage skill tells the agent to change
  something only when you asked for it.
- **Your data stays with you.** The session is stored in `~/.config/notion-axi` on your machine and sent to Notion only.
- **Some things wait for you.** Password, passkeys, two-factor authentication and outside accounts are yours: the tool opens the right window. Before a workspace is
  deleted, Notion wants a code from you.
- **Your plan and your role decide** what Notion allows. A refusal is printed with Notion's own reason.
- **SQL across databases** goes through the MCP server, which gives a workspace an hourly allowance. `--where`, `--group-by` and `--total` have none.
- When Notion changes something, run `notion-axi doctor`. The skill `notion-axi-maintain` leads an agent through the repair.

Development: [docs/development.md](docs/development.md) · How Notion works for a program: [docs/api-notes.md](docs/api-notes.md) ·
Benchmark: [docs/benchmark.md](docs/benchmark.md) · Licence: [MIT](../../LICENSE)

Not affiliated with Notion Labs, Inc.
