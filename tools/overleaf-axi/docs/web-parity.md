# Overleaf: what the page offers and which command covers it

One row per feature of the website, as a person meets it on the page. The whole inventory is the
scope: every feature of the page gets a row, and every row ends in one of five statuses. The rows
of a feature group live next to its code, in `src/features/<group>/parity.md`; a row that belongs
to no group goes into the table at the end of this file. `site-kit verify-parity` (part of
`npm run check`) reads all of them and fails when a row claims more than its evidence shows;
`npm run check:final` is the stop rule of the build.

## How to fill a row

`| ID | Feature | Where on the page | Command | Status | Evidence |`

- **ID**: a short name for the row, lower-case letters, digits and dashes (`books-search`),
  unique in the project. It names the row's live-check record and its needs-browser section.
- **Feature**: what a person does, in the page's words.
- **Where on the page**: the page and the control, so that somebody else can find it.
- **Command**: the command that does it, in backticks. It must exist, with the flags shown.
  Empty for a row that is not built.
- **Status**, one of five:

| Status | Means | Evidence the row needs |
|---|---|---|
| `covered` | Built, tested against the fake, and compared with the live page | `fixtures: <ids>; test: "<title>"; live: YYYY-MM-DD` with its live-check record |
| `built: <reason>` | Built and tested against the fake; the live comparison is impossible for exactly one reason: `no-live-instance` (nothing of the kind exists that this account can reach), `account-change` (it would change the account itself: name, email address, password, membership), `reaches-people` (it would notify or affect real people outside the test area). A detail may follow after a colon | `fixtures: <ids>; test: "<title>"` |
| `needs-role: <why>` | This account lacks the permission. The reason says which permission, and how that was seen | none |
| `needs-browser` | Impossible over plain HTTP. The row has a section in the needs-browser file (`docs/needs-browser.md` says how it is written). The command cell is empty, or names a command made with `defineHandOver`, which checks the input and prints the steps | its section; `steps followed: YYYY-MM-DD` once somebody did the steps on the live site |
| `open` | Not done yet | none |

There is no status in between: a feature is done in one of the first four ways, or it is `open`,
and `npm run check:final` fails while any row is `open`.

## The live comparison of a `covered` row

```
npx site-kit live-check <row id> -- overleaf-axi <command...>
```

runs the command against the live site with the page open next to it. Compare the two field by
field, then write the record's date into the row (`live: YYYY-MM-DD`). The record
(`docs/live-checks/<row id>.json`) holds the command, the exit code, how many requests and writes
the run sent, and the output's size, hash and shape, never the output. A run that sent no request
compares nothing, and a write command's record must show the write (a dry run or a no-op does
not). A comparison older than 90 days no longer counts.

A row whose evidence says `never live: <why>` (it would reach people, or cannot be undone) is not run by
`live-check`, unless `--force` stands before the `--`.

`npx site-kit words <row id> -- overleaf-axi <command...>` lists the words of the site's raw answers that the
output lacks: run it on the ugliest real item before you call the row covered.

A command that answers from local state and never sends a request (a saved default, a setting)
is recorded with `npx site-kit live-check <row id> --local -- overleaf-axi <command...>`; its row
writes `fixtures: none`.

A finished row looks like this:

```
| books-search | Search the catalogue | Catalogue page, the search box | `overleaf-axi books --q <text>` | covered | fixtures: books-search; test: "books --q searches and says so when nothing matches"; live: 2026-01-05 |
```

No check can tell whether a command prints what the page shows: a command that sends the right
request and prints invented rows passes every offline check. The comparison with the live page
is the only defence, so make it with care.

## Features that belong to no group

| ID | Feature | Where on the page | Command | Status | Evidence |
|---|---|---|---|---|---|
| track-own | Write own changes as tracked changes | The editor, Reviewing |  | needs-role: a paid plan of the project's owner (the free plan answers 403 to `track_changes`) |  |
| github-sync | Keep a project in step with a GitHub repository | The editor, Integrations, GitHub |  | needs-role: a paid plan of the project's owner (the page shows an offer to buy) |  |
| dropbox-sync | Keep all projects in step with Dropbox | `/user/settings`, Integrations |  | needs-role: a paid plan of the project's owner (the page shows an offer to buy) |  |
| git-access | Clone a project with git | The editor, Integrations, Git |  | needs-role: a paid plan of the project's owner (the page shows an offer to buy); `sync` does the same work |  |
| reference-managers | Link Zotero, Mendeley or Papers | `/user/settings`, Integrations |  | needs-role: a paid plan of the project's owner (the page shows an offer to buy) |  |
| symbol-palette | Pick symbols from a palette | The editor, below the text |  | needs-role: a paid plan of the project's owner; an agent writes the command itself |  |
| full-history | See the history beyond the last 24 hours | The editor, History |  | needs-role: a paid plan of the project's owner (`account view` prints it) |  |
