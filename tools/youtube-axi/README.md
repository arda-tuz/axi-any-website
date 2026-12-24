<p align="center"><img src="../../assets/youtube-axi.png" alt="youtube-axi: YouTube from the command line, for agents" width="100%"></p>

# youtube-axi

A command line for YouTube that an AI agent uses instead of a browser. It works on your own signed-in account, speaks
the requests of the site's own page, and prints compact screens that say where you are, what is there and what can be done next.

Its main use: an agent **understands a video without watching it**. It reads every word that is said, looks at frames of any moment on one picture, and
reads the comments. Most commands take about a second.

**39** of the 41 features were compared with the live page. 2 more are built and tested against a stand-in of the site only.
`youtube-axi coverage` lists every one.

## Install

Needs [Node.js](https://nodejs.org) 22.18 or newer, and a browser on the same machine that is signed in to YouTube. For saving films, and for videos without
subtitles, also [uv](https://docs.astral.sh/uv/), which fetches [yt-dlp](https://github.com/yt-dlp/yt-dlp) by itself; for films and frames `ffmpeg`.

```bash
git clone https://github.com/arda-tuz/axi-any-website.git
cd axi-any-website/tools/youtube-axi
npm install
npm run build
node dist/bin/youtube-axi.js setup install  # puts youtube-axi on PATH and installs its two agent skills
youtube-axi auth import --browser any       # takes the session from your signed-in browser, no password
```

Keep the folder: the command and the skills are links into it. To update, run `git pull`, `npm install` and `npm run build` here.

## Use

Ask your agent in plain words. The installed skill tells it which command to run:

> *What do they say about pricing in this video, and at which minute? Show me the slide.*

Or run it yourself:

| You want | Command |
|---|---|
| A video with its facts, description and chapters | `youtube-axi video <link>` |
| Every word that is said, or only the places | `youtube-axi video transcript <link>`, `--search "pricing"` |
| Frames of a moment on one picture | `youtube-axi video look <link> --from 9:40 --to 10:00` |
| The comments, with replies | `youtube-axi comments <link> --replies` |
| Search with filters | `youtube-axi search "rust async" --when month --length over-20` |
| A channel and its most popular videos | `youtube-axi channel @nasa`, `channel videos @nasa --order popular` |
| Your home page, subscriptions, history | `youtube-axi feed`, `feed subscriptions`, `history search <words>` |
| A post of a channel, its courses, its store | `youtube-axi post <link>`, `channel courses @3blue1brown`, `channel store @3blue1brown` |
| Playlists and watch later | `youtube-axi playlist`, `playlist add watch-later <link>` |
| Like, subscribe, comment | `youtube-axi video like <link>`, `channel subscribe @nasa`, `comments add <link> --text "..."` |
| A film, a piece of it, or its sound as a file | `youtube-axi video download <link> --quality 720`, `--from 1:00 --to 2:00`, `--audio` |

Every list, flag and example: `youtube-axi --help`, or [the usage skill](skills/youtube-axi/SKILL.md).

## Good to know

- **The session renews itself.** Google exchanges the cookies in your browser every few minutes; the tool takes them again from there. So stay signed in in that
  browser.
- **After a like, a subscription or a comment YouTube asks the page for a proof that it is a browser.** The tool sends none and does not pretend to be one. The changes held in
  all tests, but YouTube may weigh them less, or remove a comment later.
- **Opening the bell sets its number to 0**, as in the page. `notifications count` does not.
- **Films are the one thing YouTube rations.** After several downloads in a short time it asks for a person in a browser. The tool then says so and stops; words, frames and
  comments go on working, because they need no film.
- **One command after the other.** YouTube answers many requests at once with a pause.
- **Left out on purpose:** signing in and out, account and channel settings, uploading and Studio, live chat, poll votes, payments, and the page's "Ask about this video".
- **Your data stays with you.** The session is stored in `~/.config/youtube-axi` on your machine and sent to YouTube only.
- A command acts at once and does not ask. `--dry-run` shows what a change would send.
- When YouTube changes something, run `youtube-axi doctor`. The skill `youtube-axi-maintain` leads an agent through the repair.

Development: [docs/development.md](docs/development.md) · How YouTube works for a program: [docs/api-notes.md](docs/api-notes.md) ·
Licence: [MIT](../../LICENSE)

Not affiliated with Google LLC or YouTube.
