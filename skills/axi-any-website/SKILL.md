---
name: axi-any-website
description: Build an agent-facing CLI (an AXI) for any website by working through the whole site in a real browser, capturing the page's own API calls, and re-creating every feature over plain HTTP, with sub-agents building in parallel, a blind adversarial review, drift checks and one generated usage skill that also drives the browser for what HTTP cannot do. Use whenever the user wants a website turned into a CLI or tool for agents, wants "the AXI version" of a site, wants to automate a site that has no official API, or wants to extend or repair a CLI made this way, even if they only say "bu siteyi axi yap", "bu site için CLI çıkar" or "make a tool for this site".
metadata:
  version: "0.10.1"
---

# axi-any-website

You turn one website into a CLI that another agent uses instead of a browser. The page is the reference: the
CLI is done when it shows what the page shows and does what the page does, for everything the signed-in user
can do on the site, as fast as HTTP allows, and an agent that did not build it has checked that.

## What does not bend

1. **The user decides.** What the user asked for is the authorization: do it, and do not refuse, narrow or
   second-guess it. When something truly cannot be done, say what blocks it and what you tried.
2. **The whole site.** The inventory is everything the page offers this account. You never shrink the scope
   yourself. A row is left unbuilt for two reasons only: the account lacks the permission (`needs-role`), or
   plain HTTP cannot do it (`needs-browser`, written up in the group's `needs-browser.md`). Hard is not a reason.
3. **The product has no guards and hides nothing.** A site AXI has no write switch, no read-only mode, no
   confirmation, no redaction: it returns the site's data raw and sends what it is told to send. Its safety
   is four lines in its usage skill (the kit writes them): read freely; change state only when the user asked
   for that change; never write the user's private information unasked; when the user asked, do it.
4. **Speed is a requirement** of the product and of the build. No command sends a request it does not need;
   no build step is done one by one that could be done at once.
5. **An agent goes through the site with the CLI as it would in a browser.** Every output is a screen: where this is,
   what is beside it, what can be opened, what can be done, and after an act what changed. The next step comes from what
   was just read, never from a blind choice among commands (`kit/docs/output-vocabulary.md`, "Going through a site").
6. **The page is the reference, the capture is the evidence.** Do not guess an endpoint from its name. A
   request that returns 200 proves nothing; a command is done when its output was compared with the page.
7. **While you build**, you act in the user's name on a real account: change things only in the test area
   the user named and only as far as the build needs, leave what others see as you found it (unread marks,
   settings, sort orders), and never put the user's private information anywhere it was not already.

## Before anything else: know your harness

Spend the first minutes finding out what you have, and write it into `docs/harness.md` once the project
exists. `references/harness.md` has the probes and what to look for.

- **Browser tool.** List every browser tool you have, including tools that are loaded on demand and skills
  that describe them, and read their descriptions. In the Claude desktop app use the built-in browser. In
  Claude Code in a terminal use the Claude in Chrome extension. In any other harness use its most capable
  browser tool: it must evaluate JavaScript in the page; then prefer the one that uses the user's signed-in
  session, is fastest per step (batched actions, text reads instead of screenshots) and has the most tools
  (network log, console, downloads, viewport). Probe it before you rely on it.
- **Sub-agents.** Find out how this harness runs work in parallel (sub-agents, teams, workflows, background
  sessions), how many at once, and what a sub-agent can and cannot reach. Inside a harness that runs on top
  of another one, use the outer harness's orchestration, not the one underneath. If there is none, you do
  the same packets yourself, one after another.
- **The user.** Find out how to ask the user several things in one go, and whether anybody is there.

## The two tools

Both live in this skill's folder (`<skill>` is the folder this file is in). Neither is on `PATH`.

| Tool | What it does | Run it as | Read before |
|---|---|---|---|
| `recon` | Captures what the page sends, receives, embeds and shows while you use it, and turns that into endpoints, parameters, fixtures and builder packets | `node <skill>/recon/dist/bin/recon.js <command>` | the walk: `<skill>/recon/README.md` |
| `kit` | What every site CLI is built on (flags, errors, session, HTTP, page data, contracts, output vocabulary, writes, checks) and the scaffolder | `<skill>/kit/bin/create-site-axi`; inside a project `npx site-kit <check>` | phase 0: `<skill>/kit/README.md`, `<skill>/kit/docs/output-vocabulary.md` |

If `recon/dist` or either `node_modules` folder is missing, run `npm install` in `kit/` and `npm install` then
`npm run build` in `recon/` once. Run recon from the project folder: its ledger is `./.recon/`, raw and
git-ignored. A shell tool starts a new shell each time, so begin each command that uses recon with
`recon() { node "<skill>/recon/dist/bin/recon.js" "$@"; }` (works in bash and zsh).

## Roles

| Role | Who | Does |
|---|---|---|
| Lead | you, the main agent | phases 0 to 2, the foundation, distributing and integrating in phase 3, phases 4 to 7 |
| Builder | a sub-agent per feature group, in parallel, no browser | builds its rows from a packet (`references/builder-brief.md`) |
| Reviewer | one fresh sub-agent that saw nothing of the build | the blind adversarial review (`references/reviewer-brief.md`) |

## Phases

The project's `PROGRESS.md` (written by the scaffolder) has the same numbers. Keep it current after every
step: it is how you, or another agent, resume. Do not go on while `npm run check` is red.

| # | Phase | Leaves | Done when |
|---|---|---|---|
| 0 | Harness, scope, scaffold | the project, `docs/harness.md`, `docs/scope.md` | `npm run check` is green on the untouched scaffold |
| 1 | Foundation and session | `docs/api-notes.md`, `src/site.ts`, a working `auth status` | auth, request identity, paging, errors and read side effects are answered from captures |
| 2 | The walk: inventory and capture in one pass | the parity rows, the ledger with every row captured, the answers of the user | every row has what a builder needs; the user's batch of questions is answered or defaulted |
| 3 | Distribute and build | commands, fixtures, tests, live-check records | every row is `covered`, `built: <reason>`, `needs-role: <why>` or `needs-browser` |
| 4 | Stop rule | - | `npm run check:final` is green; nothing of the scaffold's example is left |
| 5 | Blind adversarial review, once | `docs/review.md` | every critical and important finding is fixed and re-checked |
| 6 | Drift kit | `contract/baseline.json`, the maintain skill | a planted shape change is caught |
| 7 | Install and hand over | the installed command and skills, the report | the user knows what is covered and the two lists of what is not |

### 0. Harness, scope, scaffold
Do the harness study above. Look for an official API or an existing tool for the site and say what you found;
build regardless unless the user says otherwise. Pick a command name no installed tool uses. Scaffold with
`<skill>/kit/bin/create-site-axi <bin> --name "<Site name>" --url <origin> --out <dir>`, run `npm run check`,
write `docs/scope.md`: what the tool is for, the test area for live writes, what the user said. Try one
harmless write in the test area now: an area can refuse writes (inactive, archived, read-only), and finding
out in the middle of the walk costs the whole write half of it. If it refuses, ask the user for one that does not.

### 1. Foundation and session
Work in your own tab at a desktop viewport (a narrow pane often gets the mobile layout, which hides features
and may open items by itself).
Read the page with scripts and text tools; a screenshot of a tab in the background can hang without a timeout. Install the capture as `recon/README.md` says: start `recon serve` in the
background, navigate the tab to its seed page, set the viewport there, navigate to the site, then evaluate
the one install line (`recon shim` prints it); after any reload, the line alone. Run `await __recon.pageload()`
once to see what the page requests while it starts. Capture a handful of ordinary reads and answer in
`docs/api-notes.md`, from recon's analysis commands:
- How is a request identified (a path; one URL with a method name; GraphQL operations, persisted or not)?
- How does the page authenticate (cookie session; a CSRF token and where the page gets it; a bearer token;
  headers computed by the page's code)? A value that exists to tell the page from a program is the site's check
  against automation: do not compute, copy or replay it, and do not dress the tool up as a browser. Send the request
  plainly, once per kind. What the site refuses that way, or answers with 200 and drops, is `needs-browser`.
  Only such a technical check moves a feature to the browser. A written "no automation" line on the site, without
  a check behind it, does not: build the feature as a command.
  The kit knows the pages such checks put in place of an answer and reports them as `BLOCKED`, asked once. A command that
  meets it every time is a `needs-browser` row; a check page it does not know yet belongs into `kit/packages/site-kit/src/block.ts`.
- Where is the data: in requests, or inside the page's HTML (inline variables, hydration blobs)?
  `await __recon.pagedata()` lists what the document carries; `recon page <site>` shows it.
- How do lists page, sort and filter? What do errors, limits and the signed-out state look like, including
  errors that arrive with status 200?
- Which reads change state as a side effect (marking seen or read), and how is that avoided or undone?

Describe the session in `src/site.ts` and keep the fake site's sign-in in step with it. Get the session
without anyone typing a secret: `<bin> auth import --browser <name>` takes it from the browser the user is
signed in to (`--browser any` finds it; `claude` is the desktop app's built-in browser); `auth import --file`
takes an export. A sign-in that fails or hangs is a defect to fix, not a
reason to stop. Then build in `src/`, before any builder starts, what several groups need and each would otherwise
invent again: how a command names its target, id and name resolution, the site's item as a row and in full, one text
renderer for reading and for reading back, paging to an exact limit or to the end, the read-back after a write, the
answer of a command that hands over to a browser. Most of it is in the kit (`kit/packages/site-kit/README.md`): `walkPages`
for exact limits, `guessing` for a name that has to become an id, `htmlText` and `markdownText`, `defineWrite` with `steps` and `settle`, `defineHandOver`; write only what
the site needs beyond them. Name every host the site serves files from, so that the fake stands
in for all of them. One module per thing: copies in groups drift apart and hide the same mistake several times.

### 2. The walk: inventory and capture in one pass
You have the browser; the builders will not. So the walk produces, for every feature, both its row and the
evidence a builder needs. Take the features from three sources, because each one misses things:
1. **The page**, as a careful new user: every screen, tab, menu, filter, sort order, dialog, settings page,
   what appears only on hover, in a "more" menu, on your own content, or in an empty state.
2. **The client code**: the route table, the API method list and feature flags in the script bundles
   (`<bin> discover`). Add what no screen led you to, and note which methods the account may call.
3. **The site's own description of itself**: its help pages and feature lists. A feature they name that you
   did not see is a row.

Four things a walk misses unless it looks for them:
- **What the layout says.** Order, an item's position and neighbours, badges, counts, and which buttons this
  user sees on this item. Each is output of some command, and "what can I do here" is a row of its own.
- **The read twin of every write.** A like has a count, who liked, and the user's own state; a setting has
  its current value. Each is a row or a field.
- **What appears only when data exists.** Headings, filters and tabs for states the account has no instance
  of yet. Read the client code's enums and route tables for them.
- **Whole lifecycles.** Create, open, edit, publish or send, close, undo, delete, drafts: every object through
  all of them.

Every field of a captured answer is printed by some command or named in `docs/api-notes.md` as ignored, with
why. Walk the signed-out and sign-up pages too (spaces to join, the role chosen on joining, single sign-on).
Add the agent's own needs as rows even when no screen names them: what changed after a write, an item's
position in a list, a time window (since, until), rich content (formulas, code, images) as the page draws it.

For each feature, in the page:
1. `__recon.mark("<what you do>", {feature: "<row id>", write: <what you believe>})`, do it, then
   `await __recon.check()`: it says whether the requests arrived and which of them look state-changing. Do it
   again with a different input (a third time when a value changed that you did not choose).
2. On the first click of a kind (a sort order, a view option, a toggle), read `check()` before you try its
   siblings. A view option that saves a preference is a write: put it back.
3. `__recon.snap("<row id>", "<selector>")` stores what the page shows for it: fields, order, counts, states.
   That is what the command is compared with.
4. When no request serves it, the data is in the page: `await __recon.pagedata()`.
   Drain to the ledger often: `__recon.drain({mode: "full"})` alone in its call (beside a screenshot the result is cut),
   with `skip: true` on a site full of films, scripts and telemetry; then `recon ingest <site> <saved file>`, and read
   its warnings: it names a drain that never arrived and answers that were cut.
5. Writes: learn each one once, in the test area, on content you created, and undo it. Test both directions of a pair
   (block and unblock) before one of them ships as reversible: a site can take the one and refuse the other. Read the site's answer,
   not the page: a page may hide a refused write. Before the click, decide whether it can be undone. One that
   cannot (merge, mark all read, delete, send to people, pay, change the account's own role, close a space)
   is tried only on content made for that one test, or not live at all: learn its request from the client
   code and write `never live: <why>` into the row's evidence, which `live-check` obeys.
   A pair on somebody else (follow, mute, block) is tried on a target the account has NO relation with, and the state is read
   first: undoing a follow that was there before loses its date, and a block can take a follow away for good.
   When a feature exists in no place the account can reach, look in the client
   code and record that it has no live instance.
   Read every write back twice, a few seconds apart: a site can answer 200 and keep nothing. When a read shows now the new state and
   now the old one, compare the page's next request with the one before: a large site hands out a token with the answer to a change,
   and the page sends it along so that only an up-to-date copy answers. Send it too, instead of waiting or remembering own changes. Test content others can
   see lives for minutes: prepare all its tests first, delete it before anything long and before you stop.
6. Loading a page can write too (a page that renews a code, a visit that clears a badge): check it like a click.
7. Read one short list to its end and compare with the site's own count: what is too much or missing (ads, suggestions
   in the shape of items, hidden items) is a row or a note. Capture the ugliest real items, not tidy ones: tables,
   formulas, code, long text, nested quotes, several attachments, other scripts, deleted or locked parts.

Write one parity row per feature (status `open`): id, what it is, where on the page, read or write, what the
page shows. Rows live in the `parity.md` of the feature group they will belong to. Files
are features: every place the site offers a file, and how those places are nested. A thin inventory makes
everything after it look better than it is, so finish all three sources before you count.
Write `docs/api-notes.md` and `PROGRESS.md` after every step, not at the end: a restart can take you away.

**Roles.** Role limits are tried against the server, not read from the buttons: the page may hide a request
the server accepts. When the site lets the user hold a higher role in a space of their own (their own class,
workspace, organization, project), ask whether to use one. With a yes, that role's features are rows too,
walked there as a second pass; its space-wide settings are changed one at a time and put back at once,
because builders test in the same space.

Then ask the user once, in one batch: which rows you believe need a role the account lacks; which writes
would change the account itself or reach real people, and where they may be tried; anything you could not
enter. With nobody there, take these defaults and go on: build everything; try a write live only inside the
test area; mark the rest `built` with its reason.

### 3. Distribute and build
Group the rows by what they share (the same requests, the same object): a group is a handful of rows one
builder finishes in one go, in its own files (`kit/README.md` shows the layout; two builders never edit the
same file: a group is one folder, `src/features/<group>/`, checked alone with `npm run test:group -- <group>`).
For each group write the packet with `recon packet <site> <row ids...>` (`--skip <text,..>` leaves out hosts and paths that
are noise here) and start a builder with
`references/builder-brief.md`, as many at once as the harness and the user allow. A builder has no browser:
it builds from the packet, tests against the fake, runs its reads against the live site and compares them
with the snapshot, and tries its writes in the test area on content it creates.

While builders work you integrate: as each returns, run `npm run check`, read its commands as an agent would
use them, make names and flags agree across groups, and send back what is wrong. A row a builder could not
close comes back with the reason; you close it with the browser, or it is `needs-browser` with its entry. Such a row
still has a command (`defineHandOver`, named in the row): it checks the input, sends nothing, says so, and prints the page
address, the steps and the command that reads the result back. Follow each entry once in the test area word for word, as
an agent new to the site would, correct the words where they fail, and write `steps followed: YYYY-MM-DD` into the row's
evidence: `coverage` counts the entries nobody followed apart.

**Browser steps are part of the CLI, not a second skill.** One usage skill per site covers both routes: the agent runs the
command, and for a `needs-browser` row the command answers with a `recipe`, printed as ONE call for the browser tool. Write
one for every such row the page can take to the end (the acts: `kit/docs/output-vocabulary.md`, "Handing over to a browser";
an example in code: `kit/packages/site-kit/README.md`, `defineHandOver`). `batch` uses the tool names of the Claude browsers;
any other harness follows `steps`, or runs `--script` in a shell (no uploads there); `recipeLeaves` names what is left when it cannot. What live runs taught:
- read the labels in the live page before you write them down: "Choice 3 (optional)" is not "Choice 3", and a
  confirmation is worded differently from the button that led to it;
- text that came with the address can count as untouched, and the window closes without asking to keep it: fill it instead;
- wait for the state, not for the window: a message stands in the list while it is still "Sending";
- end with the address of what was made (`link`): it is the page's own proof, so the agent checks nothing more. It has to be a NEW
  address: give `after` where the site's ids grow with time, because an older item with the same words can stand there too. With no
  address to say, end with what the page shows only when it is done (`there`, `shows`, `emptied`, `ends`). A list read
  over HTTP can lag behind the page for seconds, and its newest row is then an OLDER item: `readBack` is for the run in
  which no address came. Say in the help to go by text and time, never by position;
- the agent writes the whole `batch` again, and that takes longer than the page does: fewer acts, no wait that the next act
  makes anyway, the text in the address where the page takes it there, a short `has`. `key` only for a page that ignores a
  scripted click: a key press is a call of its own and needs the pane on screen;
- say what the control is, not only what it is called: a page has several "Follow" and "Mute", and a window can draw its list
  twice (`within`, `near`, `only`, `still`). A press that opens a second menu has done nothing yet;
- a site that shows nothing to a program (Medium) still makes a useful tool: what is open (feeds) as commands, all else as
  recipes that also read the page and answer with its rows;
- a failed step has to stop before the button that sends. Try that too, by a label that is not there.

**What every command must give an agent**
- what this view is and how it is ordered; counts with the real totals; which rows these are and what lies
  above and below; groups and headings as the page shows them; an explicit empty state;
- the smallest set of fields that lets an agent decide the next step, with who and when as the page shows
  them; long text truncated with its size and the flag that shows all of it; a flag for the complete record;
- what is new or unread, as the page marks it; when the data was read;
- the address of the same view (`page`), the page's tabs beside it as commands (`tabs`), the command that opens a row
  (`open`), and on an item its place in the list it came from with its neighbours (`place`): `screen` in the command's
  spec says what it is. `verify-nav` checks `page`, `open`, `actions` and that every offered command exists; that `tabs`
  is complete (the top bar, other spaces, time, order, filters, search) and `place` is true, only you can see: walk it;
- pictures and films as something an agent can see in one look: `sheets` puts the pictures and frames of a whole list on
  one labelled sheet, `words` writes down what is said (subtitles first, speech second);
- what can be done here, as exact commands, and what cannot be done and why;
- after a write: what changed and where (the target in words), from the site's own answer;
- errors that say what went wrong and the command that fixes it.

**What a command must never do** (tests stay green through all of these; look for them)
- print a limit it does not keep or a place it does not have: `--limit N` gives N rows, an unknown cursor is an error, and
  text that the site itself cut (a quote inside a quote) is fetched whole or marked as cut;
- lose or join text: every word of the site's answer is in the output or named as left out, and cells, lines and list
  items stay apart (`npx site-kit words <row id> -- <bin> <command...>` lists what is missing);
- answer "0 results" for a name that does not exist: that is an error with the names that do;
- choose silently between two things with the same name: it lists both with their ids;
- throw away what it has read because one request of many failed: a long read keeps the rest, names what is missing, and the
  next run goes on there; a site's passing empty answer is asked for again before it counts as a changed site;
- write "none" where it means "not read yet": a copy, a count and a `place` keep the two apart;
- print a time without saying which clock: everything is UTC, the end of a rate limit too;
- say a write was applied when a field asked for does not read back as asked;
- let the site drop or cut what the user wrote without saying so: send it so that it arrives, or refuse with the limit;
- name a target only by an id: every write, dry runs too, says in words what it is about to touch.

**What makes a command fast**
Three clocks run, and the slowest is the agent: about two seconds for each turn it takes, 0.7 s for every 100 tokens it has
to write, half a second for a request, a twentieth for the start of the tool. So measure a task, not only a command: from the
request of the user to the answer, with an agent that has not seen the tool.
- save turns first: the home view, the answer to a wrong name and `<bin> <group> --help` already hold every command with what
  it needs (the kit prints them), so keep names a person would guess, name in `needs` the flags that a call nearly always takes
  but the command checks itself, and make one command answer what is asked next anyway;
- save words: an id or a short name where a link would do, defaults for what is nearly always the same;
- a second request that needs the first only for an id that hardly ever changes goes out with it: `guessing` of the kit;
- no pause between two requests of a long read; the site's own limit ends it, and what was read stays. Wait only after a
  fault and until a write shows, soon at first (`settle: true`);
- one command, the fewest requests: never fetch what the command does not print or need;
  ask of each request which printed field comes from it, and drop the request that has no answer;
- requests that do not depend on each other go out together;
- what rarely changes is cached for a stated time, with a flag for fresh; a cache can hide a request instead of saving
  it, so measure fresh, cached, and right after a write;
- a stored token is used until the site rejects it; nothing is fetched only to be safe;
- a write reads back only when the site's own answer does not already show the new state.
Record the requests per command in the parity row; a command that needs more than the page did is a defect.

**Reading must not change what the user sees.** When the site marks things seen or read on a fetch, use the
route without the side effect; when there is none, read and put the mark back, and say so in the output.

### 4. Stop rule
`npm run check:final`: types, skill freshness, the skill and parameter checks, every end-to-end test, and the
parity check with no row `open`, no example left, evidence that exists. Walk the live site from three lists with
`npx site-kit walk -- <bin> <list command>`: it follows the outputs alone and shows where an agent would be stuck. Use the CLI yourself on five real
tasks and fix every moment where you needed a second call to learn what the page shows at a glance. Then test the
output against something the builders did not write: a small separate script that takes the raw answers of many real
items and reports each word that the output lacks, and each time, count and name that differs. A fake made by the
builder of a command confirms the builder's assumption. So give the commands the site's own captured answers in a test too, the answers to
changes among them, and make the fake behave as badly as the site was measured to: late, out of order, refusing without a reason. Keep one end-to-end test for this too: it answers with the captured fixtures
as they are, no handler in between, and compares what the commands print with values written down by hand from those files.

### 5. Blind adversarial review, once
Always, and exactly once per build. Start one fresh agent with `references/reviewer-brief.md` and nothing
else from your context: it gets the installed command, the usage skill, the project and the live site. It
tries real tasks, compares with the page, and hunts for wrong output, missing features and broken promises.
Fix every critical and important finding and prove each fix with a test and a live check; record findings
and fixes in `docs/review.md`. Do not start a second review of the same build. If your harness cannot start
an agent, say so to the user and do the review in a new conversation before you call the build finished.

### 6. Drift kit
Record the contract baseline and the API surface (`<bin> discover --write`). Make `<bin> doctor` meaningful
for this site. Plant a shape change, see the "site changed" error and the drift report, undo it. Fill in what
the maintain skill should know about this site.

### 7. Install and hand over
`<bin> setup install`. Tell the user in a few lines: rows covered of rows total (`<bin> coverage`); the
`needs-role` rows; the `needs-browser` rows, which of them have a recipe that was followed live, and that the same usage
skill covers them; the rows that were built but not tried live, with the reason; how to sign in; how to repair
the tool when the site changes.

## Extending or repairing an existing site AXI
Read its `PROGRESS.md`, the parity rows and `docs/api-notes.md` first. 
- **One new feature** is one more row through the walk and one packet.
- **A breakage** starts with `<bin> doctor`, then a fresh capture of the broken feature.
- **A round over many commands**: measure requests and seconds first, on a built copy. Decide what moves from groups into
  shared files before you touch the first group. Measure old and new again in the same hour at the end.
- **Features the page does not have** (a mirror on disk, a drawing, a timeline) are rows too: "no page of its own", compared
  with the page that shows the same content. Heavy libraries are loaded only by the command that needs them.
- **A second role** in a space the user owns is a second walk; its rows say which role they need.
- Before you try a row live that is only `built`, read its whole evidence: an earlier round may have ruled that out.

## What good looks like
A user who asks an agent "what is new on the site, and reply to the second item" gets the answer in two calls
and about two seconds, with the same items the page would show, and the reply is written once, on the item
they meant, with the site's own answer as proof.
