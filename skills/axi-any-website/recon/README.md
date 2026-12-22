# recon

Captures what a web page sends, receives, embeds and shows while an agent uses it, and turns that into what a
builder of a site CLI needs. Two halves: a shim that runs in the page (`__recon`, called through the browser
tool's JavaScript evaluation) and a ledger CLI (`recon`). It knows nothing about any particular site.

## The calls you use all the time

| When | Call | Answer |
|---|---|---|
| Before each action in the page | `__recon.mark("open a post", {feature: "post", write: false})` | One line; also says whether the action before it was captured |
| After the action | `await __recon.check()` | Two or three lines: did its requests arrive, which of them look state-changing |
| When a feature is done | `__recon.snap("post", "#main")` | Stores what the page shows for that row; prints counts only |
| To the ledger | `__recon.drain({mode: "full"})`, then `recon ingest <site> <saved file>` | The harness saves the long result to a file and prints its path |
| For a builder | `recon packet <site> <row id>...` | Everything about those rows in one document |

`feature` is the inventory row id: `mark`, `snap` and `packet` meet on it. Always pass `write` (what you believe
the action does); `recon side-effects` judges against it. Do each action twice with different input: parameters
are told from constants by comparing examples.

## Run it

recon is not on `PATH`. `dist/` and `shim.js` are built (`npm install && npm run build` here if they are
missing). Call it as `node "<skill>/recon/dist/bin/recon.js" <command>`, or put this function at the start of
each shell command that uses it (a shell tool starts a new shell every time); it works in bash and zsh:

```sh
recon() { node "<skill>/recon/dist/bin/recon.js" "$@"; }
recon --help
```

**The ledger** is `./.recon/` in the folder you run recon from: run it from the project folder, and keep
`.recon/` in the project's `.gitignore`. It is RAW: every URL, header, body, cookie name, token and page text
is stored as the page sent, received and showed it; nothing is masked anywhere. It is local working data of the
signed-in person (folders 0700, files 0600) and is never committed. (`--dir <path>` or `RECON_DIR` point
somewhere else; nothing in the skill needs them.) Fixtures are the opposite: real structure, invented values.

Output is TOON (`--json` for JSON); errors are structured, on stdout, exit code 1 (2 for usage).

## Install the shim: one short line

`recon shim` prints these steps with this machine's paths; the numbers are the same there.

1. **Every time, on any page of the tab** (first install, after a reload, after a navigation), evaluate:

```js
(()=>{let s;try{s=sessionStorage.__recon_shim__}catch{}s=[name,s].find(t=>(t||'').startsWith('/*recon'));return s?(0,eval)(s):'recon: no shim in this tab. Run `recon serve`, navigate this tab to its seed URL, navigate back, evaluate this line again'})()
```

   It evaluates the shim's text, which the tab itself holds in `window.name` (and, per origin, in
   `sessionStorage`). The answer starts with `recon <version> installed`, or says in words what is missing.
2. **First time in a tab: the seed page.** Start `recon serve` in the background (127.0.0.1:7333, serves only
   the shim). Navigate your tab to `http://127.0.0.1:7333/`, then to the site (two `navigate` calls), then
   step 1. A viewport can be set only on a loaded page: set it on the seed page.
3. **If step 1 answers "no shim in this tab" on the site, or no server can run: the file route.** Add a
   labelled file input to the page (one expression), upload `shim.js` into it with the browser tool's file
   upload, read it into `sessionStorage` (one expression), then step 1.
4. **A browser whose pages may fetch from 127.0.0.1: the loader line.** It tries `import()`, then a script
   element with the page's own nonce, then `fetch` and eval, and says which one worked, or that the page's
   policy refuses all three.
5. **Last resort:** `recon shim --raw` prints the shim (one expression, 54,000 characters, with a checksum that
   refuses a changed copy); pass it as the text of the evaluation. This paste is larger than it was (38,691).

A driver with an init script (CDP `Page.addScriptToEvaluateOnNewDocument`, Playwright `addInitScript`) takes
`shim.js` as it is: the shim is then in place before the page's own scripts, and nothing is missed.

