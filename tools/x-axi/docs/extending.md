# Extending x-axi and upgrading its kit

For an agent that adds a feature or a flag, or moves the project to a newer kit. Repairing after a change of X is the
maintain skill. Read first: `docs/api-notes.md` (how the API works), `docs/scope.md` (what the owner wants and excludes, where live
writes are allowed), and "Feature groups" in `docs/development.md` (what each file of a group is).

## Where live tests are allowed
- Live writes: only content that the test itself makes, titled `deneme`, undone and read back at once.
  When X answers with a daily limit or a lock, stop writing for that day.
- Reads go at a human pace: one command, a pause, the next. Two or three pages prove paging. After a 429 wait for the time it names.
- A row whose evidence says `never live: <why>` is tested against the fake alone; `live-check` and `words` refuse to run it.
- Use `--dry-run` first on every write: a command acts at once and never asks.
- Never open an unread conversation or one of other people: X tells them that it was read. Never print a cookie or a token.
- No person's name, handle, id or message text goes into code, fixtures, tests, documents or `live-check` arguments (`me` is allowed).
- X's page computes a header (`x-client-transaction-id`) as its check against automation. Do not compute, copy or replay it, and do not
  disguise the tool as a browser. What X refuses without it is a hand-over: `needs-browser`.

## Add a feature
1. Write its row in `src/features/<group>/parity.md` with the status `open`. Excluded by the owner: no command.
2. Learn the request. All operations of X with their ids and switches are in `src/operation-table.ts`; variables and values that the page
   sends are in the client code: search the script bundles for the name, or capture the page with `recon` of the `axi-any-website` skill,
   which also writes the fixture with invented values.
3. Declare the operation in the group's `api.ts`, then the command: a list through `walk` (`src/walk.ts`), a change through
   `defineChange` (`src/change.ts`), what X takes from its page only through the kit's `defineHandOver` with a section in the group's
   `needs-browser.md`. What two groups need goes into a file directly under `src/`; a group never imports from another group.
4. A change comes in pairs. Test **both** directions before one of them ships as reversible. Until then: `undo: wayBack(<command>, <what to press>)`;
   where nothing brings it back: `undo: noWayBack(<why>)`. That is information. No command asks, wants a flag like `--yes`, or refuses what it is told.
5. Give the fake what a fixture cannot hold and write an end-to-end test: the normal case, the empty case, one error. **Page 2 of the fake
   answers as page 2 of X does**, from a captured second page: X's search sends its cursors there in another form (`searchPage` in
   `test/e2e/timeline.ts`).
6. `npm run test:group -- <group>`, then `npm run build`, a `live-check` for a read, and `npx site-kit words <the command>`: it lists the
   words of X's answer that the output lost. Print them, or name them in the row as left out on purpose.
7. `npm run baseline && npm run build:skills && npm run check:final` (do not edit meanwhile).

## What breaks silently
- A cursor in a place that `src/timeline.ts` does not read looks like the end of a list. `Timeline.open` is the guard: rows, no cursor
  and no end mark of X. The list then says that there can be more; it never says "whole list". Keep that when you write a list by hand.
- X answers a create that it refuses with 200 and an id. Read back every create (`settled` in `src/pace.ts`).
- X takes any text as a cursor. Cursors go out sealed and are checked before X is asked (the kit's `sealCursor`).
- X rebuilds its client often: ids and switches change. `npm run ids` writes `src/operation-table.ts` anew.
- An account in a block (yours or theirs) gives empty lists without a reason: `whyNothing` in `src/person.ts` names it.

## Upgrade the kit
The kit is `skill/kit` of the `axi-any-website` skill; the project holds a packed copy in `vendor/`.
1. In `<skill>/kit`: `npm install` if it has no `node_modules`, `npm run build`, then
   `npm pack -w axi-site-kit --pack-destination <this project>/vendor`.
2. Put the new file name into `package.json` (`dependencies`, `axi-site-kit`) and run `npm install`. Delete the old file in `vendor/`.
3. Replace own code by a new piece of the kit where the output stays the same; keep the own version where the kit's says less.
4. `npm run baseline`, `npm run build:skills`, `npm run check:final`.
5. Before and after: save the output of a dozen read commands and compare them. Feeds and counts move between two runs: compare the
   shape of all, and one fixed post, article and profile word for word.
