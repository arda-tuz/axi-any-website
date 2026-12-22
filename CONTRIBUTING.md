# Contributing

<p align="center"><img src="assets/contribute.png" alt="Build it, check it, add it to the tools folder, open a pull request." width="100%"></p>

You can add a tool for a new site, repair or extend a tool that is here, or improve the skill. Your agent can do most of it: give it this file.

## Add a tool

### 1. Build it with the skill

Install [`axi-any-website`](README.md#make-one-for-your-own-site) and let your agent build the tool. Name it `<site>-axi`, short and clear. Look into [`tools`](tools) first: if the site is already there, extend that tool instead.

### 2. Check it

In the tool's folder:

```bash
npm run check:final
```

It must end with `result: ok`. It proves that the code compiles, all tests pass, both skills match the commands, and every feature of the site has a status with its evidence. A feature you did not build is fine when its row says why.

### 3. Copy it without anything private

Fork this repository and copy the project to `tools/<site>-axi/`. Everything you push is public at once, so this step matters most.

**Leave out**

- `node_modules/`, `dist/`, `.site-kit/`
- `.recon/`: it holds the raw captures of your account, with cookies and everything you saw
- session and cookie files, `.env`, HAR files
- your build diary: the log in `PROGRESS.md`, `docs/harness.md`, `docs/review.md`, `docs/gates.md`. Keep a short `PROGRESS.md` that says what is done and what is open

**Keep** `vendor/` (the tool is built with it), `contract/`, `docs/live-checks/`, both skills and the tests.

**Look through what is left for**

- your name, user name, email address, home folder path
- names and texts of other people: fixtures hold the shape of an answer with invented values, never the captured ones
- ids that lead to you or to a private place: posts, groups, classes, files. Mostly they stand in `docs/scope.md`, `docs/api-notes.md`, the `parity.md` files and the commands in `docs/live-checks/*.json`; replace them with a word such as `<post>`
- keys and tokens, also inside example links

A search helps, for example:

```bash
grep -rniE "your-name|your-handle|your@mail|/home/|/Users/" tools/<site>-axi
```

Then run `npm install` and `npm run check:final` once more in the copy. It shows that nothing important was left out.

### 4. Write its README

Write for somebody who has never heard of the tool. Take [`tools/x-axi/README.md`](tools/x-axi/README.md) as the pattern:

1. what the site and the tool are, in two sentences
2. how many features are covered, from `<site>-axi coverage`
3. how to install and sign in
4. a table: what you want, and the command for it
5. what is left out, and what surprises people

Move the developer part of the generated README to `docs/development.md`. An image is welcome: a PNG in [`assets`](assets), about 2000 pixels wide, with invented content and without the site's logo.

### 5. Open the pull request

- Add a row to the table under [Use a ready tool](README.md#use-a-ready-tool).
- One tool per pull request, titled `Add <site>-axi`.
- The template asks a few questions. Say honestly what you did not try on the live site.

## Repair or extend a tool

Websites change, so repairs are the most useful contribution of all.

1. Ask your agent to use the tool's maintain skill (`<site>-axi-maintain`). It starts with `<site>-axi doctor`, finds what changed and leads through the repair. For a new feature, `docs/extending.md` has the steps.
2. Add or adapt an end-to-end test that fails without your change.
3. Raise the version in `package.json` and in `src/version.ts`.
4. `npm run check:final`, look for private data as above, and open a pull request.

Never edit the files in a tool's `skills/` folder by hand. `npm run build:skills` writes them.

## Improve the skill

The skill is in [`skills/axi-any-website`](skills/axi-any-website). The best improvements come from a real build: what did the agent misunderstand, what did it have to invent, what broke? Fix it for every site, not for one.

- After a change in `kit/`, run `npm install` and `npm test` there. After a change in `recon/`, the same there.
- Raise `metadata.version` in `SKILL.md`.
- In the pull request, say which site showed the problem.

## How a tool here behaves

These rules make every tool feel the same to an agent:

- It does what it is told, at once. No confirmation flags, no hidden read-only mode. The advice for the agent stands in the usage skill.
- It shows the site's data as it is, and says so when something is cut or missing.
- It never claims a change that it did not read back.
- It does not work around a site's check against automation, such as a CAPTCHA or a value that only the page computes. It hands that step to the user's browser.

## Report a problem

[Open an issue](https://github.com/arda-tuz/axi-any-website/issues) with the command, the output and the version (`<site>-axi --version`). Remove private data from the output first.

By contributing you agree that your work is published under the [MIT licence](LICENSE).