The eval must be the synchronous part of the expression the tool evaluates: that evaluation is exempt from the
page's policy, a later callback is not. So do not wrap the line in `await` or a timer.

### What works where (as far as tested, 2026-12-21)

| Page | 2 + 1: seed page, line | 1: line after a reload | 3: file route | 4: loader line |
|---|---|---|---|---|
| Desktop app pane: a signed-in single-page app with no script policy | works, 9 s for the three calls | works, 7 s with the reload | not tried | not tried (see below) |
| Desktop app pane: github.com, signed out (nonce policy, no eval) | works, 7 s | works | not tried | blocked by the pane |
| Desktop app pane: x.com, signed out (opener policy + nonce policy) | the name arrives empty: the line says so | works | works, 14 s for the five calls | not tried (see below) |
| Headless Chrome 159, nonce + `strict-dynamic`, `connect-src 'self'` | works | works | works | `import` |
| Headless Chrome 159, nonce without `strict-dynamic` | works | works | not tried | a script element |
| Headless Chrome 159, own-origin scripts + `unsafe-eval` | works | works | not tried | `fetch` + eval |
| Headless Chrome 159, own-origin scripts and requests only | not tried | not tried | not tried | refused, says so |
| Headless Chrome 159, no policy | works | works | not tried | `import` |

"Blocked by the pane" is the pane, not the site: every request a page makes to 127.0.0.1 fails there
(`ERR_BLOCKED_BY_CLIENT`; tried with `import()`, a script element, `fetch`, XHR, an image and a WebSocket on
github.com and on a page without any policy), so step 4 cannot work on any page in it; only a top-level
navigation to the seed page gets through. A site with a cross-origin opener policy (x.com) gets a fresh `window.name`, so the seed cannot reach
it; after the file route the copy in `sessionStorage` serves that origin. A page that keeps its own value in
`window.name` is left alone: the shim then lives in `sessionStorage` only, per origin.

Cost of one install: before, a 38,691-character paste, about 24,000 tokens and 3 minutes, lost on every reload.
Now a 253-character line: about 400 tokens with its answer (an estimate from the character counts), 7 to 9
seconds including the navigation (measured).

## The page API

Every call returns a string. Only the full drain and `pagedata({show})` return page content.

| Call | What it does |
|---|---|
| `__recon.mark(label, {feature, write})` | Requests from now on belong to this action. Answers `previous "<label>": N requests, all answered` (or how many went around the recorder). `mark()` returns to background |
| `await __recon.check()` | Waits until the page is quiet, then: line 1, the action's requests and whether all were answered; line 2, `writes:` the state-changing ones (non-GET, or a mutation word in the operation name), those that may write (a non-GET with a neutral name), fetch-named POSTs and telemetry apart; line 3 only when a request that was also sent before the action now answers differently (`re-read:`) |
| `await __recon.drain({wait: 3000})` | The new requests as an index: one line each with method, status, operation and shapes, never values |
| `await __recon.pageload()` | The page's own start-up requests, with method and body: see below |
| `__recon.missed()` | What the browser's timing list holds that the recorder did not see: `why type status METHOD host/path [operation] [= seq N]` |
| `await __recon.pagedata()` | The data inside the page's HTML by name, size and shape; stores the document. `pagedata({show: "NAME"})` prints one value |
| `__recon.snap(rowId, selector?)` | The visible text of the page or of the region, as an outline (headings, list items and table rows in order, states such as unread, pinned, selected, disabled), switches and boxes with their state, stored under the row id; every row of a table; at most 20,000 characters (`{maxChars}` changes it). When it was cut the answer says CUT and from how many, and so does the packet |
| `__recon.drain({mode: "full"})` | The transport frame for `recon ingest`. Repeat while it reports records remaining. Options: `skip`, `all`, `since`, `maxChars`, `minChars` (0 from a shell: no padding) |
| `__recon.status()` | Capture id, records held, current action, wrappers in place, the install line |

