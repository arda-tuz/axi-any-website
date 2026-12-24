# The output vocabulary

A site CLI keeps nothing open between two commands, so every output is a snapshot, and it has to carry what a
person would see around the content in a browser: which list this is, how long it is, where the rows are in it,
what can be done next. The kit gives each of those facts one name and one wording, the same in every site CLI,
so an agent that has used one knows how to read the next.

Output is TOON on stdout (`--json` prints the same object as JSON). The examples are real output of the
scaffold's example project, an invented bookshop.

| Member | Says | Helper |
|---|---|---|
| `view` | which list or item this is, and its order | `view()` |
| `as_of` | when the site was read | `asOf()` |
| `count` | how many are shown of how many there are | `count()` |
| `showing` | where the rows are in the whole list | `showing()`, `showingFrom()` for a cursor |
| the list itself, when empty | a definitive "none", with its scope | `empty()` |
| a cut text | its real size; `help` names the command that prints all of it | `truncate()`, `fullHint()` |
| `page` | the address of the same view in a browser | `head()` |
| `tabs` | what is beside this view: the page's own tabs, as commands | `head()` |
| `open` | the command that opens a row | `opens()`, or a text |
| `place` | where an item stood in the list it was opened from, and its neighbours | `place()` |
| `actions`, `unavailable` | what can be done on this item now, and what cannot, and why | `moves()` |
| `target`, `changed`, `outcome` | where a write went, what it changed, and how sure that is | `defineWrite()`, `changed()`, `diffState()` |
| `dry_run`, `would_send` | the target and the exact request a write would send | `defineWrite()` |
| `help` | the next commands worth running | every helper that knows one |
| `error`, `code`, `retry`, `help` | what went wrong, whether doing it again can help, what to do | `fail()` |

`listView()` puts `view`, `as_of`, `count`, `showing`, the rows or the empty state and the "more" hint together
for the common case; `cursorView()` does the same for a list the site pages by a cursor.

## view

Which list this is and in which order, in the page's own words. A search or a filter is part of it.

```
view: "catalogue, in the order of the site"
view: "catalogue search for 'river', in the order of the site"
view: book b-101
```

## as_of

The minute the site was read, in UTC. A snapshot ages; an agent that acts on one read a while ago runs the
command again first. After a write it says where the values came from: the write's own answer, or a read.

```
as_of: "2026-01-05 10:12 UTC"
as_of: "2026-01-05 10:12 UTC, from the site's answer to the request"
as_of: "2026-01-05 10:12 UTC, read back from the site after the request"
```

An answer the tool kept from a moment ago (operations with `cache`) is never passed off as new. When every
answer of the view was kept, the time is that of the oldest one; when the site answered the rest just now, the
time is now and the kept part is named:

```
as_of: "2026-01-05 10:09:41 UTC, kept by this tool for 147 s (add --fresh to ask the site again)"
as_of: "2026-01-05 10:12 UTC, except books-list, kept by this tool for 147 s (--fresh asks for it again)"
```

## count

How many rows are shown out of how many there are, with the noun. When the site gives no total, it says so
instead of inventing one.

```
count: 30 of 45 books
count: 30 books shown (the site gives no total)
```

## showing

The position of the rows in the whole list, and what lies above and below them. Together with `help` it is the
scroll bar.

```
showing: "rows 1 to 30 of 45; this is the top, 15 below"
showing: "rows 21 to 30 of 45; 20 above, 15 below"
showing: "rows 31 to 45 of 45; 30 above, this is the end"
showing: "all 3 rows: this is the whole list"
showing: "nothing: row 91 is past the end of the 45 rows"
help[1]: Run `bookshop-axi books --offset 30` for the 15 below
```

### A list the site pages by a cursor

Many sites give no row numbers: a request returns some rows and a token for "the rows below these". The
command then declares `cursorFlags()` (`--limit`, `--after <cursor>`), reads them with `cursorPaging()` and
prints with `cursorView()`, which says what is known: whether this is the top, whether there is more, and
the exact command for the rows below, with the cursor the site gave (quoted when a shell would split it).

