# axi-site-kit

What every website AXI shares. A site CLI declares its site (`defineSite`), its requests (`defineApi`) and
its commands, one folder per feature group, and calls `runCli`; the package brings strict flags and
generated help, the error taxonomy, session and state, the HTTP client, kept answers, downloads with
resume, contract checks and drift reports, the snapshot vocabulary, writes (`defineWrite`), and the
commands `auth`, `config`, `api`, `coverage`, `doctor`, `discover`, `setup` and `update`.

The package holds no switch, no confirmation, no refusal, no pacing and no masking: a site AXI prints the
site's data as it is and sends what it is told to send.

| Import | For |
|---|---|
| `axi-site-kit` | everything a site CLI's `src/` needs |
| `axi-site-kit/fast-path` | `tryFastPath`, for the entry point: `--version` before the command graph loads |
| `axi-site-kit/testing` | `startFake` (a fake site made of recon fixtures), `openProjectWorld` and `createWorld` (the subprocess harness) |

The `site-kit` bin runs in a project root:

| Command | Does |
|---|---|
| `site-kit skill [--check]` | Generates both skills, `needs-browser.md` and `coverage.json`, and with more than 80 commands `commands.md` (the skill then names the commands, the file has their flags and summaries); `--check` fails when a committed one is stale |
| `site-kit baseline [--check]` | Builds the response contracts of `contract/baseline.json` from the fixtures |
| `site-kit verify-skill` | Every command and flag the skills show exists; every command is in the usage skill; the safety lines are there |
| `site-kit verify-parity [--final]` | Every feature row (`docs/web-parity.md` and each group's `parity.md`) has one of the five statuses and its evidence; `--final` is the stop rule (no row is `open`) |
| `site-kit verify-nav` | Every read command says what its output is (`screen`), carries what that needs (`page`, `open`, `actions`), and offers only commands that exist |
| `site-kit walk [--steps <n>] -- <bin> <list command...>` | Goes through the live site by the outputs alone, reads only: the list, a row, its neighbour; says where it was left without a next step |
| `site-kit verify-params` | The requests the fake received in the end-to-end run have the identity and the keys of the page's requests |
| `site-kit live-check <row id> [--local] [--force] -- <bin> <command...>` | Runs one command against the live site and records that it ran (`docs/live-checks/<row id>.json`; never the output). A row that says `never live: <why>` is refused without `--force`; a failed run does not replace the record of one that worked |
| `site-kit verify-fixtures [--fix]` | No item of a fixture has the same number in two fields (a test could not tell them apart); `--fix` gives them different ones |
| `site-kit words <row id> [--force] -- <bin> <command...>` | Runs one read command and lists every word of the text fields of the site's raw answers that the output lacks, by field; stores nothing |
| `site-kit group <name>` | One feature group's own check, safe next to another group's (`npm run test:group -- <name>`) |
| `site-kit test` | Every end-to-end test file (the site's and each group's) against the built CLI |
| `site-kit e2e-log --reset` | Starts a fresh log of received requests (called by `npm test`) |

`docs/fixture-format.md` and `docs/output-vocabulary.md` in this package are the two specifications a site
author works against. A new project is made with the kit's `create-site-axi`, not by hand.

## Declaring requests

Every request a site CLI can send is one entry of an `operations` object given to `defineApi(site, operations)`:

| Builder | Request |
|---|---|
| `rest(method, path, options)` | `GET /api/books/{id}`; a JSON body for the other methods (`body: "form"` or `"none"` to change it) |
| `rpc(path, name, options)` | `POST` to one URL with the method name in the body (`methodIn: "query"` or `"both"` to move it; `methodKey`, `paramsKey` to rename the members). `write` must be stated |
| `graphql(path, operationName, document, options)` | `POST` with `operationName`, `query` and `variables`; the answer is unwrapped from `data` |
| `persisted(path, operationName, options)` | A persisted GraphQL operation: `hash` (an Apollo hash under `extensions.persistedQuery`), or `id` (a document id, member name `idKey`, default `id`), or neither with `nameInPath: true` (the path names the document). `features` is a constant object sent beside the variables. `method: "GET"` sends everything as JSON text in the query. `write` must be stated. A hash or id the site no longer knows is `<SITE>_CHANGED` |
| `form(method, path, options)` | A URL-encoded form post |
| `multipart(path, options)` | A multipart upload: files in `input.files`, other fields in `input.body` |
| `page(path, options)` | A page or a script, read as text, following redirects inside the site |
| `pageData(path, { data, ...options })` | Data inside a page's HTML. `data` names the spots: `{ variable: "__STATE__" }` (a script that assigns JSON to that name, also through `JSON.parse("...")`), `{ script: "<element id>" }` (a JSON script element) or `{ attribute: "data-x", element?: "<id>" }`, each with an optional `at` (a dot path inside the value). The answer is one object keyed by the spot names |

Options every builder takes:

| Option | Meaning |
|---|---|
| `host` | Alias of another origin declared in `defineSite({ hosts })`; absent means the main origin |
| `write` | The request changes something: sent once, never retried; help and the usage skill mark its commands. Default: true for everything but a `GET` or `HEAD`, a page and a GraphQL `query` |
| `auth` | Part of signing in: sent before there is a stored session |
| `requires` | What the commands read from the answer, as paths: `total:number`, `items[].id:string`, `stock.*:number` (every value of a map). A missing member or another kind stops the command with `<SITE>_CHANGED` and writes a drift report |
| `unwrap` | Dot path of the payload inside the answer (`result`, `data`) |
| `fixed` | Constants of every request of this operation: `{ query, body, headers }` |
| `discriminator` | What tells the operation apart from others on the same URL, when the builder does not set it: `{ in: "query" \| "body" \| "header", key, value }` |
| `cache` | Seconds an answer of this read may be reused without asking the site (see "Kept answers") |
| `tokens` | `false`: this request goes without the session's tokens (a csrf header the page does not send there either) |
| `probe` | `doctor` repeats this read against the live site and compares the answer with its stored contract |
| `surfaceKey` | The name under which the site's own client code mentions the endpoint; `discover` and `doctor` use it |
| `summary` | One line for `api --list` |

A command calls `api.call(id, { path, query, body, files })` and gets the payload. A change is written
with `defineWrite`, which names the target, gives `--dry-run` and reports the state after the write.
`api.client()` gives the client for `download()` and for hooks. A request names the tool in `user-agent`
unless `site.http.headers` has another. While `<PREFIX>_BASE_URL` is a loopback address, a request to a host
that is not on this machine is refused, so a test never reaches a real one.

A flag with `required: true` is in the usage line, and a call without it is a usage error that names it.
`defineSite({ without: ["auth login", "auth logout"] })` leaves built-in commands out, help included.

## Lists, writes, hand-overs, text

**`walkPages(site, { list, limit, after, all, ask, rows, id, next, keep })`** reads a list over the site's own
pages: exactly `limit` rows, a cursor that goes on with the very next row, no row twice, and an early end that
keeps the rows read so far. `pageFlags()` and `pagePaging()` are its flags, `walkNotes()` its lines for the
output; print with `cursorView()`.

**`defineWrite`** takes, besides one `operation`, `steps`: a list of `{ says, operation, input, from? }`, where
`from(answers)` builds the input from the earlier answers. When one fails after others were done, the error has
`outcome: partial` with `done`, `not_done` and `now`. `settle: true` (or `{ reads, pauseMs }`) reads the state
again, soon at first and then with longer pauses, at a site that shows a change late.

**`guessing(site, what, find, use)`** is for a read whose second request needs the first only for an id: the id of the last
run is used at once, in parallel with asking for it, and the site's answer decides whether that result counts.

**`defineHandOver({ spec, plan })`** is a command for what only the page can do. `plan` checks the input and
returns `{ because, target, about, page, steps, recipe, recipeLeaves, readBack }`, or `{ already, target }` when there is
nothing to do. `recipe` is the same steps as data, printed as one call for a browser tool; the acts are listed in
`docs/output-vocabulary.md`, "Handing over to a browser":

```ts
defineHandOver({
  spec: { path: "books review", summary: "Post a review", positionals: [...], flags: [...] },
  plan: async (parsed) => ({
    because: "not posted: the shop takes a review from its own page only",
    target: `book ${id} "${book.title}"`,
    about: { text },
    page: `https://bookshop.example/books/${id}`,
    steps: ["Click 'Write a review'", "Type the text, press 'Post'"],
    recipe: [
      { open: `https://bookshop.example/books/${id}` },
      { press: "Write a review", why: "Opens the review window" },
      { fill: "Your review", text, within: "[role=dialog]" },
      { press: "Post", within: "[role=dialog]", has: text, why: "Posts the review" },
      { gone: "[role=dialog]" },
      { link: /\/reviews\/\d+$/, within: "li", has: text },
    ],
    readBack: `bookshop-axi books reviews ${id}`,
  }),
});
```

`has` on the last button makes sure that the window still holds this text. The agent has to write the whole call again, so the
script carries only the helpers its steps use, and a text that stands in several steps once. Its last answer, `made: <address>`, is
the proof; `readBack` is for when it did not come. Its row is `needs-browser`; when somebody followed the steps on the live site, the evidence says
`steps followed: YYYY-MM-DD`, and `coverage` counts those rows apart.

**`htmlText(html, { origin })`** and **`markdownText(markdown, options)`** print rich text as the page shows it:
tables, nested lists, code, entities, links and images. `parseHtml`, `markdownPieces` and `decodeEntities` are
the parts, for a site with elements of its own.

## Kept answers

A read that declares `cache: <seconds>` is answered from `cache/responses/` of the state folder inside that
time; the output's `as_of` then says when the site sent it. `--fresh` (or `<PREFIX>_FRESH=1`) asks the site
again. After that time, a GET whose kept answer carried an `ETag` or `Last-Modified` asks conditionally;
`cache: 0` keeps an answer for that only. Any write the tool sends, a sign-in and a sign-out empty the store.
`auth`, `api`, `doctor`, `discover` and every write command never answer from it.

`site.http.tlsGroups` is the list of key-exchange groups offered in the TLS hello. The default puts the
classic groups first so that the hello fits in one packet; `"auto"` gives back Node's own list.

## The session

`defineSite({ session: { requiredCookies, tokens } })`. A token declares where it is sent and how a fresh one
is obtained:

```ts
tokens: {
  csrf: { send: { header: "x-csrf-token" }, on: "writes", refresh: { from: "page", path: "/", pattern: /data-csrf="([^"]+)"/ } },
  key:  { send: { header: "authorization", prefix: "Bearer " }, refresh: { from: "import" } },
}
```

`send` is `{ header, prefix? }`, `{ query }` or `{ body }`; `on` is `"all"` (default) or `"writes"`; `hosts` lists
the host aliases that get it (default: the main origin only); `refresh.from` is `"cookie"` (the value of a
cookie), `"page"` (a pattern on a page), `"operation"` (a member of an operation's answer) or `"import"` (only
`auth import` can supply it); `ttlSeconds` renews it by age. When the `tokenRejected` hook names a token, it is
fetched again and the request is sent once more.

A session is taken from a signed-in browser, so nobody types a password:

| Command | Does |
|---|---|
| `<bin> auth import --browser <name> [--profile <name or path>]` | Reads the site's cookies, and no other site's, from the browser's profile on this machine: `any`, `chrome`, `chromium`, `brave`, `edge`, `vivaldi`, `opera`, `firefox`, `claude` (the browser pane of the Claude desktop app). Every profile is tried, the one used last first; the first session the site's `whoami` accepts is stored. Linux only for now |
| `<bin> auth import --file <path>` (or stdin) | A raw `Cookie` header, a Netscape cookie file, or JSON (a map, or the list a browser add-on exports) |
| `<bin> auth status` | Who is signed in, and `from`: where the session was taken |
| `<bin> auth login` | Only when the site supplies the `login` hook |

The browser's database is opened read-only where it lies and never copied; Chromium values are decrypted
with the key the desktop keyring holds for that browser (`secret-tool`, else `kwallet-query`). A value whose
encryption this version does not know is left out. No cookie value or key is printed.

## Feature groups and rows

`src/features/<group>/` holds one group: `api.ts`, `commands.ts` (the default export is the top-level
command named like the folder), `fake.ts`, `<group>.test.ts`, `parity.md`, `fixtures/`, and optionally
`needs-browser.md`, `home.ts`, `skill.ts`, `params-allowlist.json`. Nothing lists the groups; they are
found by scanning the folder.

A feature row ends in one of `covered`, `built: <no-live-instance|account-change|reaches-people>[: detail]`,
`needs-role: <why>`, `needs-browser`, `open`. `<bin> coverage [--status <s>] [--json]` prints the rows from
the files `setup install` ships with the usage skill, without the network.

## Testing

`openProjectWorld` starts the fake and runs the CLI as a subprocess with its own HOME. The fake answers
from the fixtures; a group's `fake.ts` adds handlers (`fake.handle`), and a handler's answer is held to its
fixture's shape. `fake.override`, `fake.select` (an error fixture), `fake.cut` (a broken download) and
`fake.drift(fixtureId, change, times?)` (change an answer just before it is sent, whoever built it) shape
single answers. `world.signIn()` rejects with the command's output when the test session is not accepted.
