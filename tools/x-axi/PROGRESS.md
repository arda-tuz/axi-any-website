# X: where the work stands

Version 0.3.0. All 16 feature groups are built, and the tool went through its blind reviews. `x-axi coverage` lists every feature
with its status.

Open ends:
- Not run on the live site: a post into a community, a picture attached by the browser steps, a poll of another length than a
  day, the unblock steps as one batch.
- Rows that say `never live` in `src/features/<group>/parity.md` are tested against the fake alone, for the reason they name.
- Encrypted conversations are readable in the browser only.

How to go on: `docs/development.md` (layout and checks), `docs/extending.md` (a new feature, a newer kit), `docs/api-notes.md`
(how X's API works), `docs/scope.md` (what is covered and left out).