```
count: 10 books shown (the site gives no total)
showing: "the first 10 rows; this is the top, more below"
showing: "20 rows below the cursor; more above and below"
showing: "5 rows below the cursor; more above, this is the end"
showing: "nothing: there are no rows below the cursor"
help[1]: Run `bookshop-axi books feed --after 'pos 10'` for the rows below
```

A command that must print exactly `--limit` rows although the site's pages have a size of their own reads
with `walkPages()`. Its cursor continues with the very next row, also in the middle of a page: the rest of
that page is kept for a day, and `first_rows` says when the site sent it. A cursor belongs to the list it was
printed for; any other is a usage error, and nothing is sent. `left_out` counts rows the command's own filter
dropped, and `stopped_early` says why a list ends before its end:

```
showing: "the first 6 rows; this is the top, more below"
help[1]: Run `bookshop-axi books reviews --limit 6 --after 1f0c9a77.k5d2e8b1c4a90-2` for the rows below
```

### Numbers that cannot be true

`count`, `showing` and `listView` refuse what cannot be true instead of printing it: more rows than the
total the site gave, a row range past the total, a negative or fractional count. The command then stops with
the site's CHANGED error and prints nothing else, because the usual cause is a renamed or missing field of
the answer:

```
error: "Bookshop answered something this command cannot show truthfully: 1 book at position 1, but the site says there are 0 in all"
code: BOOKSHOP_CHANGED
```

## Empty states

"None" is an answer. The list's own member says so, with the scope that was looked in, and the command exits 0.
There is no `count` and no `showing`: nothing suggests that a retry with other flags might find something.

```
view: "catalogue search for 'zzzz', in the order of the site"
as_of: "2026-01-05 10:12 UTC"
books: 0 books match 'zzzz' in the catalogue
```

## Truncation

Long text is cut at a length the command chooses. The cut is visible, the real size is given, and `help` names
the exact command that prints everything. Nothing is ever cut silently.

```
description: "A family of glassblowers keeps an orchard that only fruits in winter. A family of glassblowers keeps\n... (truncated, 559 chars total)"
help[1]: Run `bookshop-axi books view b-101 --full` for the complete description (559 chars)
```

## Going through a site

In a browser a person never picks from a list of commands: the screen shows where they are, what is beside, what
can be opened and what can be done. An output has to do the same, so that the next step comes from what was
just read. Every read command says in its spec what its output is, and `site-kit verify-nav` holds the outputs of
the end-to-end tests to it:

| `screen` | Has to carry |
|---|---|
| `"list"` | `page`, and `open` when there are rows |
| `"item"` | `page` and `actions` |
| `{ none: "<why>" }` | neither: a file, a setting, a count |

```
view: "catalogue, in the order of the site"
page: "https://bookshop.example/books"
count: 3 of 45 books
showing: "rows 1 to 3 of 45; this is the top, 42 below"
open: `bookshop-axi books view <id>`
```

The item opened from it says where it stood. A command ends and forgets, so the tool keeps the ids and labels of the
last lists it printed on this computer (no request, one day at most) and names the list and its age:

```
view: book b-102
page: "https://bookshop.example/books/b-102"
place:
  in: "catalogue, in the order of the site (`bookshop-axi books list --limit 3`, read 2026-12-22 22:42 UTC)"
  row: 2 of the 3 shown
  above: "b-101 Mara Lindqvist: The Glass Orchard"
  below: "b-103 Ines Corvo: Lantern Gardens"
```

- A list built with `listView()` or `cursorView()` is remembered by itself, and so are the first rows of any other output
  that has `view` and `open`. A view whose rows are elsewhere (a tree) calls `noteRows()`.
- `place(site, id)` looks in every remembered list. When ids are unique only inside something (post 12 of each class),
  remember and look up an id that names both.
- An output that begins in the middle of a list says how to go up: `above` and `help` name the command for the rows above;
  for a list paged by a cursor the last output of the rows above, when it was printed too, else the command for the top.
