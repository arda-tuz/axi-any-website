# kit

The reusable foundation of every website AXI: a library, a set of checks, a project template and the
scaffolder that turns the template into a project. Version 0.10.0.

A website AXI is an agent-facing command line for one website. It does what the site's own page does, over
the site's own HTTP API, and prints compact, structured output an agent can act on. Everything such a tool
needs that is NOT about its one site lives here, so that a generated CLI consists only of what is true of
its site: which cookies make a session, which requests exist, which commands there are.

```sh
npm install
npm run check                                  # build, type-check, the whole end-to-end suite
bin/create-site-axi bookshop --url https://bookshop.example --out ../bookshop-axi
bin/create-site-axi bb --url https://blue-books.example --name "Blue Books" --out ../bb-axi
```

Node 22.18 or newer (the sources run through Node's type stripping; the package is compiled with `tsc`).
The scaffolder packs the kit at scaffold time into the project's `vendor/`; nothing is vendored here. The
site's display name is `--name`, else it is read from the address (`blue-books.example` gives "Blue Books"),
never from an abbreviated command name.

## What is in it

| Path | What it is |
|---|---|
| `packages/site-kit/` | `axi-site-kit`, the npm package a generated CLI depends on, and its `site-kit` bin |
| `template/` | The project every scaffold starts from: a working example against an invented bookshop |
| `bin/create-site-axi`, `scaffold/create.ts` | The scaffolder |
| `docs/fixture-format.md` | The contract between the capture instrument (recon) and the kit: one captured request per file |
| `docs/output-vocabulary.md` | Every element of a command's output, with one example each |
| `test/e2e/` | The suite: it scaffolds a project, runs that project's own checks, then drives its CLI |
| `NOTICE` | What was adapted from other projects |

## No safety in code

The kit holds no switch, no confirmation, no refusal, no pacing and no masking. A site AXI prints the site's
data as it is and sends what it is told to send. What an agent may do with it is four fixed lines under
"Safety" in the generated usage skill (`SAFETY` in `tooling/skill.ts`; `verify-skill` fails when they are
missing): reading changes nothing; state-changing commands only when the user asked; never write the
user's private information unasked; when the user asked, do it. The skill and `--help` mark every command
that changes state.

What is left is correctness: every operation says whether it is a `write`. A read is retried after a
network failure, a write is sent once. A GET or HEAD is a read; every other method is a write unless the
operation says `write: false`.

## What the library gives a site CLI

```ts
export const site = defineSite({ id, name, bin, version, description, origin, hosts, session, hooks });   // src/site.ts
export const operations = { "books-list": rest("GET", "/api/books", { requires: [...] }) };               // src/features/books/api.ts
export const api = defineApi(site, operations);
```

| Area | What the kit does | Module |
|---|---|---|
| Arguments | Declared flags and positionals, strict parsing, generated `--help`, `--json` and `--fresh` everywhere | `args.ts` |
| The CLI | The home view with live content, help by kind, the `--version` fast path, Node's compile cache, error formatting | `cli.ts`, `fast-path.ts` |
| Errors | A closed list of codes, exit codes 0 / 1 / 2, a `retry` hint and `help` lines on every error | `errors.ts` |
| State | One folder per tool (`~/.config/<bin>`, 0700): session (0600), settings, kept answers, drift reports | `state.ts`, `cache.ts` |
| Session | A cookie jar plus named tokens, each with where it is sent and how a fresh one is obtained | `site.ts`, `http.ts` |
| Operations | `rest`, `rpc`, `graphql`, `persisted`, `form`, `multipart`, `upload`, `page`, `pageData`: see below | `http.ts`, `page-data.ts` |
| Sending | Over `node:http` with kept connections: only declared headers and those HTTP needs, never `sec-fetch-*` | `sender.ts` |
| Downloads | Streamed, resumed with `Range`, never overwriting, with SHA-256 and a manifest; each row keeps the host that served the file | `download.ts` |
| Contracts | `requires` on every answer; a failed one writes a drift report and stops with `<SITE>_CHANGED`. Shapes know maps (`{"*": S}`) | `contract.ts` |
| Output | The snapshot vocabulary: `view`, `as_of`, `count`, `showing`, empty states, `listView` (offsets), `cursorView` (cursors), `moves`, `changed` | `snapshot.ts` |
| Lists over pages | `walkPages`: exactly `--limit` rows over the site's own pages, a cursor that goes on with the next row | `pages.ts` |
| Rich text | `htmlText`, `markdownText`: tables, lists, code, entities, links as the page shows them | `rich-text.ts` |
| Hand-overs | `defineHandOver`: checks the input, prints the page and the steps, for what only the page can do; `prepares`: what it does over HTTP first | `hand-over.ts` |
| Guesses | A second request that needs only an id goes out together with the first | `guess.ts` |
| Recipes | The steps of a hand-over as data, printed as ONE call for a browser tool (`batch`) or as a script for a shell | `recipe.ts` |
| Going through | `page`, `tabs`, `open`, `actions` on every view; `place`: where an item stood in the list it was opened from | `snapshot.ts`, `trail.ts` |
| Looking | `sheets`: many pictures and video frames on one labelled sheet; `words`: subtitles or speech as text. Needs `ffmpeg`, and `uv` for speech | `look.ts` |
| Writes | `defineWrite`: one request or several `steps`; names the target, `--dry-run` prints the exact request (and says so when it had to read to build it), the state after comes from the answer or a read (`settle`: again after a pause); a break between steps is `partial` | `write.ts` |
| Feature groups | One folder per group, assembled by scanning `src/features/` | `features.ts`, `layout.ts` |
| Built-in commands | `auth`, `config`, `api`, `coverage`, `doctor`, `discover`, `setup install`, `update` | `commands/` |
| Testing | A fake site made of the fixtures plus each group's behaviour; a subprocess harness with an isolated HOME | `axi-site-kit/testing` |

### Operations

| Builder | For |
|---|---|
| `rest(method, path, options)` | A plain request. Path templates (`/api/books/{id}`), `fixed` query / body / headers |
| `rpc(path, name, { write, methodIn })` | One URL, the method name in the body, the query, or `"both"` |
| `graphql(path, name, document)` | A GraphQL document; a `query` is a read, anything else a write |
| `persisted(path, name, { write, hash \| id, idKey, method, features, nameInPath })` | A persisted GraphQL operation: an Apollo hash in `extensions`, or a document id as a member, or the id in the path. `features` is sent beside the variables. With `method: "GET"` everything travels as JSON text in the query. A hash the site no longer knows is `<SITE>_CHANGED` |
| `form`, `multipart`, `upload` | A URL-encoded form post; an upload with fields; an upload whose body is the bytes of one file, with headers per call |
| `page(path)` | A page as text, for the surface reader or a command that extracts by itself |
| `pageData(path, { data, requires })` | Data inside the page's HTML: each named spot is `{ variable }`, `{ script }` (the id of a JSON script element) or `{ attribute, element? }`, optionally with `at` (a dot path). The answer is one object keyed by the spot names, with the same `requires`, baseline contract and drift behaviour as a JSON answer. Its fixture is a page fixture (`recon fixture --page`; `docs/fixture-format.md`, "Page fixtures") |

Options every builder takes: `requires`, `unwrap`, `host`, `auth`, `summary`, `surfaceKey`, `probe`, and
`cache: <seconds>` for a read.

### Speed

| What | How |
|---|---|
| Kept answers | A read that declares `cache: <seconds>` is answered from `cache/responses/` inside that time; `as_of` then says how old it is. `--fresh` (or `<PREFIX>_FRESH=1`) asks the site. `cache: 0` keeps the answer for conditional requests only (`If-None-Match`, 304). Any write sent, a sign-in and a sign-out empty the store; `auth`, `api`, `doctor`, `discover` and every write command always ask |
| TLS hello in one packet | Node 24 offers a post-quantum key share first, which makes the hello two packets and, on some networks, the handshake several times slower. The kit offers the classic groups first and the hybrid last (`site.http.tlsGroups` overrides, `"auto"` is Node's own list) |
| The agent's turns | The home view and the answer to an unknown command hold a map of all commands with what each needs; a group's `--help` and an unknown subcommand hold every usage with all flags. Each saved turn is worth four requests |
| Hand-overs | All steps of a page are one script with only the helpers they use, because the agent has to write it again; it ends with the address of the new item, which replaces the read-back |
| An id behind a name | `guessing`: the id of the last run is used in parallel with asking for it |
| A change that shows late | `settle: true` looks again after 0.3, 0.9 and 2.8 s |
| Start-up | `--version` is answered before anything loads; Node's compile cache is on |

### Signing in without typing a password

```
<bin> auth import --browser <any|chrome|chromium|brave|edge|vivaldi|opera|firefox|claude> [--profile <name or path>]
<bin> auth import --file <path> | < stdin        # a Cookie header, a Netscape cookie file, or JSON
<bin> auth status                                # who is signed in, and `from`: where the session was taken
```

`--browser` reads the site's cookies from the browser's own profile on this machine, as
`yt-dlp --cookies-from-browser` does. Only rows whose host is one of the site's hosts are queried; the
database is opened read-only where it lies (without locks when the running browser holds one), never
copied, never written. Chromium values are decrypted with the browser's key from the desktop keyring
(`secret-tool`, or `kwallet-query` on KDE); Firefox values are plain; a Firefox container is a session of
its own. Every profile is tried, the one used last first, and the first whose session the site accepts
(`whoami`) is stored; `any` does that across all browsers. `claude` is the browser pane of the Claude
desktop app (`~/.config/Claude/Partitions/*/Cookies`). Linux is implemented; `browser-cookies.ts` has one
table per platform to add another. No cookie value or key appears in any output.

`auth login` exists only when a site supplies the hook.

## How a generated CLI is laid out

```
bookshop-axi/
  bin/bookshop-axi.ts        entry
  src/site.ts                the site: origin, hosts, session, hooks
  src/api.ts                 requests of the site as a whole (who is signed in, the surface reader's pages)
  src/cli.ts, src/skill.ts   the site's part of the home view and of the skills
  src/features/<group>/      ONE feature group = ONE top-level command:
    api.ts  commands.ts  fake.ts  <group>.test.ts  parity.md  fixtures/*.json
    [needs-browser.md] [home.ts] [skill.ts] [params-allowlist.json]
  fixtures/*.json            site-level fixtures
  contract/baseline.json     response contracts (generated) + API surface (recorded)
  docs/                      web-parity.md, needs-browser.md, api-notes.md, scope.md, gates.md, live-checks/
  skills/<bin>/              SKILL.md, needs-browser.md, coverage.json, commands.md with more than 80 commands (generated)
  skills/<bin>-maintain/     SKILL.md (generated)
  test/e2e/                  harness.ts, site.test.ts
  vendor/axi-site-kit-<version>.tgz
  PROGRESS.md                the phase ledger
```

Nothing lists the groups: the CLI, the fake, the checks and the skills find them by scanning
`src/features/`. A group imports from its own folder, `src/site.ts` and `test/e2e/harness.ts`, and from no
other group, so several builders can each build one group at the same time and check it with

```sh
npm run test:group -- <group>      # types of the folder, its tests from source, its requests, its rows
```

A row of the group may name a command of another group (one implementation, two places on the page): that
group's commands are loaded for the check when a row names them. Two such runs share no port, no temp folder, no log and no `dist/`. Deleting a group's folder removes the
group (the example `books` included); then `npm run baseline && npm run build:skills`.

## Feature rows

Every feature of the page is a row (`| ID | Feature | Where on the page | Command | Status | Evidence |`)
in its group's `parity.md`. The whole inventory is the scope; there are exactly two exclusions.

| Status | Means | Evidence |
|---|---|---|
| `covered` | Built, tested against the fake, compared with the live page | `fixtures: <ids>; test: "<title>"; live: YYYY-MM-DD` with its live-check record |
| `built: <no-live-instance\|account-change\|reaches-people>[: detail]` | Built and tested against the fake; a live comparison is impossible for that one reason | `fixtures: <ids>; test: "<title>"` |
| `needs-role: <why>` | This account lacks the permission (exclusion 1) | none |
| `needs-browser` | Impossible over plain HTTP (exclusion 2): its section in the group's `needs-browser.md` says how an agent does it in a browser. It may name a command made with `defineHandOver` | its section; `steps followed: YYYY-MM-DD` when somebody did them on the live site |
| `open` | Not done yet | none |

`never live: <why>` in the evidence of any row keeps `live-check` and `words` from running it (`--force` runs it).

`setup install` ships `skills/<bin>/needs-browser.md` and `coverage.json` with the usage skill, and
`<bin> coverage [--status <s>] [--json]` reads them without the project's sources and without the network:
the needs-browser rows (id, feature, where, why, steps, inputs, verify, axi_help) and the needs-role rows
(id, feature, reason).

## The checks

`npm run check` in a generated project runs them in this order and stops at the first failure.

| Check | What it proves | What it cannot prove |
|---|---|---|
| `tsc` | The code is consistent with the kit's types | |
| `site-kit skill --check` | Both skills, `needs-browser.md` and `coverage.json` are what the current commands and rows generate | That the prose in `skill.ts` is true |
| `site-kit baseline --check` | `contract/baseline.json` follows the fixtures (a page-data operation's contract comes from its page fixture's spots) | That the fixtures still describe the live site (that is `doctor`) |
| `site-kit verify-fixtures` | No item of a fixture has the same number in two fields, so a command that prints one for the other fails a test (`--fix` changes them) | That a test looks at the field |
| `site-kit verify-skill` | No skill names a command or flag that does not exist; every command is in the usage skill; the safety lines are there; the operations and files the maintain skill's facts rely on exist; `--version` and `package.json` agree | That an example's values make sense |
| `site-kit verify-parity` | Every row has an id, one of the five statuses and the evidence that status needs; every read or write command has a row | That the output was compared with the page and agreed with it |
| `npm test` | Build, then every end-to-end test against the fake | Anything about the live site |
| `site-kit verify-params` | What the FAKE received in those tests has the identity, query keys, body keys and page-set headers of the captured requests; every fixture was sent, every operation is backed (a discriminator the request carries in two places may be named in either); every spot of a page-data operation is recorded in a page fixture | That the values are right, and anything on a path no test runs |
| `site-kit verify-nav` | Every read command says what its output is (`screen`); in the recorded outputs a list has `page` and `open`, an item `page` and `actions`; every command offered in `open`, `tabs` and `actions` exists; a write that never had a `read` in those tests does not offer `--diff` | That `tabs` names all the page's tabs, that `place` is there and right: `site-kit walk` on the live site, and your own reading, show that |

`npm run check:final` adds `site-kit verify-parity --final`: it fails while a row is `open`, while the
example remains, and for an empty inventory.

`npx site-kit live-check <row id> [--local] [--force] -- <bin> <command...>` runs the built command against the real
origin (with `<PREFIX>_FRESH=1`, so a kept answer does not stand in for the site) and stores
`docs/live-checks/<row id>.json`: the command with its flags (a placeholder stands for every value it was
given, so a name or an address used in a check is never kept), the date, the exit code, how many requests, writes and
downloads the run sent, the hosts it asked (an alias of the site's own, or the name of a file store a
download moved on to), and the output's size, hash and shape. Never the output. No check compares the
output with the page: that is done by reading both.

`npx site-kit words <row id> -- <bin> <command...>` helps with that reading: it takes the raw answers the site
gave to this run and lists every word of their text fields that the output lacks. It is a list, no gate, and
nothing is stored.

## Testing a site CLI

`openProjectWorld` (the template's `test/e2e/harness.ts`) starts a fake made of the fixtures and each
group's `fake.ts`, and runs the CLI as a subprocess with a HOME of its own.

- `world.signIn()` imports the test session; when that fails it closes the world and rejects with the
  command's output and the fake's problems, so a `before()` fails at once.
- A handler's answer is checked against its fixture's shape; a handler that builds a page is checked
  against the page fixture's spots.
- Handlers of one fixture chain: the one added last is asked first (a test, then the group's `fake.ts`, then
  the site's `harness.ts`), and one that returns `undefined` passes the request on; when all pass, the fixture
  answers. So a handler answers for the ids it knows and leaves the rest.
- `npm test` loads every group's fixtures and fakes, and still gives each group's test file the answers it gets in
  `npm run test:group`: where two groups have a fixture of the same request, the running file's group answers,
  and on the shared fixtures of `fixtures/` only that group's handlers and the site's are asked. The tests in
  `test/e2e/` get the behaviour of all groups. The test files run several at a time (half the processors, at most 6).
- `fake.drift(fixtureId, change, times?)` changes an answer just before it is sent, whoever built it: the
  way to plant a renamed field. `fake.override`, `fake.select`, `fake.cut` do the rest.

## Environment of a generated CLI

`<PREFIX>` is the command name in upper case with underscores (`BOOKSHOP_AXI`).

| Variable | Meaning |
|---|---|
| `<PREFIX>_HOME` | State folder. Default `$XDG_CONFIG_HOME/<bin>` or `~/.config/<bin>`. A second checkout of one tool uses it to get a state folder of its own |
| `<PREFIX>_TIMEOUT_MS` | Per-request timeout |
| `<PREFIX>_CONCURRENCY` | How many requests a bulk command keeps in flight |
| `<PREFIX>_FRESH` | `1`: like `--fresh` on every command |
| `<PREFIX>_FEATURES` | Only these feature groups, comma-separated |
| `<PREFIX>_BASE_URL`, `<PREFIX>_BASE_URL_<HOST>` | Send the requests of the main origin, or of a host alias, to another address (the tests point it at the fake) |
| `<PREFIX>_ANSWER_LOG` | Append what the site answered, for `site-kit words`. The account's own data: a file for this user alone, deleted by `words` |
| `<PREFIX>_SEND_LOG` | Append one line per sent request, downloads included (names and shapes, no values) |
| `<PREFIX>_PLAN_LOG` | Append one line per planned write: the command and whether its plan can read the item (the tests set it, `verify-nav` reads it) |

`SITE_KIT_TEST_FILES=<n>` sets how many test files `npm test` runs at a time (`1`: one after the other).

`create-site-axi` refuses a command name whose state folder, installed command or skill folder already
exists, says which, and names `<PREFIX>_HOME`.

## The suite

`npm test` runs `test/e2e/` in order; there are no unit tests. `01` scaffolds a project into a temp folder
with an isolated HOME and runs its own `npm run check`. `02` to `06` drive its built CLI against its fake
site (reads, errors and drift, writes, auth and install, downloads). `07` plants defects in copies and
expects each check to name them. `08` rewrites the session shape. `09` covers feature groups, `10` speed,
`11` data inside a page, `12` what a builder of a real site ran into (maps, cursor paging, persisted
GraphQL, downloads in the send log, planted drift, a discriminator in two places, a failing sign-in, a
live check against a local site, the site's name), `13` the browser import against fabricated profiles
with the keyring's tools replaced by scripts. `14` covers lists over pages, changes in steps, hand-overs, rich
text, `words`, `never live`, `verify-fixtures`. `15` covers going through a site and `verify-nav`, `16` pictures and films on sheets (with the real `ffmpeg`), `17` does every act of a
recipe in a real Chrome, from the `batch` and from the `--script` (skipped where there is no Chrome), `18` what goes over the wire, seen by a
plain HTTP server. `99` removes the temp project (`KIT_E2E_KEEP=1` keeps it).
Never run two checks at once: they share the pointer to that project.

## Limits

- Reading a browser's cookies is implemented for Linux. Chromium values with a prefix newer than `v11`
  (none is written on Linux today) are counted and left out.
- A script variable that is a JavaScript literal and not JSON is not a page-data spot: fetch the page with
  `page()` and extract in the command.
- Contracts describe types, not meaning. `verify-params` compares keys, kinds and header names, not values.
- No check knows whether what a command prints is true (`verify-nav` sees only that it says where it is and what opens). The live comparison is the only defence against wrong output,
  and its record proves that the command ran and reached the site, not that anybody compared.
- HTTP/2, a TLS session kept on disk and a resident helper process were measured or weighed and not
  added.
- The suite runs on Node 24 and reaches no live site.
