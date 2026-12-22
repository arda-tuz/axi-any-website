<p align="center"><img src="../../assets/pz-axi.png" alt="pz-axi: Piazza from the command line, for agents" width="100%"></p>

# pz-axi

A command line for [Piazza](https://piazza.com), the course Q&A site, that an AI agent uses instead of a browser. It covers what
students and instructors do there, speaks the site's own HTTP API, and prints compact screens that say where you are, what is
there and what can be done next.

**172** of the 242 features of the site were compared with the live page. 68 more are built and tested against a stand-in of the
site only, one needs a browser and one needs a school administrator. `pz-axi coverage` lists every one.

## Install

Needs [Node.js](https://nodejs.org) 22.18 or newer, and a browser on the same machine that is signed in to Piazza.

```bash
git clone https://github.com/arda-tuz/axi-any-website.git
cd axi-any-website/tools/pz-axi
npm install
npm run build
node dist/bin/pz-axi.js setup install    # puts pz-axi on PATH and installs its two agent skills
pz-axi auth import --browser any         # takes the session from your signed-in browser, no password
```

Keep the folder: the command and the skills are links into it. To update, run `git pull`, `npm install` and `npm run build` here.

## Use

Ask your agent in plain words. The installed skill tells it which command to run:

> *What did the instructors announce this week? Download the lecture notes I do not have yet.*

Or run it yourself:

| You want | Command |
|---|---|
| Your classes | `pz-axi account classes` |
| The feed of a class, or only what is unread | `pz-axi feed list --class "CS 101"`, `--filter unread` |
| One post with its answers and discussions | `pz-axi post-read view <post> --class "CS 101"` |
| Search | `pz-axi feed search "midterm" --class "CS 101"` |
| Every file of a class, wherever it hangs | `pz-axi files download --class "CS 101" --out <folder>` |
| A copy of a whole class as Markdown | `pz-axi sync run --class "CS 101" --out <folder>` |
| Ask a question | `pz-axi post-write create --class "CS 101" --summary "..." --body "..." --folders hw1` |
| Answer, discuss, react | `pz-axi discussion answer`, `discussion followup`, `post-marks good` |
| Run a class as its instructor | the `instr-*` commands: folders, groups, roster, polls, Live Q&A, statistics |

Every list, flag and example: `pz-axi --help`, or [the full command reference](skills/pz-axi/commands.md).

## Good to know

- **Unread stays unread.** Piazza marks a post read when it is opened. The tool puts the mark back and tells you.
- **Your data stays with you.** The session is stored in `~/.config/pz-axi` on your machine and sent to Piazza only.
- A command acts at once and does not ask. `--dry-run` shows what a change would send.
- When Piazza changes something, run `pz-axi doctor`. The skill `pz-axi-maintain` leads an agent through the repair.

Development: [docs/development.md](docs/development.md) · How Piazza's API works: [docs/api-notes.md](docs/api-notes.md) ·
Licence: [MIT](../../LICENSE)

Not affiliated with Piazza.
