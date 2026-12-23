# Overleaf: scope

## Purpose

An agent works on the owner's Overleaf projects instead of driving a browser: it finds a project, reads and edits its
files while others may be typing, compiles, looks at the pages, reads and answers comments. It also replaces the
installed command `olcli`, so everything that one does has a command here (table below).

## Terms

| Term on the page | What it is |
|---|---|
| Project | A folder of files with one main file that is compiled |
| Archive, trash | Two places out of the list; only what is in the trash can be deleted or left on the page |
| Review panel | Comments on words of the text, and tracked changes |
| Version, label | A state in the history; a name somebody gave to one |
| Linked file | A file fetched from an address or another project, refreshed on demand |
| Library | References of the account, apart from any project |

## Test area

Live tests run only in projects made for the test, whose names say so and which are deleted afterwards. No other project is opened. Settings
of the account are changed one at a time and put back at once. Nobody is invited or notified.

## Left out

| What | Why |
|---|---|
| Closing the account, signing in and out, e-mail addresses, password, sessions | Account upkeep, not a task for an agent |
| Paying, plans, group and institution pages | Money, and pages of an administrator |
| AI assistance in the editor | An agent brings its own |
| The contact form | It writes to the company's support |
| Presentation mode, themes of the page, keyboard shortcuts | They are of use to eyes and hands only |

## What olcli does, and the command here

| olcli 0.16 | overleaf-axi |
|---|---|
| `list`, `info` | `projects list`, `projects view`, `files tree` |
| `project create`, `rename`, `rename-bulk` | `projects create`, `projects rename` (one at a time) |
| `pull`, `push`, `sync`, `--dry-run`, `--all`, `--delete`, `ignored` | `sync pull`, `sync push`, `sync both`, `sync status`, `.overleafignore` |
| `diff` with `--name-only`, `--latexdiff` | `sync diff`, `sync status`, `history diff --names`, `--latexdiff` |
| `upload`, `download`, `delete`, `rename`, `zip` | `files upload`, `files download`, `files delete`, `files move`, `projects download` |
| `compile`, `pdf`, `output` | `compile run`, `compile pdf`, `compile output`, `compile log` |
| `comments` | `review list`, `add`, `reply`, `resolve`, `reopen`, `delete` |
| `changes accept`, `reject` | `review accept`, `review reject` |
| A git remote helper, an MCP server, other Overleaf servers | Not here: an agent has `sync`, a shell, and overleaf.com |

## Official ways

Overleaf offers git access, GitHub and Dropbox synchronisation on paid plans, and names an MCP server in its help. None of
them compiles, shows errors, comments or history to an agent on a free plan.