- `tabs` names the views the page puts beside this one, each with its command: a post's comments, quotes and reposts.
- A `list` in the middle of a site has the top bar in its `tabs` too: the other sections, the other spaces, and the ways to
  narrow it (time, order, filter, search). What stands only in `--help` is what a browser would not have hidden.
- Every command shown in `open`, `tabs` and `actions` is checked: it exists and has those flags.

`site-kit walk -- <bin> <list command>` goes through the live site with nothing but these members, reads only, and says
where it was left without a next step.

## actions and unavailable

What can be done on the item in its present state, each as a ready command; values the agent supplies are
`<placeholders>`. `unavailable` lists what a person would look for here and cannot do, with the reason, so that
the agent does not try.

```
actions[2]{action,command}:
  rename,"bookshop-axi books rename b-101 --title \"<new title>\""
  download the sample,bookshop-axi books sample b-101 --out <folder>
unavailable[1]: "download the sample: this book has none"
```

## dry_run and would_send

Every write takes `--dry-run`. It prints the target in words, the effect in words and the exact request
(method, path, body, the names of the headers). The change is never sent. Most dry runs send no request at
all. A write that saves a whole list or object is built from what the site holds now, so its dry run reads that
first and says so: `read_first: "2 reads: the request and its target are made from what the site holds now"`.

```
dry_run: nothing was sent
target: book b-102 in the catalogue
effect: the title of book b-102 becomes 'Rivers at Dusk'
would_send:
  operation: book-rename
  request: PATCH /api/books/b-102
  body_kind: json
  body:
    title: Rivers at Dusk
  headers[4]: accept,content-type,cookie,x-csrf-token
```

A change that takes several requests lists them in their order, each with what it does. A value that only an
earlier answer can give is shown in brackets:

```
would_send[2]:
  - step: 1. change the title
    operation: book-rename
    request: PATCH /api/books/b-110
    ...
  - step: 2. tell the newsletter
    operation: newsletter-set
    request: POST /account/newsletter
    ...
```

## target, changed and outcome

A write names its `target` in words (the place and the item, from what the command already has), so the
caller sees where it went. It costs as few requests as still tell the truth: `changed` has one row per thing,
with `after` from the site's own data (the write's answer, or one read), `before` too when the item was read
first (`--diff`, or a command with a no-op test), or `sent` when nothing was read back. `outcome` is the verdict:

| `outcome` | Meaning | What the agent does |
|---|---|---|
| `applied` | the site's own data shows the new state | goes on |
| `accepted` | the site took the request; nothing was read back | goes on; looks with a read command when it matters |
| `no-op` | it was already so; nothing was sent | goes on |
| `unknown` | the answer was lost, or the item reads as before or differently from what was sent | looks with the command in `help` before repeating the write |
| `partial` | on an error: some requests of the change were done and others not | reads `done`, `not_done` and `now`, and does only the rest |
| `needs-browser` | on an error: the page alone can do it; nothing was sent, or only what `prepared` names | does the `steps` in a browser, then runs `read_back` |

