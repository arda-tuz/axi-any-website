# Extending pz-axi and upgrading its kit

For an agent that adds a feature or a flag, or moves the project to a newer kit. Repairing after a change of the
site is the maintain skill. Read first: `docs/api-notes.md` (how the API works), `docs/scope.md` (where live tests are
allowed), and "Feature groups" in `docs/development.md` (what each file of a group is).

## Where live tests are allowed
- Two classes, both named in `docs/scope.md`: the READ class, for reads only, where unread posts stay unread; and the
  WRITE class, where test content is titled `deneme ...`, holds nothing private and is deleted at the end.
- A row whose evidence says `never live: <why>` is tested against the fake alone; `live-check` and `words` refuse to run it.
  `--dry-run` is allowed for every write.
- The site answers `Sorry, too fast` after about 60 opened posts. `files` and `sync` open every post of a class: do not run them
  one after another.
- Check at the end: `pz-axi feed list --filter unread --class <READ class>` lists the same posts as before.

## Add a feature
1. Write its row in `src/features/<group>/parity.md` with the status `open`: what it is, where on the page, read or write.
2. Learn the request. Look first in the group's `api.ts`, in `src/api.ts` and in `docs/api-notes.md`: most requests are there. A new one
   is captured in the browser with `recon` of the `axi-any-website` skill, which also writes the fixture. When it cannot be
   tried, read it from the client code (`pz-axi discover` names the bundles) and say so in the row.
3. Declare the operation in the group's `api.ts` (`write` as the request is, `requires` only what the command reads), then the command
   in `commands.ts`. What two groups need goes into a file directly under `src/`; a group never imports from another group.
4. Give the fake what a fixture cannot hold (`fake.ts`) and write an end-to-end test: the normal case, the empty case, one error.
5. `npm run test:group -- <group>`, then `npx tsc -p tsconfig.build.json`.
6. A read, or a write that is allowed live: `npx site-kit live-check <row id> -- pz-axi <command...>`, compare the output with the page, and
   for text `npx site-kit words <row id> -- pz-axi <command...>`: every field it names is printed or named in the row as left out.
7. Close the row (`docs/web-parity.md` has the statuses), then `npm run baseline`, `npm run build:skills`, `npm run check:final`
   (three minutes; do not edit meanwhile).

## What breaks silently
- Opening a post marks it read. Read posts through `openPost` (`src/post.ts`), never with a call of `post-get` of your own.
- Every stored text is printed through `htmlText` of `src/render.ts`, and every text to the site goes through `src/compose.ts`: the site
  drops `<word` as an unknown tag without a word.
- When the documents of the mirror are written differently (`src/post-markdown.ts`, `src/render.ts`), raise `FORM` in
  `src/features/sync/commands.ts`; without it an existing mirror keeps its old documents.
- A save of class settings sends only the keys that change (`settingSave` in `src/manage-class.ts`). The whole object sent back would
  undo what somebody else changed.
- A command must not print a limit it does not keep. The feed takes `offset` and `limit`, so `--limit` and `--offset` are exact.

## Upgrade the kit
The kit is `skill/kit` of the `axi-any-website` skill; the project holds a packed copy in `vendor/`.
1. In `<skill>/kit`: `npm install` if it has no `node_modules`, `npm run build`, then
   `npm pack -w axi-site-kit --pack-destination <this project>/vendor`.
2. Put the new file name into `package.json` (`dependencies`, `axi-site-kit`) and run `npm install`. Delete the old file in `vendor/`.
3. `npm run baseline`, `npm run build:skills`, `npm run check:final`.
4. Before and after: save the output of a dozen read commands with `--fresh` and compare them. Only `as_of` may differ.
