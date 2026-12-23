<p align="center"><img src="../../assets/substack-axi.png" alt="substack-axi: Substack from the command line, for agents" width="100%"></p>

# substack-axi

A command line for Substack that an AI agent uses instead of a browser. It works on your own signed-in account, speaks
the site's own HTTP API, and prints compact screens that say where you are, what is there and what can be done next.

**81** of the 101 features of the site were compared with the live page. 2 more are built and tested against a stand-in of
the site only. 12 run through your signed-in browser with exact steps the tool prints. 6 need a publication of your own.
`substack-axi coverage` lists every one.

## Install

Needs [Node.js](https://nodejs.org) 22.18 or newer, and a browser on the same machine that is signed in to Substack.

```bash
git clone https://github.com/arda-tuz/axi-any-website.git
cd axi-any-website/tools/substack-axi
npm install
npm run build
node dist/bin/substack-axi.js setup install  # puts substack-axi on PATH and installs its two agent skills
substack-axi auth import --browser any       # takes the session from your signed-in browser, no password
```

Keep the folder: the command and the skills are links into it. To update, run `git pull`, `npm install` and `npm run build` here.

## Use

Ask your agent in plain words. The installed skill tells it which command to run:

> *What is new in my inbox? Summarise the three longest posts and save the one about robotics.*

Or run it yourself:

| You want | Command |
|---|---|
| The posts of the newsletters you read | `substack-axi inbox` |
| The home feed and its tabs | `substack-axi feed`, `feed tabs` |
| One post with its text, and its comments | `substack-axi post <link> --full`, `post comments <link>` |
| A note with its replies | `substack-axi note <link>` |
| All posts of a newsletter, or those with some words | `substack-axi pub posts <publication> --search "<words>"` |
| Search notes, posts, people, newsletters, podcasts | `substack-axi search` |
| Like, save, restack, comment | `substack-axi post like <link>`, `post save`, `post restack`, `post comment` |
| Subscribe for free, or stop the e-mails only | `substack-axi pub subscribe <publication>`, `pub emails-off` |
| Write a note | `substack-axi note post --text "..."` prints the last step for your browser |

Every list, flag and example: `substack-axi --help`, or [the full command reference](skills/substack-axi/commands.md).

## Good to know

- **Notes, answers to notes and direct messages go out through the browser.** Substack takes them from its own page only. This tool does not
  imitate that check. It prints ready steps instead, and an agent with a browser tool follows them in your signed-in browser.
- **Features for authors are not built** (writing posts, subscribers, statistics of a publication): the account it was made with has no
  publication of its own.
- **Left out on purpose:** signing in and out, closing the account, and everything that costs money.
- **Your data stays with you.** The session is stored in `~/.config/substack-axi` on your machine and sent to Substack only.
- A command acts at once and does not ask. `--dry-run` shows what a change would send.
- When Substack changes something, run `substack-axi doctor`. The skill `substack-axi-maintain` leads an agent through the repair.

Development: [docs/development.md](docs/development.md) · How Substack works for a program: [docs/api-notes.md](docs/api-notes.md) ·
Licence: [MIT](../../LICENSE)

Not affiliated with Substack Inc..
