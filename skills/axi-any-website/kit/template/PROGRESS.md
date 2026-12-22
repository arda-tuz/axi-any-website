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
| 4 | Remove the example | - | the folder `src/features/books/` is deleted, `npm run baseline && npm run build:skills` ran, `npm run check` is green | open |
| 5 | Stop rule and honesty gates | `docs/gates.md` | `npm run check:final` is green; the self trial, the fresh-agent trial and the adversarial review are recorded in `docs/gates.md` | open |
| 6 | Drift kit | `contract/baseline.json`, the maintain skill | `hooks.discoverSurface` reads the real client code and `__BIN__ discover --write` recorded it; a planted shape change is caught (a test that changes an answer with `world.fake.drift(<fixture id>, change)`, as `test/e2e/site.test.ts` does; it works whether the fixture or a handler builds the answer) and recorded in `docs/gates.md` | open |
| 7 | Install and hand over | the installed command and skills | `__BIN__ setup install` linked the command and both skills; `__BIN__ coverage` says what is covered, what needs another role and what needs a browser | open |

## Phase 3: one builder per group, at the same time

A feature group is one folder, `src/features/<group>/`, and one top-level command of the same
name. A builder works inside its folder only, so several builders never edit the same file:

1. Use the group's features in the page while capturing the requests; write the fixtures into `src/features/<group>/fixtures/`, each with its `request.effect`.
2. Declare the operations in `api.ts`, with `requires` for what the commands will read. A request that is not a GET is a write unless the operation says `write: false` (a search sent as POST): a read is retried, a write is sent once.
3. Write the commands in `commands.ts` (a read with `listView` and the snapshot helpers, a write with `defineWrite`, which names its target and costs as few requests as tell the truth). The default export is the command named like the folder.
4. Give the fake what the fixtures cannot hold (`fake.ts`) and write the end-to-end tests (`<group>.test.ts`).
5. `npm run test:group -- <group>`: the group's types, its tests from source, its requests against its fixtures, its rows. It shares nothing with another group's run.
6. `npx site-kit live-check <row id> -- __BIN__ <command...>` with the page open (after `npm run build`): compare the output with the page, field by field. Only then is the row `covered`, with `live: <the record's date>`. No offline check can see a command that prints the wrong thing.

When the groups are done, one session runs `npm run baseline && npm run build:skills && npm run check`:
that is where the whole is checked (both skills, the contracts, ids that two groups both used).

## Log

| Date | What was done | What is next |
|---|---|---|
| __TODAY__ | Scaffold created with axi-site-kit __KIT_VERSION__ | Phase 0: `docs/scope.md` |