A write that declares what it asks for (`sets` in its plan) is `applied` only when every one of those fields reads
back as asked. One that does not makes the outcome `unknown`, and `note` names the field, what it reads now and
what was asked for: a site may drop a part of a request (an unknown tag, the end of a long title) and still
answer with success. A field the state after it does not show is not judged.
Without a state before, `changed` prints the fields of `sets`; with `whole: true` in the plan, every field of the
state after (a new item's number and address).

The site module may give targets the names a person knows: `hooks.describeTarget(target, { dryRun })` in
`createSite` returns the target to print, in writes, dry runs and the errors of a write.

```
result: renamed book b-102
target: book b-102 in the catalogue
outcome: applied
changed[1]{what,after}:
  title,Rivers at Dusk
as_of: "2026-01-05 10:12 UTC, from the site's answer to the request"
help[1]: Run `bookshop-axi books view b-102` to see the book
```

With `--diff` (one more request, the read before). A change whose item cannot be read back has no `--diff`; its `--help`
says why, and so does the answer to the flag:

```
changed[1]{what,before,after}:
  title,Quiet Nights,Rivers at Dusk
```

```
result: book b-102 already has this title (no-op)
target: book b-102 in the catalogue
outcome: no-op
```

```
result: "subscribed to the newsletter: the site accepted the request"
target: the newsletter setting of the signed-in account
outcome: accepted
changed[1]{what,sent}:
  subscribed,yes
```

When the connection breaks while a write is under way, the tool does not know whether the site got it. A
command that can read the item reads it once: if the change is there, the outcome is `applied` with a note;
if not, the command fails with `outcome: unknown` and `retry: "no: look first"`. A command that cannot read
it fails that way at once.

A site that shows a change late is read again after a pause (`settle` in the plan: up to three more reads, after 0.3, 0.9
and 2.8 seconds, unless the plan says otherwise). When the last read still shows the old state, the outcome is `unknown`.

A change of several requests that breaks in between says what is done and what is not:

```
error: "1 of 2 steps were done, then 'tell the newsletter' failed: the newsletter is closed today"
code: BOOKSHOP_ERROR
retry: "no: look first"
outcome: partial
done[1]: change the title
not_done[1]: tell the newsletter
now:
  title: Dusk
```

## Handing over to a browser

A command made with `defineHandOver` does the part a tool can do: it checks the input, finds the item, and
prints where the page is, the steps, and the command that shows whether it worked. It sends no change, unless it is
declared with `prepares` (below).

```
error: "not posted: the shop takes a review from its own page only"
code: NEEDS_BROWSER
retry: "no: do the steps in a browser"
outcome: needs-browser
target: book b-102 "Quiet Nights"
text: Lovely
stars: 5
page: "https://bookshop.example/books/b-102"
steps[2]: Click 'Write a review',"Choose the stars, type the text, press 'Post'"
read_back: bookshop-axi books reviews
```

With a `recipe` the same steps are printed a second time as `batch`: the calls of ONE `browser_batch`, ready to send.
What is slow in a browser is the agent, not the page: each turn between two steps, and each word of the call it has to
write again. So a recipe leaves nothing to look at in between, and all steps of one page are one short script. Each step waits for its control by its visible name; one that does not find it stops the batch there and
says what stood on the page instead.

| Act | Does |
|---|---|
| `{ open, deep? }` | goes to an address; `deep` for a page that keeps its controls in shadow roots |
| `{ press, within?, has?, near?, key?, mouse?, unless?, why }` | waits for the control and clicks it. With `key: "Return"` it gets a real key press, for a page that ignores a scripted click: a call of its own, and the page has to be on screen |
| `press` with `mouse: n` | the mouse goes down and up n times, for a button that listens to the mouse and not to a click (Medium's clap) |
| `press` with `unless: <name>` | the name the control has when the thing is done already ("Following"). Then nothing is pressed, and the call ends there with `already so: <name>`. After a press it waits for that name |
| `press` or `there` with `only: <selector>` | the control itself has to match, for a page where something else has the same name: the link "Following" of a menu beside the button "Follow" of the page. An element that only wraps controls (`role=group`, `none`, `presentation`, `menu`, `dialog`, `list`) is never taken for one |
| `{ tick, on, within? }` | makes a checkbox checked or not; one that is so already is left alone |
| `{ there, within?, has?, near?, still? }` | waits for a control and touches nothing: a label that says a choice was taken. `still: <ms>`: the same element has to stand there that long without a break, for a panel that draws its list twice |
| `{ fill, text, within?, near?, last? }` | puts the text into the text box, in one piece, in place of what it held; also into an editor made with Slate (`data-slate-editor`), which takes `beforeinput` only, or with Lexical (`data-lexical-editor`), which gets it as a paste after 0.4 s and keeps its line breaks |
| `{ paste, into }` | pastes HTML into the editor this selector finds, in place of what it held: for formatted text in an editor with a model of its own. Afterwards the whole editor has to hold the letters, digits and number of pictures that were pasted, else the step stops with `the editor holds another text` |
| `{ type, into, within? }` | types with real keys, for a page that looks at the keys (suggestions): a call of its own, and the page has to be on screen |
| `{ upload, within? }` | names the files; the recipe is split there, into `then_upload` and `batch_2` |
| `{ emptied, within? }` | waits until the text box is empty: a message that was sent has left it |
| `{ gone }`, `{ shows, within? }`, `{ ends, within? }` | waits until a window is closed, a text is there, a text such as "Sending" is gone |
| `{ link, within, has, after? }` | says the address of what was just made, as `made: <address>`: the proof that it is done, so nothing is read back. Only a new address counts: one that was not there before the last press, or, with `after`, one whose number is higher (for a site whose numbers grow with time) |
| `{ address, loads? }` | the last step: waits until the address of the page contains this text and says it, as `made: <address>`, for a page that goes to what it has made; when it does not come, the error says the address and what the page shows. `loads: true` when the site loads that page anew: a pause of 4 s comes first |
| `{ rows, limit, id?, around?, more?, icons?, nested?, rest?, marks?, settle?, drawn? }` | the last step of a read: one line for each element of a list, `<id> \| <its lines>`. `id` takes the id out of a link of the row; `around`: `rows` finds links, and a row is all that belongs to one of them, for a page whose class names say nothing (a selector in place of `true`: something no row holds, such as the headings between the rows, for a list that may have one row only); `more` is the button that loads the next ones; `icons` adds the numbers beside icons, each said once. `nested`: a row further to the right belongs to the one above and gets `>` for each step. `marks: { <words>: <selector> }`: what an icon without a name says. `settle: <ms>`: marks come late, so wait until nothing has changed and nothing was loaded for so long (12 s at most). `rest`: buttons that hide more of the list, named in the last line. The last line is `-- <n> rows, no more came` or `-- <n> rows, there may be more`. For a `limit` above `drawn` (10, or how many rows stand there without a scroll) the call has real scrolls between the reads (not with `--chrome`) |
| `{ text: n, from? }` | the last step of a read: the text of the page's main part, at most n characters, once it has stood still for 1.2 s and is not nearly empty (12 s at most). `from`: another part than the main one, when the page has it. For `rows` and `text` an address that leads nowhere is an error: `404: no such page` |

- `has` and `near` are two things. `has` asks whether the box holds a text: is this the right window? It does not choose: of several
  controls with the same name the first one in the box is taken. `near` chooses: the control in the row that holds these words. A
  row inside another row counts for itself. When two rows hold the words, the step stops with `2 rows with <text>: which one is not sure` and presses
  nothing. The control has to stand in that row itself.
- `within` is always the LAST element its selector finds, so `within: "li"` with `has` does not look for the row that holds the text: use `near`.
- `recipeLeaves` names what is left by hand when a recipe cannot reach the last button; the output then says that it
  is NOT done after the batch.
- The same `batch` runs in the built-in browser of the desktop app and in Claude in Chrome. What a page says is answered line by line,
  because Chrome cuts every string of an answer at 1000 characters. `--chrome` leaves out the real scrolls: a page in Chrome is drawn at all
  times and scrolls by itself, and each scroll there comes back as a picture; a hidden pane of the desktop app draws nothing without them.
- `--script` prints the recipe as a script for `chrome-devtools-axi`, for a harness that has only a shell.
- With `kind: "read"` in its spec the command shows something and changes nothing: the last answer of the batch is the
  content, `rows` or `text` is its last act, and nothing is read back.
- With `prepares` the command does something over HTTP first (it keeps a draft, say) and hands over the rest. Help and
  skill say what, `--dry-run` prints those requests and sends nothing, and the output names what was done:

```
error: "not posted: the site takes the last step from its own page only"
code: NEEDS_BROWSER
outcome: needs-browser
target: a note
prepared: keeps the note as a draft
page: "https://bookshop.example/drafts/7"
```

## help

A short list of the next commands worth running, each complete enough to paste. It is written from the state
the command just saw (the offset of the next page, the id of the item), not from a fixed text.

```
help[2]: Run `bookshop-axi books --limit 10 --offset 30` for the 15 below,Run `bookshop-axi books view <id>` for one book with its description and reviews
```

## Errors

Errors are printed on stdout in the same format, never on stderr, and never as a raw message of a dependency.
`code` is one of a closed list; `retry` says whether running the same command again can help; `help` gives
the command that fixes it. Exit code 1 for an error, 2 for a usage mistake.

```
error: unknown flag --sort for `books list`
code: VALIDATION_ERROR
retry: "no: correct the command"
help[2]: "valid flags for `books list`: --q, --limit, --offset, --json, --fresh (--help always allowed)","usage: bookshop-axi books list [flags]"
```

```
error: Bookshop asked this tool to slow down
code: RATE_LIMITED
retry: "yes: after 120 s"
help[2]: "Wait 120 s, then run the same command again",Nothing was changed by this request
```

```
error: "Bookshop changed: books-list no longer has what the tool reads (total: expected number, absent)"
code: BOOKSHOP_CHANGED
retry: "no: the tool needs the maintain flow"
help[3]: Run `bookshop-axi doctor` for a full diagnosis,Load the `bookshop-axi-maintain` skill to repair the tool,"Drift report: /home/reader/.config/bookshop-axi/drift/2026-01-05T10-12-27-616Z-books-list-no-longer-has-what-the-tool-reads.json"
```

| `code` | Exit | Meaning | `retry` |
|---|---|---|---|
| `VALIDATION_ERROR` | 2 | the command was written wrongly | no: correct the command |
| `AUTH_REQUIRED` | 1 | no session, or the site no longer accepts it | after a session is stored again |
| `FORBIDDEN` | 1 | this account may not do it | no |
| `NOT_FOUND` | 1 | no such item; `help` says where to look when the site definition knows (`hooks.notFoundHelp`) | no: check the id or name |
| `<SITE>_ERROR` | 1 | the site refused the request, with its reason | no: read the message (yes, later, for a server error) |
| `<SITE>_CHANGED` | 1 | the site's answer no longer has what the tool reads; a drift report was written | no: the tool needs the maintain flow |
| `NETWORK_ERROR` | 1 | the site could not be reached | yes: later, as it is |
| `RATE_LIMITED` | 1 | the site asked for a pause that is too long to wait out | yes: after the pause it names |
| `BLOCKED` | 1 | a check against automation or a firewall answered instead of the site; asked once, never got around | no: open the page in a browser |
| `NEEDS_BROWSER` | 1 | the site takes this from its own page only; the input was checked and the steps are printed; at most what `prepared` names was done | no: do the steps in a browser |
| `IO_ERROR` | 1 | a local file or folder could not be read or written | after the path is fixed |
| `INTERNAL_ERROR` | 1 | a bug in the tool; the details are on stderr, stdout stays structured | no |

## The home view

The command with no arguments prints live content: who is signed in, what is there now, and the next commands.
The SDK puts `bin` and `description` first. The kit adds `commands`: one line per group with every subcommand and what it
cannot do without (required arguments and flags, and the flags its spec names in `needs`), so that the next call can be the right one. An unknown command gets the same map, a group's `--help` and an
unknown subcommand every usage with all flags. `--json` prints the same as ONE JSON document.

A tool with more than 200 commands names the subcommands only; what each needs is in `<bin> <group> --help`. A part of the home view whose own
sign-in is missing stands under `not_shown` with the command that renews it, and the rest is printed as always.

```
bin: ~/.local/bin/bookshop-axi
description: "Agent-facing CLI for Bookshop: read and change what the website shows, over the site's own HTTP API"
user: Sample Reader
as_of: "2026-01-05 10:12 UTC"
shelves[2]{id,name,books}:
  s-1,Fiction,128
  s-2,Nature,84
count: 3 of 45 books
books[3]{id,title,author}:
  b-101,The Glass Orchard,Mara Lindqvist
  b-102,Quiet Nights,Tomas Arell
  b-103,Lantern Gardens,Ines Corvo
commands:
  books: "list (default), view <id>, rename <id> --title <text>"
help[3]: Run `bookshop-axi books` for the whole catalogue,Run `bookshop-axi books view <id>` for one book,Run `bookshop-axi --help` for every command
```
