<p align="center"><img src="../../assets/overleaf-axi.png" alt="overleaf-axi: Overleaf from the command line, for agents" width="100%"></p>

# overleaf-axi

A command line for Overleaf that an AI agent uses instead of a browser. It works on your own signed-in account, edits files live
beside people who are typing, compiles, shows errors and pages, and keeps a project and a folder on your computer in step. A free
plan is enough.

**85** of the 102 features of the site were compared with the live page. 10 more are built and tested against a stand-in of
the site only. 7 need a paid plan.
`overleaf-axi coverage` lists every one.

## Install

Needs [Node.js](https://nodejs.org) 22.18 or newer, and a browser on the same machine that is signed in to Overleaf.

```bash
git clone https://github.com/arda-tuz/axi-any-website.git
cd axi-any-website/tools/overleaf-axi
npm install
npm run build
node dist/bin/overleaf-axi.js setup install  # puts overleaf-axi on PATH and installs its two agent skills
overleaf-axi auth import --browser any       # takes the session from your signed-in browser, no password
```

Keep the folder: the command and the skills are links into it. To update, run `git pull`, `npm install` and `npm run build` here.

## Use

Ask your agent in plain words. The installed skill tells it which command to run:

> *Compile my thesis, fix the errors, and answer the open comments.*

Or run it yourself:

| You want | Command |
|---|---|
| Your projects | `overleaf-axi projects` |
| Read a file, change some words in it | `overleaf-axi files read <project> main.tex`, `files edit <project> main.tex --old '...' --new '...'` |
| Compile: errors with file and line, then the PDF | `overleaf-axi compile run <project>`, `compile pdf <project>` |
| See the pages as pictures | `overleaf-axi compile look <project>` |
| Work in a folder on your computer | `overleaf-axi sync pull <project> <folder>`, then `sync both` in it |
| Comments on the text | `overleaf-axi review list <project>`, `review add`, `review reply`, `review resolve` |
| What changed, and an old version back | `overleaf-axi history list <project>`, `history diff` |
| References of a project | `overleaf-axi refs list <project>`, `refs add` |
| A project from a template or a zip | `overleaf-axi templates search <words>`, `projects upload <file.zip>` |
| Overleaf's help | `overleaf-axi learn search <words>` |

Every list, flag and example: `overleaf-axi --help`, or [the full command reference](skills/overleaf-axi/commands.md).

## Good to know

- **Edits keep comments in place.** `files edit` and `sync` send only what changed, so comments stay on their words, and two people's changes to
  different places of a file are put together. Where both changed the same place, the tool says so and changes nothing until you choose.
- **What a paid plan adds is not built:** GitHub and Dropbox synchronisation, git access, history beyond the last day, own tracked changes.
- **Left out on purpose:** signing in and out, closing the account, password and addresses, everything that costs money.
- **Your data stays with you.** The session is stored in `~/.config/overleaf-axi` on your machine and sent to Overleaf only.
- A command acts at once and does not ask. `--dry-run` shows what a change would send.
- When Overleaf changes something, run `overleaf-axi doctor`. The skill `overleaf-axi-maintain` leads an agent through the repair.

Development: [docs/development.md](docs/development.md) · How Overleaf works for a program: [docs/api-notes.md](docs/api-notes.md) ·
Licence: [MIT](../../LICENSE)

Not affiliated with Digital Science UK Limited (Overleaf).
