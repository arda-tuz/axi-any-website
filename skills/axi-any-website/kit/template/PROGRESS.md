# __BIN__: progress

The ledger of the build. Update it at the end of every phase and whenever work stops, so that a
fresh session can continue from this file alone. Do not go on while `npm run check` is red.

## Resume here

Next step: finish phase 0 by filling `docs/scope.md` with the user (the scaffold was created on
__TODAY__ and its example passes `npm run check`), then phase 1.

## Phases

| # | Phase | Leaves | Done when | Status |
|---|---|---|---|---|
| 0 | Scope and scaffold | the project, `docs/scope.md` | `npm run check` is green on the untouched scaffold; `docs/scope.md` says the purpose, the terms and the test area | scaffold done __TODAY__, scope open |
| 1 | Foundation and session | `docs/api-notes.md`, `src/site.ts`, `src/api.ts`, `test/e2e/harness.ts`, a working `__BIN__ auth status` | auth, request identity, paging, errors and read side effects are answered from captures; `__BIN__ auth import --browser any` (or `--file <path>`) stored a session nobody typed, and `__BIN__ auth status` names the account on the live site | open |
| 2 | Inventory | one `src/features/<group>/parity.md` per feature group, one row per feature of the page | every screen, tab and menu was visited; every feature is a row with the status `open`; the rows are split into groups that can be built independently | open |
| 3 | Build the groups | per group: operations, commands, fixtures, fake, tests, live-check records | every group's `npm run test:group -- <group>` is green and no row is `open`: each is `covered`, `built: <reason>`, `needs-role: <why>` or `needs-browser` with its section | open |
| 4 | Stop rule | `docs/gates.md` | `src/features/books/` is deleted and `npm run baseline && npm run build:skills` ran; `npm run check:final` is green; the self trial and the fresh-agent trial are recorded | open |
| 5 | Blind adversarial review, once | `docs/review.md` | every critical and important finding is fixed and re-checked | open |
| 6 | Drift kit | `contract/baseline.json`, the maintain skill | `hooks.discoverSurface` reads the real client code and `__BIN__ discover --write` recorded it; a planted shape change is caught (a test that changes an answer with `world.fake.drift(<fixture id>, change)`, as `test/e2e/site.test.ts` does; it works whether the fixture or a handler builds the answer) and recorded in `docs/gates.md` | open |
| 7 | Install and hand over | the installed command and skills | `__BIN__ setup install` linked the command and both skills; `__BIN__ coverage` says what is covered, what needs another role and what needs a browser | open |

## Phase 3: one builder per group, at the same time

A feature group is one folder, `src/features/<group>/`, and one top-level command of the same
name. A builder works inside its folder only, so several builders never edit the same file.

A builder has no browser: it gets the packet the lead captured in phase 2 and follows the skill's `references/builder-brief.md`.
It checks itself with `npm run test:group -- <group>` and compares each row with the packet's page snapshot through
`npx site-kit live-check <row id> -- __BIN__ <command...>`; only then is the row `covered`.

When the groups are done, one session runs `npm run baseline && npm run build:skills && npm run check`:
that is where the whole is checked (both skills, the contracts, ids that two groups both used).

## Log

| Date | What was done | What is next |
|---|---|---|
| __TODAY__ | Scaffold created with axi-site-kit __KIT_VERSION__ | Phase 0: `docs/scope.md` |
