# __BIN__

An agent-facing command line for __SITE_NAME__ (`__ORIGIN__`). It does what the website does, over the
site's own HTTP API, and prints compact, structured output an agent can act on. Built on
`axi-site-kit` __KIT_VERSION__.

> This project was just scaffolded. It contains a working EXAMPLE against an invented bookshop
> (the feature group `src/features/books/`) so that everything builds and passes from the first
> minute. `PROGRESS.md` lists the phases that turn it into the real tool.

## Use

```sh
npm install
npm run build
node dist/bin/__BIN__.js            # the home view
node dist/bin/__BIN__.js --help     # every command
node dist/bin/__BIN__.js coverage   # what is covered, what needs a browser, what needs another role
node dist/bin/__BIN__.js setup install   # link `__BIN__` onto PATH and install both agent skills
```

A session comes from a signed-in browser, and nobody types a password: `__BIN__ auth import
--browser any` reads the site's cookies (and no other site's) from the profiles of the browsers on
this machine and keeps the first session __SITE_NAME__ accepts; `--browser chrome`, `firefox`,
`claude` (the browser pane of the Claude desktop app) and the others name one. `__BIN__ auth
import --file <file>` reads an export (a Cookie header, a Netscape cookie file or a JSON map).
`__BIN__ auth status` says who is signed in and where the session was taken from. The tool has no
switch, confirmation or refusal: what an agent may do with it is the four lines under "Safety" in
the generated usage skill.

## Layout

| Path | What it holds |
|---|---|
| `bin/__BIN__.ts` | The entry point; answers `--version` before anything else is loaded |
| `src/site.ts` | The site: origin, hosts, session cookies and tokens, and every site hook |
| `src/api.ts` | The requests of the site as a whole (who is signed in, the pages the surface reader fetches) |
| `src/cli.ts` | The site's part of the home view |
| `src/skill.ts` | What the two generated skills say about the site as a whole |
| `src/features/<group>/` | One feature group, one top-level command: see below |
| `fixtures/` | What the page was seen sending for the site-level requests: names and shapes, with a synthesized answer |
| `contract/baseline.json` | Response contracts (from the fixtures) and the recorded API surface (from `discover --write`) |
| `contract/params-allowlist.json` | Deliberate differences between the tool's requests and the page's, each with its reason; `"fixture": "*"` for one of every request |
| `docs/web-parity.md` | How a feature row is filled, the five statuses, and rows that belong to no group |
| `docs/needs-browser.md` | The format of a needs-browser section, and sections that belong to no group |
| `docs/api-notes.md` | How the site's API works, as learned |
| `docs/scope.md` | Why the user wants the tool, the site's own terms, the test area |
| `docs/gates.md` | The record of the trials, the review and the planted shape change |
| `docs/live-checks/` | One record per `covered` row of a command run against the live site (no output content) |
| `skills/` | The usage skill (with `needs-browser.md` and `coverage.json`) and the maintain skill, all generated |
| `test/e2e/` | The test world of the site and the tests of the site as a whole |
| `vendor/` | The `axi-site-kit` package this project was built with |
| `PROGRESS.md` | The phase ledger |

## Feature groups

A feature group is ONE folder, `src/features/<group>/`, and adds ONE top-level command named like
the folder. Nothing lists the groups: the CLI, the fake, the checks and the skills find them by
scanning `src/features/`. Deleting a folder removes the group (then `npm run baseline && npm run build:skills`).

| File | What it holds |
|---|---|
| `api.ts` | The group's operations: `export const operations = {...}; export const api = defineApi(site, operations)` |
| `commands.ts` | The command, as the default export: one command or a group of subcommands, named like the folder |
| `fixtures/*.json` | The group's recon fixtures (ids are unique in the whole project) |
| `fake.ts` | What the fake needs beyond the fixtures: `export default (fake) => state` |
| `<group>.test.ts` | The group's end-to-end tests |
| `parity.md` | The group's feature rows |
| `needs-browser.md` | Optional: the browser steps of its `needs-browser` rows |
| `home.ts` | Optional: the group's part of the home view (`export default async () => ({...})`) |
| `skill.ts` | Optional: the group's part of the skills (`export default defineGroupSkill({...})`) |
| `params-allowlist.json` | Optional: deliberate differences of this group's requests |

What an operation in `api.ts` can be (all from `axi-site-kit`):

