<p align="center"><img src="../../assets/x-axi.png" alt="x-axi: X from the command line, for agents" width="100%"></p>

# x-axi

A command line for X (Twitter) that an AI agent uses instead of a browser. It works on your own signed-in account, speaks
the site's own HTTP API, and prints compact screens that say where you are, what is there and what can be done next.

**85** of the 121 features of the site were compared with the live page. 21 more are built and tested against a stand-in of
the site only, and 15 run through your signed-in browser with exact steps the tool prints. `x-axi coverage` lists every one.

## Install

Needs [Node.js](https://nodejs.org) 22.18 or newer, and a browser on the same machine that is signed in to X.

```bash
git clone https://github.com/arda-tuz/axi-any-website.git
cd axi-any-website/tools/x-axi
npm install
npm run build
node dist/bin/x-axi.js setup install     # puts x-axi on PATH and installs its two agent skills
x-axi auth import --browser any          # takes the session from your signed-in browser, no password
```

Keep the folder: the command and the skills are links into it. To update, run `git pull`, `npm install` and `npm run build` here.

## Use

Ask your agent in plain words. The installed skill tells it which command to run:

> *What is new in my For You feed? Bookmark the posts about robotics into the folder "Robots".*

Or run it yourself:

| You want | Command |
|---|---|
| The For you feed, and the next page | `x-axi feed`, then the `--after` it prints |
| One post with its text, media, poll and quotes | `x-axi post <link>` |
| See the pictures and hear the video of a post | `x-axi post look <link>` |
| All comments, nested ones too | `x-axi comments <link> --all` |
| Somebody's posts, replies, reposts, media | `x-axi people posts @NASA` |
| Search by words, person, date, language | `x-axi search posts moon landing --latest` |
| Bookmarks, folders, a copy on disk | `x-axi bookmarks`, `bookmarks folders`, `bookmarks sync --out <folder>` |
| Like, follow, bookmark into a folder | `x-axi react like <link>`, `people follow @esa`, `bookmarks add <link> --folder <name>` |
| Post, comment, quote, repost | `x-axi write post --text "..."` prints the steps for your browser |

Every list, flag and example: `x-axi --help`, or [the full command reference](skills/x-axi/commands.md).

## Good to know

- **Posting goes through the browser.** X checks new posts, comments and reposts with a value its own page computes. This tool
  does not imitate that check. It prints ready steps instead, and an agent with a browser tool follows them in your signed-in browser.
- **Left out on purpose:** signing in and out, and changes to the account itself (profile, settings, deactivation).
- **Messages** that X encrypts can be listed but only read in the browser.
- **Your data stays with you.** The session is stored in `~/.config/x-axi` on your machine and sent to X only.
- A command acts at once and does not ask. `--dry-run` shows what a change would send.
- When X changes something, run `x-axi doctor`. The skill `x-axi-maintain` leads an agent through the repair.

Development: [docs/development.md](docs/development.md) · How X's API works: [docs/api-notes.md](docs/api-notes.md) ·
Licence: [MIT](../../LICENSE)

Not affiliated with X Corp.
