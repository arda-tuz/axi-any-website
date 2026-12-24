import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, afterEach, before, test } from "node:test";
import { decode } from "@toon-format/toon";
import { BOOKS, copyOf, dropCopy, edit, openWorld, problemsOf, runIn, sessionOf, siteKit, theProject, type Project, type TestWorld } from "./support.ts";

/**
 * What 0.4.0 added, on a copy of the project whose example group got commands written the way an
 * author would write them: a list read over the site's pages (`books reviews`), a feature the site
 * takes from its own page only (`books review`), a change of two requests (`books relaunch`), a site
 * that shows a change late (`books retitle`), requests without the session's tokens, a rate limit
 * told with HTTP 200, and a tool without the kit's sign-in and sign-out.
 */
let copy: Project;
let world: TestWorld;
let csrf: string;
/** The reviews of the fake shop, newest first; pages of 4. `make` lets a test change what a page holds. */
interface Review {
  id: string;
  by: string;
  text: string;
  likes: number;
}
let reviews: Review[] = [];
const review = (n: number, text = `Review number ${n}`): Review => ({ id: `r-${n}`, by: `reader ${n}`, text, likes: 100 + n });
const file = (...parts: string[]): string => join(copy.root, ...parts);
const run = (...args: string[]) => world.run(args);
const json = async (...args: string[]) => (await world.run([...args, "--json"])).json();
const title = (id: string): string => world.site.books.find((book) => book.id === id)?.title ?? "";
const pages = () => world.fake.sent("reviews-page");
const cursorIn = (out: { help?: string[] }): string => /--after (\S+)`/.exec((out.help ?? []).join("\n"))?.[1] ?? "";

const PLANTED = `
const reviews: Command = {
  spec: {
    path: "books reviews",
    summary: "Read what readers write, newest first",
    flags: [{ name: "all", type: "boolean", desc: "Down to the end" }, { name: "liked", type: "boolean", desc: "Only reviews with more than 105 likes" }, ...pageFlags("4 reviews")],
    examples: [\`\${BIN} books reviews\`, \`\${BIN} books reviews --limit 6\`],
    screen: "list",
  },
  run: async (parsed) => {
    const { limit, after } = pagePaging(parsed);
    const liked = flagBool(parsed, "liked");
    const read = await walkPages(api.site, {
      list: \`reviews\${liked ? " liked" : ""}\`,
      limit,
      after,
      all: flagBool(parsed, "all"),
      ask: async (cursor) => dict(await api.call("reviews-page", { query: { cursor: cursor ?? undefined } })),
      rows: (page) => dicts(page.reviews),
      id: (one) => str(one.id),
      next: (page) => page.next as string | null,
      ...(liked ? { keep: (one: Dict) => num(one.likes) > 105 } : {}),
    });
    return cursorView({
      name: "reviews",
      noun: "review",
      view: view("reviews", "newest first"),
      page: \`\${api.site.origin}/reviews\`,
      tabs: \`all\${liked ? "" : " (this one)"}, liked\${liked ? " (this one)" : ""}: \\\`\${BIN} books reviews --liked\\\`\`,
      open: "nothing: a review has no page of its own",
      rows: read.rows.map((one) => ({ id: str(one.id), text: htmlText(one.text, { origin: api.site.origin }) })),
      after,
      next: read.next,
      moreCommand: \`\${BIN} books reviews\${liked ? " --liked" : ""}\${limit === undefined ? "" : \` --limit \${limit}\`}\`,
      extra: walkNotes(read),
    });
  },
};

const post = defineHandOver({
  spec: {
    path: "books review",
    summary: "Write a review of a book",
    positionals: [{ name: "id", desc: "Book id", required: true }],
    flags: [{ name: "text", type: "string", value: "<text>", desc: "The review", required: true }, { name: "stars", type: "int", value: "<1-5>", desc: "Stars", required: true }, { name: "photo", type: "boolean", desc: "With a photo" }],
    examples: [\`\${BIN} books review b-101 --text "Lovely" --stars 5\`],
  },
  plan: async (parsed) => {
    const id = parsed.positionals[0] as string;
    const book = dict(await api.call("book-get", { path: { id } }));
    if (id === "b-103") return { already: "you have reviewed this book", target: \`book \${id} "\${str(book.title)}"\` };
    return {
      because: "not posted: the shop takes a review from its own page only",
      target: \`book \${id} "\${str(book.title)}"\`,
      about: { text: flagString(parsed, "text"), stars: parsed.flags.stars },
      page: \`\${api.site.origin}/books/\${id}\`,
      steps: ["Click 'Write a review'", "Choose the stars, type the text, press 'Post'"],
      recipe: [
        { open: \`\${api.site.origin}/books/\${id}\` },
        { press: "Write a review", why: "Opens the review form" },
        { fill: "Your review", text: flagString(parsed, "text") as string, within: "[role=dialog]" },
        ...(parsed.flags.photo ? [{ upload: ["/tmp/a.png"], within: "[role=dialog]" }] : []),
        { press: /^Post$/, within: "[role=dialog]", has: flagString(parsed, "text") as string, why: "Posts the review" },
        { gone: "[role=dialog]" },
        { there: "Thank you", has: "review" },
        { ends: "Sending" },
        { link: /\\/reviews\\/\\d+$/, within: "li", has: flagString(parsed, "text") as string },
      ],
      ...(parsed.flags.photo ? { recipeLeaves: "choose the cover" } : {}),
      readBack: \`\${BIN} books reviews\`,
    };
  },
});

const wall = defineHandOver({
  spec: { path: "books wall", kind: "read", summary: "The wall of readers, which the shop shows to a browser only", flags: [{ name: "limit", type: "int", desc: "So many rows" }, { name: "text", type: "boolean", desc: "The text of the page instead" }], examples: [\`\${BIN} books wall\`], screen: "list" },
  plan: async (parsed) => ({
    because: "not read here: the shop shows its wall to a browser only",
    about: { rows: "<id> | name | words | likes" },
    page: \`\${api.site.origin}/wall\`,
    steps: ["Open the page", "Read the rows"],
    recipe: [{ open: \`\${api.site.origin}/wall\` }, parsed.flags.text ? { text: 900 } : { rows: "li", id: /-([0-9a-f]{4,})$/, limit: (parsed.flags.limit as number | undefined) ?? 5, more: /^Show more/, icons: true }],
  }),
});

const feature = defineHandOver({
  spec: { path: "books feature", summary: "Put a book on the start page", positionals: [{ name: "id", desc: "Book id", required: true }], flags: [{ name: "title", type: "string", value: "<text>", desc: "The title there", required: true }], examples: [\`\${BIN} books feature b-101 --title "New"\`] },
  prepares: {
    says: "gives the book the new title and tells the newsletter",
    api,
    plan: async (parsed) => {
      const id = parsed.positionals[0] as string;
      const title = flagString(parsed, "title") as string;
      if (!title) usage("--title cannot be empty");
      return {
        target: \`book \${id}\`,
        steps: [
          { says: "change the title", operation: "book-rename", input: { path: { id }, body: { title } } },
          { says: "tell the newsletter", operation: "newsletter-set", input: { body: { subscribed: "(the id the first step gives)" } }, from: (answers) => ({ body: { subscribed: str(dict(answers[0]).id) } }) },
        ],
      };
    },
  },
  plan: async (parsed, [renamed]) => ({ because: "not on the start page yet: the shop takes that from its own page only", target: \`book \${str(dict(renamed).id)}\`, about: { title: str(dict(renamed).title) }, page: \`\${api.site.origin}/books/\${parsed.positionals[0]}\`, steps: ["Press 'Feature'"], recipe: [{ open: \`\${api.site.origin}/books/\${parsed.positionals[0]}\` }, { press: "Feature", unless: "Featured", why: "Features it" }] }),
});

const relaunch = defineWrite(api, {
  spec: { path: "books relaunch", summary: "Give a book a new title and tell the newsletter", positionals: [{ name: "id", desc: "Book id", required: true }], flags: [{ name: "title", type: "string", value: "<text>", desc: "The new title", required: true }], examples: [\`\${BIN} books relaunch b-101 --title "New"\`] },
  plan: async (parsed) => {
    const id = parsed.positionals[0] as string;
    const title = flagString(parsed, "title") as string;
    return {
      target: \`book \${id}\`,
      effect: \`book \${id} is called '\${title}' and the newsletter knows\`,
      steps: [
        { says: "change the title", operation: "book-rename", input: { path: { id }, body: { title } } },
        { says: "tell the newsletter", operation: "newsletter-set", input: { body: { subscribed: "(the id the first step gives)" } }, from: (answers) => ({ body: { subscribed: str(dict(answers[0]).id) } }) },
      ],
      sets: { title },
      read: async () => ({ title: str(dict(await api.call("book-get", { path: { id } })).title) }),
      done: \`relaunched book \${id}\`,
      check: \`\${BIN} books view \${id}\`,
    };
  },
});

const retitle = defineWrite(api, {
  spec: { path: "books retitle", summary: "Change a title at a site that shows it late", positionals: [{ name: "id", desc: "Book id", required: true }], flags: [{ name: "title", type: "string", value: "<text>", desc: "The new title", required: true }], examples: [\`\${BIN} books retitle b-101 --title "New"\`] },
  plan: async (parsed) => {
    const id = parsed.positionals[0] as string;
    const title = flagString(parsed, "title") as string;
    return { target: \`book \${id}\`, effect: "a new title", operation: "book-rename", input: { path: { id }, body: { title } }, sets: { title }, settle: { reads: 3, pauseMs: 30 }, read: async () => ({ title: str(dict(await api.call("book-get", { path: { id } })).title) }), done: "retitled" };
  },
});

const plain: Command = {
  spec: { path: "books plain", summary: "Send a rename without the session's token, then ask a host the test world lacks", positionals: [{ name: "what", desc: "token or host", required: true }], examples: [\`\${BIN} books plain token\`], screen: { none: "it only tests what is sent" } },
  run: async (parsed) => {
    if (parsed.positionals[0] === "token") return dict(await api.call("book-rename-plain", { path: { id: "b-104" }, body: { title: "x" } }));
    await api.client().openStream("https://elsewhere.example/file.pdf");
    return {};
  },
};

const books: Group = {`;

const FIXTURE = {
  fixture_version: 1,
  id: "reviews-page",
  request: { method: "GET", origin: "https://bookshop.example", path: "/api/reviews", query: { "cursor?": "string" }, discriminator: null, headers: ["accept", "cookie"], effect: "read", body: { kind: "none", shape: null } },
  response: { status: 200, headers: { "content-type": "application/json" }, body_kind: "json", body: { reviews: [{ id: "r-1", by: "a reader", text: "fine", likes: 7 }], next: null }, shape: { reviews: [{ id: "string", by: "string", text: "string", likes: "number" }], next: "string|null" } },
};
const ROWS = `| books-reviews | Read the reviews | Start page, "Readers" | \`bookshop-axi books reviews\` | built: no-live-instance | fixtures: reviews-page; test: "books reviews reads" |
| books-review | Write a review | Book page, "Write a review" | \`bookshop-axi books review <id> --text <text> --stars <n>\` | needs-browser | steps followed: 2026-01-05 |
| books-wall | The wall of readers | "Wall" | \`bookshop-axi books wall\`, \`bookshop-axi books feature <id> --title <text>\` | needs-browser | steps followed: 2026-01-05 |
| books-relaunch | Relaunch a book | Book page | \`bookshop-axi books relaunch <id> --title <text>\`, \`bookshop-axi books retitle <id>\`, \`bookshop-axi books plain <what>\` | built: no-live-instance | never live: it would reach every reader; fixtures: book-rename; test: "books reviews reads" |
`;
const SECTION = `
## books-review: Write a review

where: Book page, "Write a review"
why: The page signs the request with a value its own script computes.
steps:
1. Open the page of the book.
2. Click "Write a review", choose the stars, type the text, press "Post".
inputs: The book, the stars, the text.
verify: \`bookshop-axi books reviews\` shows it.
axi_help: \`bookshop-axi books review\` checks the input and prints the steps with it.

## books-wall: The wall of readers

where: "Wall"
why: The shop answers a program with 403.
steps:
1. Open the page.
2. Read the rows.
inputs: none
verify: the rows are the content.
axi_help: \`bookshop-axi books wall\` prints the steps.
`;

before(async () => {
  copy = copyOf(theProject());
  edit(file(BOOKS, "commands.ts"), (text) =>
    text
      .replace("const books: Group = {", PLANTED)
      .replace("subcommands: { list, view: show, rename, sample },", "subcommands: { list, view: show, rename, sample, reviews, review: post, wall, feature, relaunch, retitle, plain },")
      .replace("  safeFilename,\n", "  safeFilename,\n  cursorView,\n  defineHandOver,\n  htmlText,\n  pageFlags,\n  pagePaging,\n  walkNotes,\n  walkPages,\n"),
  );
  edit(file(BOOKS, "api.ts"), (text) =>
    text.replace(
      "export const operations = {",
      `export const operations = {
  "reviews-page": rest("GET", "/api/reviews", { requires: ["reviews[].id:string"], summary: "the reviews, by pages" }),
  "book-rename-plain": rest("PATCH", "/api/books/{id}", { tokens: false, summary: "change a title the way the old page does, without the token" }),`,
    ),
  );
  writeFileSync(file(BOOKS, "fixtures", "reviews-page.json"), JSON.stringify(FIXTURE));
  const closed = { status: 410, headers: { "content-type": "application/json" }, body_kind: "json", body: { error: { code: "closed", message: "closed for today" } }, shape: { error: { code: "string", message: "string" } } };
  writeFileSync(file(BOOKS, "fixtures", "reviews-closed.json"), JSON.stringify({ ...FIXTURE, id: "reviews-closed", response: closed }));
  edit(file(BOOKS, "parity.md"), (text) => `${text.trimEnd()}\n${ROWS}`);
  edit(file(BOOKS, "needs-browser.md"), (text) => `${text}${SECTION}`);
  edit(file(BOOKS, "books.test.ts"), (text) => `${text}\ntest("books reviews reads", async () => {});\n`);
  edit(file("src", "site.ts"), (text) =>
    text
      // A cookie the session needs that is also where a token comes from.
      .replace('requiredCookies: ["sid"]', 'requiredCookies: ["sid", "csrf"]')
      .replace("  hosts: { files:", '  without: ["auth login", "auth logout"],\n  hosts: { files:')
      .replace('      if (error.code === "not_allowed")', '      if (error.code === "slow_down") return { kind: "rate_limited", message: error.message };\n      if (error.code === "not_allowed")'),
  );
  const built = await runIn(copy, "npm", ["run", "build"]);
  assert.equal(built.code, 0, built.stdout + built.stderr);
  const skills = await runIn(copy, "npm", ["run", "build:skills"]);
  assert.equal(skills.code, 0, skills.stdout + skills.stderr);
  world = await openWorld(copy.root);
  csrf = (await sessionOf(copy.root)).csrf;
  world.fake.handle("reviews-page", (request) => {
    const at = Number.parseInt(String(request.query.cursor ?? "c0").slice(1), 10);
    const next = at + 4 < reviews.length ? `c${at + 4}${cursorTail}` : null;
    return { body: { reviews: reviews.slice(at, at + 4), next } };
  });
  await world.signIn();
});

/** What the shop's cursors end in: some sites pack 600 characters of their own state into one. */
let cursorTail = "";

afterEach(() => {
  cursorTail = "";
  world.fake.restore();
  reviews = Array.from({ length: 10 }, (_, i) => review(10 - i));
  world.fake.clear();
});

after(async () => {
  assert.deepEqual(world.fake.unmatched.map((r) => `${r.method} ${r.path}`), []);
  assert.deepEqual(world.fake.problems, []);
  await world.close();
  dropCopy(copy);
});

test("`<bin> --fresh` is the home view in TOON; only --json makes it JSON", async () => {
  reviews = Array.from({ length: 10 }, (_, i) => review(10 - i));
  const fresh = await run("--fresh");
  assert.equal(fresh.code, 0, fresh.stdout);
  assert.doesNotMatch(fresh.stdout, /^\{/);
  assert.equal((decode(fresh.stdout) as { user: string }).user, "Sample Reader");
  assert.equal((await run("--fresh", "--json")).json().user, "Sample Reader");
});

test("a list over the site's pages: one page, an exact limit, and a cursor that goes on with the very next row", async () => {
  const ids = (out: Record<string, any>): string[] => out.reviews.map((one: { id: string }) => one.id);
  const page = await json("books", "reviews");
  assert.deepEqual(ids(page), ["r-10", "r-9", "r-8", "r-7"]);
  assert.equal(page.showing, "the first 4 rows; this is the top, more below");
  assert.equal(pages().length, 1);

  // Six rows are a page and a half: exactly six are printed, and the rest of the second page is kept.
  const six = await json("books", "reviews", "--limit", "6");
  assert.deepEqual(ids(six), ["r-10", "r-9", "r-8", "r-7", "r-6", "r-5"]);
  const cursor = cursorIn(six);
  assert.match(six.help[0], /^Run `bookshop-axi books reviews --limit 6 --after [0-9a-f]{8}\.k[0-9a-f]{12}-2` for the rows below$/);

  // Meanwhile the shop has two new reviews on top, so its pages are other ones: no row is lost or printed twice.
  reviews = [review(12), review(11), ...reviews];
  world.fake.clear();
  const rest = await json("books", "reviews", "--limit", "6", "--after", cursor);
  assert.deepEqual(ids(rest).slice(0, 2), ["r-4", "r-3"]);
  assert.equal(new Set([...ids(six), ...ids(rest)]).size, ids(six).length + ids(rest).length);
  assert.match(rest.first_rows, /^the rest of the page the site sent at .* UTC, as it was then$/);
  assert.ok(ids(rest).includes("r-1"));

  const all = await json("books", "reviews", "--all");
  assert.equal(all.reviews.length, 12);
  assert.equal(all.showing, "all 12 rows: this is the whole list");
});

test("a long cursor of the site is kept on disk: `--after` is a short name for it, and the site gets its own cursor back", async () => {
  cursorTail = `-${"state".repeat(100)}`;
  const page = await json("books", "reviews");
  assert.match(page.help[0], /--after [0-9a-f]{8}\.k[0-9a-f]{12}-0` for the rows below$/);
  const below = await json("books", "reviews", "--after", cursorIn(page));
  assert.deepEqual(below.reviews.map((one: { id: string }) => one.id), ["r-6", "r-5", "r-4", "r-3"]);
  assert.equal(pages().at(-1)?.query.cursor, `c4${cursorTail}`);
  // Nothing of the page below was read before, so there is no age to tell.
  assert.equal(below.first_rows, undefined);
  assert.equal((await run("books", "reviews", "--after", cursorIn(page).replace(/k\w{12}/, "k000000000000"))).code, 2);
});

test("a cursor that was not printed for this list is refused before anything is sent", async () => {
  const cursor = cursorIn(await json("books", "reviews"));
  world.fake.clear();
  for (const args of [["--after", "c4"], ["--after", `${cursor}0`], ["--liked", "--after", cursor], ["--after", ""]]) {
    const refused = await run("books", "reviews", ...args);
    assert.equal(refused.code, 2, refused.stdout);
    assert.match(refused.stdout, /this value of --after was not printed for this list/);
  }
  assert.equal(world.fake.requests.length, 0);
});

test("rows that do not belong are counted, and the site's error after some rows ends the list with a cursor instead of losing them", async () => {
  const liked = await json("books", "reviews", "--liked", "--all");
  assert.equal(liked.reviews.length, 5);
  assert.equal(liked.left_out, 5);

  world.fake.handle("reviews-page", (request) => (request.query.cursor === "c4" && reviews.length === 9 ? { status: 400, body: { error: { code: "tired", message: "come back later" } }, unchecked: true } : undefined));
  reviews = reviews.slice(0, 9);
  const stopped = await json("books", "reviews", "--all");
  assert.equal(stopped.reviews.length, 4);
  assert.match(stopped.stopped_early, /come back later/);
  assert.match(cursorIn(stopped), /\.pc4$/);
});

test("a limit told with HTTP 200 waits and asks again, for a read only", async () => {
  const slow = { status: 200, body: { error: { code: "slow_down", message: "too fast, please wait a second" } } };
  world.fake.override("reviews-page", slow, 1);
  const read = await json("books", "reviews");
  assert.equal(read.reviews.length, 4);
  assert.equal(pages().length, 2);

  world.fake.override("book-rename", slow, 1);
  const write = await run("books", "rename", "b-105", "--title", "Never");
  assert.equal(write.code, 1);
  assert.match(write.stdout, /code: RATE_LIMITED/);
  assert.equal(world.fake.sent("book-rename").length, 1);
});

test("HTML is printed as the page shows it: tables, nested lists, code, entities, links, images", async () => {
  reviews = [
    review(
      1,
      '<h2>Ne g&uuml;zel</h2><p>1 &lt; 2 &amp; x<sup>2</sup>, see <a href="/books/b-101">the book</a>.</p><table><tr><th>Year</th><th>Copies</th></tr><tr><td rowspan="2">2001</td><td>5|6</td></tr><tr><td>7</td></tr></table><ul><li>one<ol><li>deep</li></ol></li><li>two</li></ul><pre>if (a &lt; b) {\n  go();\n}</pre><p>Use <code>a*b</code> <img src="//img.example/x.png" alt="a map"></p><script>never()</script>',
    ),
  ];
  const text = (await json("books", "reviews")).reviews[0].text as string;
  assert.equal(
    text,
    [
      "## Ne güzel",
      "1 < 2 & x^2, see the book (https://bookshop.example/books/b-101).",
      "| Year | Copies |\n| --- | --- |\n| 2001 | 5\\|6 |\n|  | 7 |",
      "- one\n  1. deep\n- two",
      "```\nif (a < b) {\n  go();\n}\n```",
      "Use `a*b` [image: a map, https://img.example/x.png]",
    ].join("\n\n"),
  );
});

test("a command that hands over checks the input, names the page and the steps, and ends with NEEDS_BROWSER", async () => {
  const out = await run("books", "review", "b-102", "--text", "Lovely", "--stars", "5");
  assert.equal(out.code, 1);
  const parsed = decode(out.stdout) as Record<string, unknown>;
  assert.equal(parsed.code, "NEEDS_BROWSER");
  assert.equal(parsed.outcome, "needs-browser");
  assert.equal(parsed.retry, "no: do the steps in a browser");
  assert.equal(parsed.target, `book b-102 "${title("b-102")}"`);
  assert.equal(parsed.text, "Lovely");
  assert.equal(parsed.page, "https://bookshop.example/books/b-102");
  assert.equal((parsed.steps as string[]).length, 2);
  assert.equal(parsed.read_back, "bookshop-axi books reviews");
  // The steps as one call for a browser tool: nothing to look at in between, and every script is one that parses.
  const batch = parsed.batch as Array<{ name: string; input: { url?: string; text?: string; action?: string; action_summary?: string } }>;
  assert.deepEqual(batch.map((call) => call.name), ["navigate", "javascript_tool"], "all steps of one page are one call");
  assert.equal(batch[0]?.input.url, "https://bookshop.example/books/b-102");
  const AsyncFunction = Object.getPrototypeOf(async () => {}).constructor as new (body: string) => unknown;
  for (const call of batch.filter((one) => one.name === "javascript_tool")) assert.doesNotThrow(() => new AsyncFunction(call.input.text as string), call.input.text);
  // The agent has to write every character of it again: that is what a hand-over costs. (400 of them are for
  // editors like Slate and Lexical, 70 keep a wrapper with a role from being taken for a control.)
  assert.ok((batch[1]?.input.text ?? "").length < 2250, `${batch[1]?.input.text?.length} characters`);
  assert.match((parsed.help as string[])[0] ?? "", /ONE browser_batch call/);
  assert.doesNotMatch(String(parsed.help), /NOT done after/);

  const photo = await json("books", "review", "b-102", "--text", "It's \"so\" good\nreally", "--stars", "5", "--photo");
  assert.deepEqual(photo.then_upload.paths, ["/tmp/a.png"]);
  assert.equal(photo.batch.at(-1).name, "find");
  assert.equal(photo.batch_2.length, 1);
  const script = await json("books", "review", "b-102", "--text", "Lovely", "--stars", "5", "--script");
  assert.equal(script.batch, undefined);
  const path = /^chrome-devtools-axi run < (.+)$/.exec(script.script)?.[1] as string;
  assert.doesNotThrow(() => new AsyncFunction(readFileSync(path, "utf8")));
  assert.equal(world.fake.requests.filter((r) => r.method !== "GET").length, 0);
  const already = await json("books", "review", "b-103", "--text", "x", "--stars", "1");
  assert.equal(already.outcome, "no-op");
  assert.equal((await run("books", "review", "b-999", "--text", "x", "--stars", "1")).code, 1);

  // A required flag that is absent: a usage error that names it, before anything is sent.
  world.fake.clear();
  const absent = await run("books", "review", "b-102", "--text", "x");
  assert.equal(absent.code, 2);
  assert.match(absent.stdout, /`books review` needs --stars <1-5>/);
  assert.match(absent.stdout, /usage: bookshop-axi books review <id> --text <text> --stars <1-5>/);
  assert.equal(world.fake.requests.length, 0);
});

/** A page like the shop's: the form opens late, the button listens later than it is drawn, a sent review shows "Sending" first. */
const SHOP = (script: string, older: string): string => `<!doctype html><meta charset="utf-8"><body>
<ul id="list"><li>Older words <a href="/reviews/7">7</a></li><li>${older} <a href="/reviews/6">6</a></li></ul><button id="write">Write a review</button><pre id="out"></pre>
<script>
const at = (ms, does) => setTimeout(does, ms), list = document.getElementById("list");
at(200, () => { document.activeElement.blur(); document.getElementById("write").onclick = () => at(150, open); });
function open() {
  const form = document.createElement("div");
  form.setAttribute("role", "dialog");
  form.innerHTML = '<input type="file"><textarea aria-label="Your review"></textarea><button disabled>Post</button>';
  document.body.append(form);
  const [box, post] = [form.querySelector("textarea"), form.querySelector("button")];
  box.oninput = () => at(100, () => { post.disabled = !box.value; });
  post.onclick = () => {
    form.remove();
    const row = document.createElement("li");
    row.innerHTML = "<span></span> <i>Sending</i>";
    row.firstChild.textContent = box.value;
    list.prepend(row);
    at(200, () => { row.querySelector("i").outerHTML = '<a href="/reviews/8">8</a>'; list.insertAdjacentHTML("beforebegin", '<a role="status">Thank you</a> for the review'); });
  };
}
(async () => { try { return ${script.replace(/<\//g, "<\\/")} } catch (error) { return "stopped: " + error.message } })().then((said) => { document.getElementById("out").textContent = [].concat(said).join("\\n"); });
</script>`;
const CHROME = ["/usr/bin/google-chrome", "/usr/bin/chromium", "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"].find((path) => existsSync(path));

test("the batch of a hand-over does its steps in a real browser, and stops before the last button when one does not fit", { skip: CHROME ? false : "no Chrome on this machine", timeout: 120_000 }, async () => {
  // An older review with the same words, and an emoji where the last 40 characters begin.
  const text = `It's "so" good\nreally: C('x') $0 😀${"b".repeat(39)}`;
  const batch = (await json("books", "review", "b-102", "--text", text, "--stars", "5")).batch as Array<{ input: { text: string } }>;
  const dir = mkdtempSync(join(tmpdir(), "site-kit-e2e-batch-"));
  const inBrowser = (script: string): string => {
    writeFileSync(join(dir, "shop.html"), SHOP(script, `${text}!`));
    return execFileSync(CHROME as string, ["--headless=new", "--disable-gpu", `--user-data-dir=${join(dir, "profile")}`, "--virtual-time-budget=40000", "--dump-dom", `file://${join(dir, "shop.html")}`], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] });
  };
  try {
    const script = batch[1]?.input.text as string;
    const done = inBrowser(script);
    assert.match(done, /<pre id="out">made: file:\/\/\/reviews\/8<\/pre>/);
    assert.equal(done.split(`<li><span>${text}</span>`).length, 2, "sent once, letter for letter");
    const stopped = inBrowser(script.replace("Post$/", "Send$/"));
    assert.match(stopped, /<pre id="out">stopped: no \/\^Send\$\/ \| /);
    assert.match(stopped, /<ul id="list"><li>Older words/, "nothing was sent");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("a hand-over that reads: the last answer of the batch is the content, scrolled and clicked together from a real page", { skip: CHROME ? false : "no Chrome on this machine", timeout: 120_000 }, async () => {
  const out = await json("books", "wall", "--limit", "5");
  assert.equal(out.code, "NEEDS_BROWSER");
  assert.match(out.help[0], /Its last answer IS the content/);
  assert.deepEqual(out.batch.map((call: { name: string }) => call.name), ["navigate", "javascript_tool"]);
  const script = out.batch[1].input.text as string;
  // 120 of them tell a page that does not exist from a list, 50 say in the last line how much was read.
  assert.ok(script.length < 1100, `${script.length} characters`);
  const text = await json("books", "wall", "--text");
  assert.deepEqual(text.batch.map((call: { name: string }) => call.name), ["navigate", "javascript_tool"]);
  assert.match(text.batch[1].input.text, /return t\.slice\(0,900\)\.split/);
  assert.match(readFileSync(/< (.+)$/.exec((await json("books", "wall", "--text", "--script")).script)?.[1] as string, "utf8"), /return t\.slice\(0,900\)\.split/);
  // The help and the skills tell a list that is read from a change that is made.
  assert.match((await run("books", "wall", "--help")).stdout, /the last answer of the batch is the content/);
  assert.match(readFileSync(file("skills", "bookshop-axi", "SKILL.md"), "utf8"), /the last answer of the batch IS the content/);

  // Two rows at a time: the next ones come by the button; a row without an address is an advertisement; one number has a name of its own.
  const page = (rows: number, wanted: string): string => `<!doctype html><meta charset="utf-8"><body><ul></ul><button>Show more</button><pre id="out"></pre><script>
const list = document.querySelector("ul"); let n = 0;
const add = () => { for (let i = 0; i < 2 && n < ${rows}; i++) { n++; list.insertAdjacentHTML("beforeend", "<li><a href='/wall/reader-abc" + n + "?from=list'>Reader " + n + "</a><p>·</p><p>Words  " + n + "</p><span><svg><desc>likes</desc></svg><b style='display:none'>" + n + "0</b></span></li>" + (n === 1 ? "<li>Advertisement</li>" : "")); } };
setTimeout(add, 300); document.querySelector("button").onclick = () => setTimeout(add, 100);
(async () => { try { return ${wanted.replace(/<\//g, "<\\/")} } catch (error) { return "stopped: " + error.message } })().then((said) => { document.getElementById("out").textContent = [].concat(said).join("\\n"); });
</script>`;
  const dir = mkdtempSync(join(tmpdir(), "site-kit-e2e-wall-"));
  const read = (rows: number): string => {
    writeFileSync(join(dir, "wall.html"), page(rows, script));
    const dom = execFileSync(CHROME as string, ["--headless=new", "--disable-gpu", `--user-data-dir=${join(dir, "profile")}`, "--virtual-time-budget=40000", "--dump-dom", `file://${join(dir, "wall.html")}`], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] });
    return /<pre id="out">([^<]*)<\/pre>/.exec(dom)?.[1] ?? "nothing";
  };
  try {
    const row = (n: number): string => `abc${n} | Reader ${n} | Words ${n} | likes ${n}0`;
    assert.equal(read(20), `${[1, 2, 3, 4, 5].map(row).join("\n")}\n-- 5 rows, there may be more`, "no more than asked, in the order of the page");
    assert.equal(read(3), `${[1, 2, 3].map(row).join("\n")}\n-- 3 rows, no more came`, "the end of a short list");
    assert.match(read(0), /^0 rows \| Show more/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("a needs-browser row may name a command that hands over; coverage counts followed steps apart; the skill lists such commands apart", async () => {
  const parity = await siteKit(copy, ["verify-parity"]);
  assert.equal(parity.code, 0, parity.stdout);
  assert.match(parity.stdout, /3 needs-browser with the steps of 2 followed live/);
  assert.equal((await siteKit(copy, ["verify-skill"])).code, 0);

  const coverage = (await run("coverage", "--json")).json();
  const row = coverage.needs_browser.find((one: { id: string }) => one.id === "books-review");
  assert.equal(row.steps_followed, "2026-01-05");
  assert.equal(row.command, "bookshop-axi books review <id> --text <text> --stars <n>");
  assert.match(coverage.counts.find((one: { status: string }) => one.status === "needs-browser").means, /those of 2 were followed on the live site, 1 are written only/);

  const skill = readFileSync(file("skills", "bookshop-axi", "SKILL.md"), "utf8");
  const section = (heading: string): string => skill.split(`\n## ${heading}\n`)[1]?.split("\n## ")[0] ?? "";
  assert.match(section("Commands that hand over to a browser"), /`bookshop-axi books review <id> --text <text> --stars <1-5> \[--photo\]`/);
  assert.match(section("Commands that hand over to a browser"), /ONE `browser_batch` call/);
  assert.doesNotMatch(section("Commands that change state"), /books review </);
  assert.match(section("Commands that change state"), /`bookshop-axi api` has no `--diff`/);
  assert.match(section("Errors"), /`NEEDS_BROWSER`/);
  assert.doesNotMatch(skill, /auth login|auth logout/);

  // The wrong ways round: a covered row with it, an ordinary command in a needs-browser row, a day that does not exist.
  const PARITY = file(BOOKS, "parity.md");
  const good = readFileSync(PARITY, "utf8");
  writeFileSync(PARITY, good.replace("| needs-browser | steps followed: 2026-01-05 |", '| built: no-live-instance | fixtures: book-get; test: "books reviews reads" |'));
  assert.match(problemsOf(await siteKit(copy, ["verify-parity"])), /its command only hands over to a browser \(books review\): the status is `needs-browser`/);
  writeFileSync(PARITY, good.replace("steps followed: 2026-01-05", "steps followed: 2026-02-31"));
  assert.match(problemsOf(await siteKit(copy, ["verify-parity"])), /"steps followed: 2026-02-31" is not a date/);
  writeFileSync(PARITY, good.replace("`bookshop-axi books review <id> --text <text> --stars <n>`", "`bookshop-axi books review <id>`, `bookshop-axi books view <id>`"));
  assert.match(problemsOf(await siteKit(copy, ["verify-parity"])), /only a command made with `defineHandOver` may stand here/);
  writeFileSync(PARITY, good);
  assert.match(problemsOf(await siteKit(copy, ["live-check", "books-review", "--", "bookshop-axi", "books", "review", "b-101"])), /hands over to a browser, so a run of it compares nothing/);
});

test("a change of two requests: the dry run shows both, and a failure in between says what is done and what is not", async () => {
  const dry = await json("books", "relaunch", "b-110", "--title", "Dawn", "--dry-run");
  assert.deepEqual(dry.would_send.map((one: { step: string; request: string }) => [one.step, one.request]), [["1. change the title", "PATCH /api/books/b-110"], ["2. tell the newsletter", "POST /account/newsletter"]]);
  assert.equal(dry.would_send[1].body.subscribed, "(the id the first step gives)");
  assert.equal(world.fake.requests.length, 0);

  const done = await json("books", "relaunch", "b-110", "--title", "Dawn");
  assert.equal(done.outcome, "applied");
  assert.equal((world.fake.sent("newsletter-set")[0]?.body as { subscribed: string }).subscribed, "b-110", "the second request was not made from the first answer");

  world.fake.override("newsletter-set", { status: 422, body: { error: { code: "closed", message: "the newsletter is closed today" } } }, 1);
  const half = await run("books", "relaunch", "b-111", "--title", "Dusk");
  assert.equal(half.code, 1);
  const error = decode(half.stdout) as Record<string, unknown>;
  assert.match(String(error.error), /^1 of 2 steps were done, then 'tell the newsletter' failed: .*the newsletter is closed today/);
  assert.equal(error.code, "BOOKSHOP_ERROR");
  assert.equal(error.outcome, "partial");
  assert.equal(error.retry, "no: look first");
  assert.deepEqual([error.done, error.not_done, error.now], [["change the title"], ["tell the newsletter"], { title: "Dusk" }]);

  // The second step met a check against automation: the first one is done all the same.
  world.fake.override("newsletter-set", { status: 403, headers: { "content-type": "text/html" }, body: "<html><title>Just a moment...</title></html>" }, 1);
  const stopped = await run("books", "relaunch", "b-111", "--title", "Night");
  assert.match(stopped.stdout, /code: BLOCKED[\s\S]*retry: "no: open the page in a browser"/);
  assert.match(stopped.stdout, /outcome: partial/);
  assert.doesNotMatch(stopped.stdout, /Nothing was changed/);

  // The first step refused: nothing was done, and it is an ordinary refusal.
  world.fake.override("book-rename", { status: 403, body: { error: { code: "not_allowed", message: "no" } } }, 1);
  const refused = await run("books", "relaunch", "b-112", "--title", "Dusk");
  assert.match(refused.stdout, /code: FORBIDDEN/);
  assert.match(refused.stdout, /failed_step: "1 of 2: change the title"/);
  assert.doesNotMatch(refused.stdout, /partial/);

  // The answer to the first of two is lost: it may be done, the second is not.
  world.fake.cut("book-rename", 3, 1);
  const lost = decode((await run("books", "relaunch", "b-113", "--title", "Noon")).stdout) as Record<string, unknown>;
  assert.equal(lost.outcome, "unknown");
  assert.match(String((lost.not_done as string[])[0]), /its answer was lost: it may be done/);
  assert.deepEqual(lost.now, { title: "Noon" });
});

test("a hand-over that does something itself first: a dry run shows those requests, a run sends them and gives their answers to the plan, and the skill says so", async () => {
  const dry = await json("books", "feature", "b-116", "--title", "Front", "--dry-run");
  assert.equal(dry.dry_run, "nothing was sent");
  assert.equal(dry.target, "book b-116");
  assert.equal(dry.effect, "it gives the book the new title and tells the newsletter, then prints the steps for a browser");
  assert.deepEqual(dry.would_send.map((one: { step: string; request: string }) => [one.step, one.request]), [["1. change the title", "PATCH /api/books/b-116"], ["2. tell the newsletter", "POST /account/newsletter"]]);
  assert.equal((await run("books", "feature", "b-116", "--title", "")).code, 2, "the input is checked first");
  assert.equal(world.fake.requests.length, 0);

  const out = await json("books", "feature", "b-116", "--title", "Front");
  assert.equal(out.code, "NEEDS_BROWSER");
  assert.deepEqual([out.prepared, out.target, out.title], ["gives the book the new title and tells the newsletter", "book b-116", "Front"]);
  assert.equal(title("b-116"), "Front");
  assert.equal((world.fake.sent("newsletter-set")[0]?.body as { subscribed: string }).subscribed, "b-116");
  assert.equal(out.batch.length, 2);

  world.fake.override("newsletter-set", { status: 422, body: { error: { code: "closed", message: "the newsletter is closed today" } } }, 1);
  const half = await json("books", "feature", "b-117", "--title", "Half");
  assert.equal(half.outcome, "partial");
  assert.deepEqual([half.done, half.not_done, half.batch], [["change the title"], ["tell the newsletter"], undefined]);

  const help = (await run("books", "feature", "--help")).stdout;
  assert.match(help, /--dry-run/);
  assert.match(help, /Changes state: it gives the book the new title/);
  assert.doesNotMatch(help, /Changes nothing/);
  assert.match((await run("books", "review", "--help")).stdout, /Changes nothing: it checks the input/);
  const skill = readFileSync(file("skills", "bookshop-axi", "SKILL.md"), "utf8");
  assert.match(skill, /They change nothing, except: `bookshop-axi books feature` gives the book the new title and tells the newsletter\. Those change state before they hand over, .*`--dry-run` prints that request/);
  assert.doesNotMatch(skill, /checks the input, changes nothing/);
  assert.match(skill, /`NEEDS_BROWSER` \| .*at most what `prepared` names was done/);
});

test("a site that shows a change late is read again after a pause, a few times at most", async () => {
  let late = 2;
  const old = title("b-114");
  world.fake.handle("book-get", (request) => {
    const book = world.site.books.find((one) => one.id === "b-114");
    return request.path.endsWith("b-114") && book && late-- > 0 ? { body: { ...book, title: old } } : undefined;
  });
  const settled = await json("books", "retitle", "b-114", "--title", "Late");
  assert.equal(settled.outcome, "applied");
  assert.equal(world.fake.sent("book-get").length, 3);
  late = 99;
  world.fake.clear();
  const never = await json("books", "retitle", "b-114", "--title", "Later");
  assert.equal(never.outcome, "unknown");
  assert.equal(world.fake.sent("book-get").length, 3);
  assert.equal(world.fake.sent("book-rename").length, 1);
  late = 0;
});

test("a request names the tool, `tokens: false` sends no token, and a test never reaches a real host", async () => {
  await run("books", "rename", "b-115", "--title", "With");
  const sent = world.fake.sent("book-rename")[0];
  assert.equal(sent?.headers["x-csrf-token"], csrf);
  assert.match(sent?.headers["user-agent"] ?? "", /^bookshop-axi\/\d+\.\d+\.\d+$/);
  world.fake.clear();
  assert.match((await run("books", "plain", "token")).stdout, /code: FORBIDDEN/);
  assert.equal(world.fake.sent("book-rename")[0]?.headers["x-csrf-token"], undefined);

  const host = await run("books", "plain", "host");
  assert.equal(host.code, 1);
  assert.match(host.stdout, /elsewhere\.example was not asked: this run works on a test address/);
});

test("commands of the kit can be left out: no sign-in, no sign-out, in help and errors neither", async () => {
  const help = await run("auth", "--help");
  assert.deepEqual(Object.keys((decode(help.stdout) as { subcommands: object }).subcommands), ["auth status", "auth import"]);
  assert.equal((await run("auth", "logout")).code, 2);
  assert.doesNotMatch((await run("--help")).stdout, /sign in|sign out/);
});

test("site-kit words lists the words of the raw answers that the output lacks; it stores nothing", async () => {
  reviews = [review(1, "<p>An un<b>usual</b> ending &amp; a map</p><script>hidden words</script>"), review(2, "Plain words")];
  const words = await runIn(copy, process.execPath, [file("node_modules", "axi-site-kit", "dist", "bin", "site-kit.js"), "words", "books-reviews", "--", "bookshop-axi", "books", "reviews"], world.env);
  assert.equal(words.code, 0, words.stdout + words.stderr);
  const out = decode(words.stdout) as { words: string; lost: Array<{ field: string; missing: string; words: string }> };
  // `by` is not printed by the command: its words are missing. `text` is, tags and entities read.
  assert.deepEqual(out.lost.map((one) => one.field), ["reviews-page reviews[].by"]);
  assert.match(out.lost[0]?.words ?? "", /reader/);
  assert.match(out.words, /^1 of \d+ words of 2 text fields are not in the output$/);
  assert.equal(existsSync(file("docs", "live-checks", "books-reviews.json")), false);

  const write = await siteKit(copy, ["words", "book-rename", "--", "bookshop-axi", "books", "rename", "b-101", "--title", "x"]);
  assert.match(problemsOf(write), /is no command that reads/);
});

test("a row that says `never live` is not run live, unless forced", async () => {
  const refused = await siteKit(copy, ["live-check", "books-relaunch", "--", "bookshop-axi", "books", "relaunch", "--help"]);
  assert.equal(refused.code, 1);
  assert.match(problemsOf(refused), /row "books-relaunch" says `never live: it would reach every reader`, so nothing was run/);
  assert.equal(existsSync(file("docs", "live-checks", "books-relaunch.json")), false);
  const forced = await siteKit(copy, ["live-check", "books-relaunch", "--force", "--", "bookshop-axi", "books", "relaunch", "--help"]);
  assert.equal(forced.code, 0, forced.stdout);
});

test("verify-fixtures finds two equal numbers in one item, and --fix makes them different", async () => {
  assert.equal((await siteKit(copy, ["verify-fixtures"])).code, 0);
  const path = file(BOOKS, "fixtures", "reviews-page.json");
  const body = { reviews: [{ id: "r-1", by: "a reader", text: "fine", likes: 7, reposts: 7, author_id: 7, zero: 0, none: 0 }], next: null };
  writeFileSync(path, JSON.stringify({ ...FIXTURE, response: { ...FIXTURE.response, body, shape: { reviews: [{ id: "string", by: "string", text: "string", likes: "number", reposts: "number", author_id: "number", zero: "number", none: "number" }], next: "string|null" } } }));
  const found = await siteKit(copy, ["verify-fixtures"]);
  assert.equal(found.code, 1);
  assert.match(problemsOf(found), /reviews-page\.json: reviews\[\]: likes and reposts are both 7$/);
  assert.equal((await siteKit(copy, ["verify-fixtures", "--fix"])).code, 0);
  const item = JSON.parse(readFileSync(path, "utf8")).response.body.reviews[0];
  assert.deepEqual([item.likes, item.reposts, item.author_id, item.zero], [7, 8, 7, 0]);
  assert.equal((await siteKit(copy, ["verify-fixtures"])).code, 0);
  writeFileSync(path, JSON.stringify(FIXTURE));
});

test("fake.restore() keeps a standing choice of an answer and drops a counted one", async () => {
  world.fake.select("reviews-closed", 5);
  assert.equal((await run("books", "reviews")).code, 1);
  world.fake.restore();
  assert.equal((await run("books", "reviews")).code, 0);
  world.fake.select("reviews-closed", Number.POSITIVE_INFINITY);
  world.fake.restore();
  assert.match((await run("books", "reviews")).stdout, /closed for today/);
  world.fake.select("reviews-closed", 0);
});

test("verify-skill fails when a fact of the maintain skill relies on an operation or a file that is not there", async () => {
  edit(file("src", "skill.ts"), (text) => text.replace("reliesOn: \"`signedOut` in `src/site.ts`\"", 'reliesOn: "book-gone" }, { fact: "Another", reliesOn: "`src/gone.ts`"'));
  const wrong = problemsOf(await siteKit(copy, ["verify-skill"]));
  assert.match(wrong, /relies on "book-gone", which is no operation and no feature row of the tool/);
  assert.match(wrong, /relies on `src\/gone\.ts`, which does not exist/);
});

test("one allowlist entry of the site excuses a header the page adds to every request; a group's file cannot", { timeout: 240_000 }, async () => {
  const other = copyOf(theProject());
  const at = (...parts: string[]): string => join(other.root, ...parts);
  try {
    for (const name of readdirSync(at(BOOKS, "fixtures"))) edit(at(BOOKS, "fixtures", name), (text) => text.replace(/"headers": \[\n/, '"headers": [\n      "x-page-build",\n'));
    const check = () => runIn(other, "npm", ["run", "test:group", "--", "books"]);
    const without = await check();
    assert.equal(without.code, 1);
    assert.match(without.stdout, /x-page-build/);
    const entry = (fixture: string) => JSON.stringify({ allow: [{ fixture, key: "header.x-page-build", kind: "missing", reason: "the page names its build, the site ignores it" }] });
    writeFileSync(at(BOOKS, "params-allowlist.json"), entry("*"));
    assert.match((await check()).stdout, /speaks for the whole site, so it stands under/);
    rmSync(at(BOOKS, "params-allowlist.json"));
    writeFileSync(at("contract", "params-allowlist.json"), entry("*"));
    const excused = await check();
    assert.equal(excused.code, 0, excused.stdout);
  } finally {
    dropCopy(other);
  }
});
