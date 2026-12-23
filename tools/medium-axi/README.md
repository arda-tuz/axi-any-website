<p align="center"><img src="../../assets/medium-axi.png" alt="medium-axi: Medium from the command line, for agents" width="100%"></p>

# medium-axi

A command line for Medium that an AI agent uses together with your browser. Medium lets a program read its feeds and nothing else.
So the newest stories of a writer, a publication or a topic come at once, and for everything else a command prints one ready call
that an agent sends to the browser you are signed in to.

**4** of the 55 features of the site come straight from its feeds. 48 more run through your signed-in browser with exact steps the
tool prints; 40 of these were followed on the live site. 3 need a publication or a membership of your own.
`medium-axi coverage` lists every one.

## Install

Needs [Node.js](https://nodejs.org) 22.18 or newer, and an agent whose browser is signed in to Medium.

```bash
git clone https://github.com/arda-tuz/axi-any-website.git
cd axi-any-website/tools/medium-axi
npm install
npm run build
node dist/bin/medium-axi.js setup install  # puts medium-axi on PATH and installs its two agent skills
```

Keep the folder: the command and the skills are links into it. To update, run `git pull`, `npm install` and `npm run build` here.

## Use

Ask your agent in plain words. The installed skill tells it which command to run:

> *What did @ev write lately? Save the story about design to my reading list.*

Or run it yourself:

| You want | Command |
|---|---|
| The newest stories of a writer | `medium-axi people posts <@name>` |
| The newest stories of a publication or a topic | `medium-axi pub posts <publication>`, `topic posts <topic>` |
| Read a story | `medium-axi story view <link> --full` |
| Search | `medium-axi search` |
| Your home page, library and notifications | `medium-axi feed`, `library`, `notifications` |
| Clap, answer, save, repost | `medium-axi story clap <link>`, `story respond`, `story save`, `story repost` |
| Follow and mute | `medium-axi people follow <@name>`, `topic mute` |
| Write from Markdown, publish, schedule | `medium-axi write new --title "..." --text-file story.md`, `write publish` |

Every list, flag and example: `medium-axi --help`, or [the full command reference](skills/medium-axi/commands.md).

## Good to know

- **Most commands need an agent with a browser tool.** Medium checks for browsers before it shows a page, and this tool does not imitate
  one. A command that needs the page sends nothing, exits with `code: NEEDS_BROWSER`, and prints the whole way through the page as one
  call. `--script` prints it as a shell command instead.
- **No sign-in.** The feeds are public, and your browser has its own session. The tool stores none.
- **Not verified:** publications under a domain of their own, and scheduling a story to the last click.
- **Left out on purpose:** signing in and out, closing the account, membership and tips.
- A command acts at once and does not ask. `--dry-run` shows what a change would send.
- When Medium changes something, run `medium-axi doctor`. The skill `medium-axi-maintain` leads an agent through the repair.

Development: [docs/development.md](docs/development.md) · How Medium works for a program: [docs/api-notes.md](docs/api-notes.md) ·
Licence: [MIT](../../LICENSE)

Not affiliated with A Medium Corporation.