| Builder | For |
|---|---|
| `rest`, `form`, `multipart` | A plain request, a form post, an upload |
| `rpc` | One URL, the method name in the body, the query, or both |
| `graphql`, `persisted` | A GraphQL document; a persisted one (a hash or an id stands for the document, `features` beside the variables, POST or GET) |
| `page` | A page as text |
| `pageData` | Data inside the page's HTML (a script variable, a JSON script element, an attribute), read as one object with `requires` like a JSON answer; its fixture is written with `recon fixture --page` |

A read may declare `cache: <seconds>`: inside that time it is answered from disk, `as_of` says how
old the answer is, and `--fresh` asks the site again. A write empties what was kept. A list the
site pages by a cursor uses `cursorFlags()`, `cursorPaging()` and `cursorView()`; one paged by
position uses `pagingFlags()`, `paging()` and `listView()`.

In a test, `world.fake.drift(<fixture id>, change)` changes an answer just before it is sent,
whoever built it: the way to plant a renamed field (`test/e2e/site.test.ts` has one).

A group imports from its own folder, from `src/site.ts` and from `test/e2e/harness.ts`, and from
no other group. So several builders can each build one group at the same time, and each checks
its own with

```sh
npm run test:group -- <group>
```

which type-checks the group's folder, runs its tests against the source (no shared `dist/`) with
a fake made of the site's fixtures and the group's alone, and checks its requests and its rows.
Two such runs share no port, no temp folder and no log.

## Develop

```sh
npm run check
```

checks the whole project, in this order, and stops at the first failure:

| Step | What it proves |
|---|---|
| `tsc` | The code type-checks |
| `site-kit skill --check` | Both skills, `needs-browser.md` and `coverage.json` are the ones the current commands and rows generate |
| `site-kit baseline --check` | The response contracts follow the fixtures |
| `site-kit verify-fixtures` | No item of a fixture has the same number in two fields, so a swapped field fails a test (`--fix` changes them) |
| `site-kit verify-skill` | Every command and flag the skills show exists; every command is in the usage skill; the safety lines are there |
| `site-kit verify-parity` | Every feature row has one of the five statuses and the evidence that status needs; every `needs-browser` row has a complete section |
| `npm test` | Build, then every end-to-end test (the site's and each group's) against the fake site |
| `site-kit verify-params` | The requests the fake received in those tests have the identity, the keys and the page-set headers of the page's requests |
| `site-kit verify-nav` | Every view of those tests says where it is (`page`), what opens a row (`open`), or what can be done with the item (`actions`); a write that cannot read its item back says why (`noDiff`) |

`npm run build:skills` regenerates the skills, `npm run baseline` the contracts.
`npm run check:final` is the stop rule of the build: `npm run check`, then
`site-kit verify-parity --final`, which also fails while a row is `open` or the example remains.

`npx site-kit words <row id> -- __BIN__ <command...>` lists every word of the site's raw answers that the
command's output lacks, by field; it stores nothing.

`npx site-kit walk -- __BIN__ <list command...>` goes through the live site by clicks: the list, a row, what it
offers, the neighbour below, knowing nothing but what each output said. It only reads. Where it stops, an agent would too.

`npx site-kit live-check <row id> -- __BIN__ <command...>` runs a command against the live site
and stores `docs/live-checks/<row id>.json` (the command, the exit code, the requests, writes and
downloads it sent, the hosts it asked, and the output's size, hash and shape; never the output). A `covered` row's `live:` date counts only with that record. No
check compares the output with the page: that is done by reading both.

Captures and session files stay out of commits: `.gitignore` covers `.recon/`, `*.har`, cookie and
session exports and `.env`. Fixtures keep the shapes the site sent with invented values.

## Environment

| Variable | Meaning |
|---|---|
| `__ENV___HOME` | State folder (session, settings, caches, drift reports). Default: `~/.config/__BIN__` |
| `__ENV___TIMEOUT_MS` | Per-request timeout |
| `__ENV___CONCURRENCY` | How many requests a bulk command keeps in flight (default 6; also `__BIN__ config set concurrency <n>`) |
| `__ENV___FEATURES` | Only these feature groups, comma-separated (a group's own test run sets it) |
| `__ENV___FRESH` | `1`: every read asks the site, like `--fresh` (a live check sets it) |
| `__ENV___SEND_LOG` | Append one line per sent request to this file, downloads included (names and shapes, no values) |
| `__ENV___BASE_URL`, `__ENV___BASE_URL_<HOST>` | Send requests to another address instead of the site (the tests point it at the fake) |