Recorded: `fetch`, `XMLHttpRequest`, `sendBeacon`, `WebSocket`, `EventSource`, form submissions, and clicks on
links that leave the page in place (downloads). Records not yet drained survive a reload or a same-origin
navigation; drain in full before you leave the origin.

**The full drain, on a busy site.** Call it alone, never in a batch with a screenshot: a harness prints a result
with an image inline, cuts it, and the frame is lost while the page counts it as delivered. The next `ingest`
names such a gap (`seq 41-80 left the page in an earlier drain that was never ingested`) with the call that
fetches it again: `__recon.drain({mode: "full", all: true, since: 41})`. `skip: true` leaves out scripts and
styles, pictures, films and sound, and telemetry; `skip: {hosts: ["video.example"], types: ["media"]}` says which
(`script`, `media`, `telemetry`; a host covers its subdomains). What was skipped is counted, and `all: true`
without `skip` still brings it.

**Requests of the page load.** A browser tool evaluates only after the page has loaded, so the start-up
requests are sent before the shim exists. `await __recon.pageload()` fetches the page's HTML again and runs it
in a hidden same-origin frame of the viewport's size that has the recorder before the page's scripts run: the
start-up requests are recorded with method and body, under the current action or as "page load", and the frame
is removed. It repeats the start-up with the tab's session, so whatever the start-up itself changes happens a
second time. `missed()` then points each missed call to its captured twin (`= seq N`). For a page that cannot
be replayed, save the browser tool's network listing (rows `[id] METHOD url → status`) to a file and run
`recon ingest <site> <file> --from-network-log`: it adds the requests the ledger lacks, as method, URL and
status (no bodies).

**Is the data in the page?** `await __recon.pagedata()` lists script variables (`window.X = {...}`,
`var X = JSON.parse("...")`), JSON script tags and JSON attributes. After a full drain, `recon page <site>`
shows the stored documents, `recon page <site> <seq> --show NAME@path` one value, and
`recon fixture <site> --page <seq> --out fixtures` writes a document fixture in the kit's format ("Page
fixtures" in `../kit/docs/fixture-format.md`): the real assignment, tag or attribute around each spot, invented
values inside, and every spot read back by its locator before the file is written. A JavaScript literal that is
not JSON and a JSON script without an id are listed, and cannot be spots.

**Downloads.** A click on a link with `download`, or one after which the page is still there 1.5 s later, is
recorded as a `link` request with the status and headers of a HEAD the shim sends to the same URL. Another
origin that does not allow the page to read it gives the link alone: the builder still learns the file host.

## The CLI

