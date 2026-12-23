<p align="center"><img src="../../assets/threads-axi.png" alt="threads-axi: Threads from the command line, for agents" width="100%"></p>

# threads-axi

A command line for Threads that an AI agent uses instead of a browser. It works on your own signed-in account, speaks
the requests of the site's own page, and prints compact screens that say where you are, what is there and what can be done next.
It covers what [x-axi](../x-axi) covers for X.

**67** of the 77 features of the site were compared with the live page. 9 more are built and tested against a stand-in of
the site only. 1 run through your signed-in browser with exact steps the tool prints.
`threads-axi coverage` lists every one.

## Install

Needs [Node.js](https://nodejs.org) 22.18 or newer, and a browser on the same machine that is signed in to Threads.

```bash
git clone https://github.com/arda-tuz/axi-any-website.git
cd axi-any-website/tools/threads-axi
npm install
npm run build
node dist/bin/threads-axi.js setup install  # puts threads-axi on PATH and installs its two agent skills
threads-axi auth import --browser any       # takes the session from your signed-in browser, no password
```

Keep the folder: the command and the skills are links into it. To update, run `git pull`, `npm install` and `npm run build` here.

## Use

Ask your agent in plain words. The installed skill tells it which command to run:

> *What is new in my Following feed? Save the posts about robotics into my folder "Robots".*

Or run it yourself:

| You want | Command |
|---|---|
| The For you feed, and the next page | `threads-axi feed`, then the `--after` it prints |
| One post with everything in it, and its thread | `threads-axi post <link>`, `post thread <link>` |
| See the pictures and hear the video of a post | `threads-axi post look <link>` |
| All replies | `threads-axi comments <link> --all` |
| Somebody's posts, replies, media | `threads-axi people posts @nasa` |
| Search posts and people | `threads-axi search posts <words>`, `search people <name>` |
| Saved posts and folders | `threads-axi saved`, `saved folders`, `saved add <link> --folder <name>` |
| Like, repost, follow | `threads-axi react like <link>`, `react repost`, `people follow @nasa` |
| Publish a post, a thread, a quote, a reply | `threads-axi write post --text "..."`, `write thread`, `write quote`, `write comment` |
| Schedule a post | `threads-axi drafts schedule --text "..." --at "2027-01-05 09:30"` |

Every list, flag and example: `threads-axi --help`, or [the full command reference](skills/threads-axi/commands.md).

## Good to know

- **Editing a published post goes through the browser.** Threads answers the request of a program with success and changes nothing, so
  the tool prints ready steps for your signed-in browser instead.
- **Search has no filters by person or date:** Threads ignores them.
- **Left out on purpose:** signing in and out, closing the account, the profile picture, and what `x-axi` does not do for X either (insights,
  translation, live chats).
- **Your data stays with you.** The session is stored in `~/.config/threads-axi` on your machine and sent to Threads only.
- A command acts at once and does not ask. `--dry-run` shows what a change would send.
- When Threads changes something, run `threads-axi doctor`. The skill `threads-axi-maintain` leads an agent through the repair.

Development: [docs/development.md](docs/development.md) · How Threads works for a program: [docs/api-notes.md](docs/api-notes.md) ·
Licence: [MIT](../../LICENSE)

Not affiliated with Meta Platforms, Inc..
