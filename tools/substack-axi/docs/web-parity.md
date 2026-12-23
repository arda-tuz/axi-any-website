# Substack: what the page offers and which command covers it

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
npx site-kit live-check <row id> -- substack-axi <command...>
```

runs the command against the live site with the page open next to it. Compare the two field by
field, then write the record's date into the row (`live: YYYY-MM-DD`). The record
(`docs/live-checks/<row id>.json`) holds the command, the exit code, how many requests and writes
the run sent, and the output's size, hash and shape, never the output. A run that sent no request
compares nothing, and a write command's record must show the write (a dry run or a no-op does
not). A comparison older than 90 days no longer counts.

A row whose evidence says `never live: <why>` (it would reach people, or cannot be undone) is not run by
`live-check`, unless `--force` stands before the `--`.

`npx site-kit words <row id> -- substack-axi <command...>` lists the words of the site's raw answers that the
output lacks: run it on the ugliest real item before you call the row covered.

A command that answers from local state and never sends a request (a saved default, a setting)
is recorded with `npx site-kit live-check <row id> --local -- substack-axi <command...>`; its row
writes `fixtures: none`.

A finished row looks like this:

```
| books-search | Search the catalogue | Catalogue page, the search box | `substack-axi books --q <text>` | covered | fixtures: books-search; test: "books --q searches and says so when nothing matches"; live: 2026-01-05 |
```

No check can tell whether a command prints what the page shows: a command that sends the right
request and prints invented rows passes every offline check. The comparison with the live page
is the only defence, so make it with care.

## Features that belong to no group

| ID | Feature | Where on the page | Command | Status | Evidence |
|---|---|---|---|---|---|
| own-posts | Write, schedule, publish, edit and delete posts of an own publication | `<own>.substack.com/publish` |  | needs-role: no own publication: Settings offers "Create a publication", and the account has none |  |
| own-readers | Subscribers of an own publication: list, add, remove, export, statistics | `<own>.substack.com/publish/subscribers` |  | needs-role: no own publication: Settings offers "Create a publication", and the account has none |  |
| own-chat | Open threads in the chat of an own publication | `/chat`, New thread |  | needs-role: no own publication: Settings offers "Create a publication", and the account has none |  |
| own-lists | Keep the recommendations and lists of an own publication | a profile, Lists, New list |  | needs-role: no own publication: Settings offers "Create a publication", and the account has none |  |
| own-settings | Look, sections, domain, team, payments of an own publication | `<own>.substack.com/publish/settings` |  | needs-role: no own publication: Settings offers "Create a publication", and the account has none |  |
| own-moderation | Moderate comments and block readers of an own publication | a post of the own publication, Comments |  | needs-role: no own publication: Settings offers "Create a publication", and the account has none |  |