| Command | Answers |
|---|---|
| `recon serve [--port n]` | Serves the seed page and the shim on 127.0.0.1 until stopped |
| `recon shim [--raw]` | The install steps and the calls; `--raw` prints the shim |
| `recon ingest <site> <file\|-> [--from-network-log]` | Stores a full drain (the saved tool result as it is, whatever wraps it), a HAR file, or a network listing |
| `recon packet <site> <row>... [--full] [--skip <text,..>] [--src <path,..>]` | Per row: its requests (identity, effect, headers and credentials with where the page gets them, parameters with examples and the response each value comes from, constants, merged response shape, maps, how samples differ, the kinds of a tagged list's entries, answers that are refusals, the fixture command), its calls one by one with what each was sent, writes, downloads, the page data involved, what the page showed, what is open. `--skip` leaves out requests by host or path; `--src` names the entry kinds that no source file mentions |
| `recon page <site> [seq] [--show name[@path]]` | Stored documents and their data spots |
| `recon fixture <site> <seq>... --out <dir>` / `--page <seq> [--spot name[@path]]` | Fixtures in the kit's format: invented values, real shapes; an object whose keys are data is a map (`{"*": S}`), its keys invented too (`--map`, `--struct` correct the rules). `--union`: one fixture for every form of a request, `name?` where some calls lack it |
| `recon list`, `recon show <site> <seq> [--body]` | The requests; one request with its raw bodies |
| `recon endpoints`, `diff`, `link`, `auth`, `noise`, `side-effects`, `coverage` | The parts a packet is made of, one question each (`recon <command> --help`) |

One process may write a site while others read it: writers queue on a lock file, every file is replaced by
rename, and a reader always sees a complete state.

An RPC that names its method in the query and in the body is identified by the body
(`request.discriminator.in: "body"`), as the kit does. A GraphQL operation named in the path
(`/graphql/<document id>/<Name>`) is identified by its name; the document id, which changes with every build of
the site, is not part of it.

## What still cannot be seen

- **Workers, service workers, other frames.** Their requests are not wrapped; a service worker may also answer
  from its cache.
- **A start-up that cannot be replayed.** `pageload()` needs a document that a GET of the current URL returns
  again and that runs inside a frame: not a page reached by a form post or a one-time URL, not a page that
  refuses to run framed. It does not see what the page sends only as the top window.
- **Calls through a saved reference.** A page that kept its own `fetch` before the shim came calls around the
  recorder. `missed()` and `check()` report them (URL, operation and status; no method, no body). During
  `pageload()` they are captured, because the frame has the wrappers first.
- **Navigations.** The response of a navigation, a download or a plain form post never reaches the page's
  scripts: there is the request side, and for downloads the HEAD. A redirect of a `fetch` shows its final URL only.
- **What the browser adds.** Cookies and browser-set headers (`cookie`, `origin`, `referer`, `sec-*`) are
  invisible to the shim; `recon auth` infers a cookie session. A HAR has them.
- **A network listing** has no bodies and no headers, masks some query values, and holds recent rows only.
- **Sizes.** Request bodies up to 65,536 characters, responses 524,288, a document 700,000, 200 WebSocket frames
  of 4,096; beyond that the shape and size are kept, the record says how much is stored of how much, and `ingest` warns. A script
  over the cap is cut too: it is a public file, so fetch its URL for the whole text. Binary bodies: size and type.
- **Read or write.** A GET with a neutral name that changes state is found only when a request sent before and
  after it answers differently (`re-read:` in `check()`), or by `recon side-effects` when the action was marked
  `write: false`.
- **Fixtures.** A map whose keys are plain words, seen in one answer only, cannot be told from field names
  (`--map <path>`); type tags (`__typename`, `type`, `kind`), the words of entry ids and plain-word path segments are kept as they are. Read a fixture before
  committing it.

## Formats

- **Ledger** `./.recon/<site>/`: `meta.json` (format 2, captures, marks, missed calls), `index.jsonl` (one line
  per request: numbers, action, feature, method, URL, status, shapes, credential places), `bodies/<n>.json`
  (headers and bodies as they were), `snaps.jsonl`. Ingesting twice changes nothing; ledger numbers (`seq`) are
  per site and `ingest` prints how a capture's numbers map to them.
- **Drain frame**: `RECON1:<length>:<fnv1a-32>:<base64url JSON>:1NOCER`, after a header padded so that a
  harness's preview holds no data. A cut or damaged frame is refused whole.
- **HAR** 1.2: everything is background (no actions); browser-set headers are kept apart.
- **Fixtures**: `../kit/docs/fixture-format.md`, version 1, plus `x_recon` (source, effect basis, notes).
- **Inventory** for `recon coverage`: JSON `[{"id", "name", "actions"}]`, or text with one `id: description` per line.

## Build and check

```sh
npm install
npm run check     # typecheck, build (dist/ and shim.js), end to end tests, shim currency
```

Node 22.18 or newer. The tests start a headless Chrome or Chromium from `PATH` (`RECON_E2E_CHROME=<binary>`)
with a temporary profile, two fake sites and a real `recon serve`; they never touch a running browser.

| Path | Role |
|---|---|
| `src/core/core.ts` | Shapes, operation names, read or write, path templates, page data, the drain frame: one self-contained function, used by the CLI and embedded in the shim |
| `src/shim/`, `scripts/build-shim.ts` | The in-page half and its build into `shim.js` |
| `src/ledger/`, `src/analysis/`, `src/commands/` | Store and ingest, the analyses, the CLI |
| `test/e2e/` | Fake sites, a CDP pipe driver for a real headless browser, the tests |
