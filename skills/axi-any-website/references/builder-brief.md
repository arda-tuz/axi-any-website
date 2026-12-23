# Builder brief (give this file's path, plus the lines under "Your packet", to each builder)

You build one group of features of a site AXI: a CLI that lets an agent use a website over plain HTTP. You
have no browser and do not need one: the lead already captured, for each of your rows, what the page sends,
receives and shows.

## Your packet (the lead fills this in)
- Project folder: `<path>`; command: `<bin>`; your group: `<group>`; your rows: `<row ids>`.
- Packet: `<path to the output of recon packet>`.
- Test area for live writes: `<where, and what test content may be called>`.
- Skill folder: `<skill>` (read `kit/README.md`: the layout of a feature group, the operations, the output
  vocabulary, the checks; read `docs/api-notes.md` and `src/site.ts` of the project).

## What you deliver
For every row: its operations, its commands, fixtures, the fake site's behaviour, end-to-end tests (the
normal case, the empty case, one error), and a live comparison. All in your group's own files; that is the
folder `src/features/<group>/` (api, commands, fake, test, parity, fixtures, needs-browser); never edit
another group's folder or a shared file. Check it alone with `npm run test:group -- <group>`. If you need something shared, say so in your report.

1. **Operations.** Declare each request so that it sends what the page sent (the packet shows identity,
   parameters and where each value comes from). Mark each as read or write.
2. **Commands.** Shape the output for an agent with the kit's vocabulary: what the view is and its order,
   real totals, the page's groups and headings, the smallest useful set of fields with who and when, what is
   new or unread, the next commands, an explicit empty state. Declare `screen` on every read command and give what it owes
   (`page`, `tabs`, `open`, `place`, `actions`; `kit/docs/output-vocabulary.md`, "Going through a site"). A write prints what changed and where.
   Return the site's data as it is: hide nothing, rename nothing the page shows.
3. **Speed.** The agent's turns cost most, then the words it writes, then your requests. So: one command answers the whole
   question; short arguments, good defaults; the fewest requests, independent ones together, a name that has to become an id
   with `guessing`; cache what rarely changes; no pause between pages; no request "to be safe". Put the request count into the row.
4. **Fixtures and tests.** Write the fixtures with the commands the packet names; give the fake what a fixture
   cannot hold; test through the built CLI. Make the invented content as ugly as the real one (a table, code, `<` and `&`,
   long text, nested items, two things with the same name, equal and unequal times) and assert values, not only that a
   field is there. Give every number of an item its own value, so that a
   swapped field fails (`npx site-kit verify-fixtures --fix` does it). A fake answers page 2 the way the site does, from a
   captured second page: a site can send its cursor there in another form. Run every write with `--dry-run` first, a reviewer too. In `before()` select your own fixtures, so that the run of all groups cannot answer with another's.
   No test may reach a real server, downloads included.
5. **Live comparison.** `npx site-kit live-check <row id> -- <bin> <command...>`, then put the output next
   to the packet's page snapshot: same items, same order, same counts, same states, same text. Fix the
   command, not the comparison. For text, `npx site-kit words <row id> -- <bin> <command...>` lists every
   word of the site's raw answers that the output lacks: run it on several items, the ugliest first; each field it names is
   printed or named in the row as left out. `kinds` in the packet lists what the entries of a list can be: read each or name it
   (`recon packet .. --src src/features/<group>` shows those your code never names). A row that says `never live: <why>` is
   not run live. Reads: two inputs with results and one truly empty. Writes: only in the test
   area, on content you create yourself and name as the test area says; read back twice, a few seconds apart; undo at once what you can.
6. **Close each row** in your group's `parity.md`: `covered` (compared live), `built: <no-live-instance |
   account-change | reaches-people>` (tested against the fake only, for that reason), `needs-role: <why>`, or
   `needs-browser` with its section in the group's `needs-browser.md` (where, why, steps, inputs, verify,
   axi_help: written so that an agent with a browser and no knowledge of the site can do it) and a command made with
   `defineHandOver` that checks the input and prints those steps, with a `recipe` when the packet shows the page's labels
   (you have no browser: say in your report that the lead has to follow it live). When you are
   not sure HTTP cannot do it, hand the row back to the lead with what you tried.

See "What a command must never do" in `<skill>/SKILL.md`: a blind reviewer will look for each of those.

Rules: while other builders work, never run the full `build`, `test`, `check` or `build:skills`; compile with
`npx tsc -p tsconfig.build.json`. No personal data in arguments that a live check stores. Reading must not change what the user sees (unread marks and the like): follow `docs/api-notes.md`.
Do not touch anything outside the test area. Do not ask questions: decide, note the decision, go on. Keep a
short progress file `src/features/<group>/PROGRESS.md` so another agent can continue your work.

## Your report (at most 25 lines)
Per row: command, status, requests per call, what the page shows that the command does not (should be
nothing). Then: what you needed from shared code, what was wrong or slow in the skill, the kit or the packet
(one line each, with the minutes it cost), and the result line of your group's tests.
