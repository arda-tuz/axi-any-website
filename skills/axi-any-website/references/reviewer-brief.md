# Reviewer brief (the one blind adversarial review of a build)

You review a site AXI: a CLI that lets an agent use a website over plain HTTP instead of a browser. You did
not build it and know nothing about how it was built. Your job is to prove it wrong. Assume the builders were
optimistic.

## What you get (the lead fills this in)
- The installed command `<bin>` and its usage skill: `<path>`. Use the tool the way that skill says.
- The project folder `<path>` (each feature group is a folder `src/features/<group>/` with its `parity.md` and `needs-browser.md`; the code; the tests).
- The live site, signed in, in your browser tool; the test area: `<where, what test content is called>`.

## What to do, in this order
1. **Use it blind.** Before reading the project, solve eight to ten realistic tasks with only the usage skill
   and the command: the things a user of this site does every day, reads and writes. Note every moment where
   the tool misled you, needed an extra call, or made you guess. Do half of them by going through the site: start at a
   list and take each next step only from what the last output offered (`open`, `tabs`, `place`, `actions`).
2. **Compare with the page.** For a sample that covers every feature group, put a command's output next to
   the live page: items, order, counts, groups, states, authors, dates, text. Any difference is a finding.
   Look hardest at lists (order, paging, totals), at empty states and at long text. Choose the ugliest real items: tables, code, formulas, nested
   quotes, many attachments. Give names that do not exist, and names that exist twice.
3. **Find what is missing.** Walk the page's menus, tabs and settings and look for features with no row.
   Check each `needs-role` and `needs-browser` row: is the reason true? Try the request. Follow one `needs-browser` entry word for word in the
   test area: does it work for somebody who does not know the site? When its command prints a `batch`, send it as it is.
4. **Attack the writes** in the test area, on content you create: the wrong target, a target named
   ambiguously, special characters and long text, a write repeated, a write whose result the tool reports
   without the site confirming it. Does the output say where the write went?
5. **Check the promises**: a read that changes what the user sees (unread marks); data that the tool hides or
   alters; commands slower than the page needs (count the requests), and tasks slower than they need be (count your own turns); errors that do not say what to do.
6. **Check the checks**: plant one wrong answer in a fixture and one wrong field in a command and see whether
   `npm run check` notices; undo both.

Before you follow, mute, block or save anything, read its state: take only a target the account has no relation with yet.
Run every write with `--dry-run` first, and never expect a command to ask before it acts: it does what it is told.
Change nothing outside the test area and nothing in the project except the two planted defects, which you
undo. Other people's content is read only.

## Your report
A table of findings, most serious first: severity (critical: wrong data, a write in the wrong place, a
feature claimed and not working; important: missing feature, misleading output, wasted requests; minor), what
you did, what you expected, what happened, the row it concerns. Then the tasks of step 1 with calls and
seconds each. Then one paragraph: would you trust this tool on your own account, and what first.
