import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { BOOKS, copyOf, dropCopy, edit, openWorld, problemsOf, runIn, siteKit, theProject, type Project, type TestWorld } from "./support.ts";

/**
 * Data inside the HTML of a page, as an operation of its own. A copy of the project gets what a
 * builder would add for a page that ships its data inline: a page fixture (the form
 * `recon fixture --page` writes), a `pageData` operation that names three spots (a script
 * variable, a JSON script element at a path, an attribute of an element), a command, a test and
 * a parity row. Everything after that is what the kit does with it.
 */
let copy: Project;
let world: TestWorld;
const run = (...args: string[]) => world.run(args);
const drift = (): string[] => (existsSync(join(world.state, "drift")) ? readdirSync(join(world.state, "drift")).sort() : []);
const FIXTURE = (): string => join(copy.root, BOOKS, "fixtures", "page-shelf.json");

/** A shelf page as the site sends it: the three assignment forms the reader has to find, with markup around them. */
const pageOf = (shelf: unknown, books: unknown, page: unknown): string =>
  [
    "<!doctype html><html><head><title>Shelf</title>",
    '<script src="/assets/app.js"></script>',
    `<script>window.dataLayer = window.dataLayer || []; var SHELF = ${JSON.stringify(shelf)}; var LATER = 1;</script>`,
    "</head><body>",
    `<div id="banner" data-page="{&quot;stock&quot;:{}}"></div>`,
    `<div id="app" class="root" data-page="${JSON.stringify(page).replace(/&/g, "&amp;").replace(/"/g, "&quot;")}"></div>`,
    `<script id="__DATA__" type="application/json">${JSON.stringify({ props: { books, theme: "light" } }).replace(/</g, "\\u003c")}</script>`,
    "</body></html>",
  ].join("\n");

const SHELF = { id: "s-1", name: "Fiction <new>" };
const SHELF_BOOKS = [
  { id: "b-101", title: "The Glass Orchard" },
  { id: "b-103", title: 'Salt "and" Letters' },
];
// Keyed by book number: the keys are data, so the shape is a map.
const PAGE = { stock: { "101": 4, "103": 0 }, owner: "Sample Reader" };

const fixture = (body: string, data: unknown[]): string =>
  `${JSON.stringify(
    {
      fixture_version: 1,
      id: "page-shelf",
      feature: "Shelf page: the shelf, its books and the stock are inline data of the document",
      captured_at: "2026-01-05T10:00:00Z",
      request: { method: "GET", origin: "https://bookshop.example", path: "/shelves/{id}", query: {}, discriminator: null, headers: ["accept", "cookie"], effect: "read", body: { kind: "none", shape: null } },
      response: { status: 200, headers: { "content-type": "text/html; charset=utf-8" }, body_kind: "text", body, shape: null, page: { data } },
    },
    null,
    2,
  )}\n`;

const SPOTS = [
  { from: { variable: "SHELF" }, shape: { id: "string", name: "string" } },
  // Recorded at `props`; the operation reads `props.books`, one step further in.
  { from: { script: "__DATA__" }, at: "props", shape: { books: [{ id: "string", title: "string" }], theme: "string" } },
  // A writer that listed the ids it saw as fields: the kit reads such an object as a map.
  { from: { attribute: "data-page", element: "app" }, shape: { stock: { "101": "number", "103": "number" }, owner: "string" } },
];

const OPERATION = `  "shelf-page": pageData("/shelves/{id}", {
    data: { shelf: { variable: "SHELF" }, books: { script: "__DATA__", at: "props.books" }, stock: { attribute: "data-page", element: "app", at: "stock" } },
    requires: ["shelf.name:string", "books[].title:string", "stock.*:number"],
    summary: "a shelf's page: the shelf, its books and how many copies of each are in stock",
  }),
`;

const COMMAND = `const shelf: Command = {
  spec: { path: "books shelf", summary: "Show one shelf with its books and their stock", positionals: [{ name: "id", desc: "Shelf id", required: true }], examples: [\`\${BIN} books shelf s-1\`], screen: "list" },
  run: async (parsed) => {
    const data = dict(await api.call("shelf-page", { path: { id: parsed.positionals[0] as string } }));
    const stock = dict(data.stock);
    return { view: view(\`shelf \${str(dict(data.shelf).id)}\`), page: \`\${api.site.origin}/shelves/s-1\`, open: \`\${BIN} books view <id>\`, as_of: asOf(), shelf: str(dict(data.shelf).name), books: dicts(data.books).map((book) => ({ id: str(book.id), title: str(book.title), copies: num(stock[str(book.id).slice(2)]) })) };
  },
};

`;

before(async () => {
  copy = copyOf(theProject());
  writeFileSync(FIXTURE(), fixture(pageOf(SHELF, SHELF_BOOKS, PAGE), SPOTS));
  edit(join(copy.root, BOOKS, "api.ts"), (text) => text.replace("import { defineApi, ", "import { defineApi, pageData, ").replace("export const operations = {\n", `export const operations = {\n${OPERATION}`));
  edit(join(copy.root, BOOKS, "commands.ts"), (text) => text.replace("import {\n  count,", "import {\n  asOf,\n  count,").replace("const books: Group = {", `${COMMAND}const books: Group = {`).replace("subcommands: { list, view: show, rename, sample }", "subcommands: { list, view: show, rename, sample, shelf }"));
  edit(join(copy.root, BOOKS, "books.test.ts"), (text) => `${text}\ntest("books shelf reads the data inside the shelf page", async () => {\n  const result = await world.run(["books", "shelf", "s-1"]);\n  assert.equal(result.code, 0, result.stdout);\n  assert.match(result.stdout, /shelf: Fiction/);\n});\n`);
  edit(join(copy.root, BOOKS, "parity.md"), (text) =>
    text.replace(
      "| book-stock |",
      '| shelf-view | Look at one shelf | Shelf page | `bookshop-axi books shelf <id>` | built: no-live-instance: the scaffold\'s bookshop is invented | fixtures: page-shelf; test: "books shelf reads the data inside the shelf page" |\n| book-stock |',
    ),
  );
  const built = await runIn(copy, "npm", ["run", "build"]);
  assert.equal(built.code, 0, built.stdout + built.stderr);
  world = await openWorld(copy.root);
  await world.signIn();
});

after(async () => {
  assert.deepEqual(world.fake.unmatched.map((r) => `${r.method} ${r.path}`), []);
  assert.deepEqual(world.fake.problems, []);
  await world.close();
  dropCopy(copy);
});

test("a page-data operation answers with its spots by name: a script variable, a JSON script at a path, an attribute of one element", async () => {
  const result = await run("books", "shelf", "s-1", "--json");
  assert.equal(result.code, 0, result.stdout);
  assert.deepEqual(result.json().books, [
    { id: "b-101", title: "The Glass Orchard", copies: 4 },
    { id: "b-103", title: 'Salt "and" Letters', copies: 0 },
  ]);
  // Text that HTML escapes inside a script or an attribute arrives as the text it stands for.
  assert.equal(result.json().shelf, "Fiction <new>");
  assert.equal(world.fake.sent("page-shelf").length, 1);
  // The raw answer of the operation, as `api` shows it: one object keyed by the operation's own spot names.
  const raw = await run("api", "shelf-page", "--path", "id=s-1", "--json");
  assert.equal(raw.code, 0, raw.stdout);
  assert.match(raw.stdout, /"stock":\s*\{\s*"101":\s*4/);
  assert.deepEqual(drift(), []);
});

test("a spot that is gone from the page, or changed inside, is the site's CHANGED error with a drift report", async () => {
  try {
    // The site renamed its variable: nothing can be read where the operation looks.
    world.fake.drift("page-shelf", (html: string) => html.replace("var SHELF =", "var SHELF_V2 ="), 1);
    const gone = await run("books", "shelf", "s-1");
    assert.equal(gone.code, 1, gone.stdout);
    assert.match(gone.stdout, /code: BOOKSHOP_CHANGED/);
    assert.match(gone.stdout, /the page of shelf-page no longer carries the script variable `SHELF`/);
    assert.equal(drift().length, 1);
    const report = readFileSync(join(world.state, "drift", drift()[0] as string), "utf8");
    assert.match(report, /shelf-page/);
    assert.ok(!report.includes("Glass Orchard"), "a drift report holds content of the page");

    // The data is there, but a member the command reads was renamed: the same `requires` rule as for a JSON answer.
    world.fake.drift("page-shelf", (html: string) => html.replace(/"title":/g, '"name":'), 1);
    const renamed = await run("books", "shelf", "s-1");
    assert.equal(renamed.code, 1, renamed.stdout);
    assert.match(renamed.stdout, /code: BOOKSHOP_CHANGED/);
    assert.match(renamed.stdout, /books\[\]\.title/);

    // A value of the map changed kind: `stock.*:number` catches it whatever the key is.
    world.fake.drift("page-shelf", (html: string) => html.replace("&quot;103&quot;:0", "&quot;999&quot;:&quot;none&quot;"), 1);
    const kind = await run("books", "shelf", "s-1");
    assert.equal(kind.code, 1, kind.stdout);
    assert.match(kind.stdout, /stock\.\*/);
    assert.equal(drift().length, 3);

    // The page moved inside the site: a page-data operation follows the redirect like a browser does.
    world.fake.drift("page-shelf", () => "", 0);
    world.fake.override("page-shelf", { status: 302, headers: { location: "/shelves/s-1?moved=1" }, body: "" }, 1);
    const moved = await run("books", "shelf", "s-1", "--json");
    assert.equal(moved.code, 0, moved.stdout);
    assert.equal(moved.json().shelf, "Fiction <new>");
  } finally {
    world.fake.restore();
    assert.equal((await run("doctor", "--clear")).code, 0);
  }
});

test("the fake serves the fixture's document; a handler that builds the page is held to the fixture's spots", async () => {
  const second = await openWorld(copy.root, { log: false });
  try {
    await second.signIn();
    // A handler with state of its own: other shelves, other books, other keys in the map.
    second.fake.handle("page-shelf", (request) => ({
      headers: { "content-type": "text/html" },
      body: pageOf({ id: request.path.split("/")[2], name: "Travel" }, [{ id: "b-222", title: "Maps" }], { stock: { "222": 9, "301": 1, "302": 2 }, owner: "Sample Reader" }),
    }));
    const built = await second.run(["books", "shelf", "s-9", "--json"]);
    assert.equal(built.code, 0, built.stdout);
    assert.deepEqual(built.json().books, [{ id: "b-222", title: "Maps", copies: 9 }]);
    assert.deepEqual(second.fake.problems, []);

    // The handler forgets a spot, then builds one outside the recorded shape: the fake says which, and the command fails.
    second.fake.handle("page-shelf", () => ({ body: pageOf(SHELF, SHELF_BOOKS, PAGE).replace(/<script id="__DATA__"[\s\S]*?<\/script>/, "") }));
    assert.notEqual((await second.run(["books", "shelf", "s-1"])).code, 0);
    second.fake.handle("page-shelf", () => ({ body: pageOf({ id: 7, name: "Fiction" }, SHELF_BOOKS, PAGE) }));
    assert.notEqual((await second.run(["books", "shelf", "s-1"])).code, 0);
    const said: string[] = [...(second.fake.problems as string[])];
    assert.equal(said.length, 2, said.join("\n"));
    assert.match(said[0] as string, /the handler of fixture page-shelf built a page without the script element with the id "__DATA__" \(at props\)/);
    assert.match(said[1] as string, /the handler of fixture page-shelf built a page whose the script variable `SHELF` is outside the fixture's shape: id: expected string, number/);
  } finally {
    await second.close();
  }
});

test("the group's own check passes with the page fixture, and the baseline holds the operation's contract built from the spots", { timeout: 180_000 }, async () => {
  const group = await runIn(copy, "npm", ["run", "test:group", "--", "books"]);
  assert.equal(group.code, 0, group.stdout.slice(-3000));
  assert.match(group.stdout, /check: verify-params \(books\)\nresult: ok/);

  assert.equal((await siteKit(copy, ["baseline"])).code, 0);
  const baseline = JSON.parse(readFileSync(join(copy.root, "contract", "baseline.json"), "utf8")) as { operations: Record<string, { identity: string; response: unknown; fixtures: string[] }> };
  const contract = baseline.operations["shelf-page"];
  assert.ok(contract, "the baseline has no contract for shelf-page");
  assert.deepEqual(contract.fixtures, ["page-shelf"]);
  assert.deepEqual(contract.response, {
    shelf: { id: "string", name: "string" },
    books: [{ id: "string", title: "string" }],
    // The ids one capture happened to hold are not required keys.
    stock: { "*": "number" },
  });
  assert.equal((await siteKit(copy, ["baseline", "--check"])).code, 0);
  // The usage skill lists the command like any other.
  assert.equal((await siteKit(copy, ["skill"])).code, 0);
  assert.match(readFileSync(join(copy.root, "skills", "bookshop-axi", "SKILL.md"), "utf8"), /books shelf <id>/);
});

test("verify-params fails for a spot no page fixture records and for a fixture that is no page fixture; a page fixture whose locator does not work is refused", { timeout: 180_000 }, async () => {
  // A spot the operation reads but the capture never showed.
  const api = readFileSync(join(copy.root, BOOKS, "api.ts"), "utf8");
  const whole = readFileSync(FIXTURE(), "utf8");
  try {
  edit(join(copy.root, BOOKS, "api.ts"), (text) => text.replace('data: { shelf: { variable: "SHELF" }, ', 'data: { shelf: { variable: "SHELF" }, owner: { variable: "OWNER", at: "name" }, theme: { script: "__DATA__", at: "props.colours.theme" }, '));
  assert.equal((await runIn(copy, "npm", ["run", "build"])).code, 0);
  const unrecorded = problemsOf(await siteKit(copy, ["verify-params"]));
  assert.match(unrecorded, /operation shelf-page: no page fixture records the spot "owner" \(the script variable `OWNER`, at name\)/);
  assert.match(unrecorded, /operation shelf-page: no page fixture records the spot "theme" \(the script element with the id "__DATA__", at props\.colours\.theme\)/);
  assert.ok(!unrecorded.includes('the spot "shelf"'), unrecorded);

  // The document was captured as plain text, without its spots.
  const plain = JSON.parse(whole) as { response: { page?: unknown } };
  delete plain.response.page;
  writeFileSync(FIXTURE(), JSON.stringify(plain, null, 2));
  assert.match(problemsOf(await siteKit(copy, ["verify-params"])), /operation shelf-page: it reads data inside the page, and its fixture \(page-shelf\) is not a page fixture/);

  // A page fixture proves that its locators work: one that cannot be read from its own body does not load.
  for (const [data, problem] of [
    [[{ from: { variable: "NOWHERE" }, shape: { id: "string" } }], /page-shelf\.json: response\.page\.data\[0\]: the script variable `NOWHERE` cannot be read from response\.body as JSON/],
    [[{ from: { variable: "SHELF" }, shape: { id: "number", name: "string" } }], /page-shelf\.json: response\.page\.data\[0\]: the value in response\.body does not conform to its shape \(id: expected number, string\)/],
    [[{ from: { script: "__DATA__" }, at: "props.pages", shape: {} }], /page-shelf\.json: response\.page\.data\[0\]: the script element with the id "__DATA__" has nothing at props\.pages/],
    [[{ from: { variable: "SHELF", script: "__DATA__" }, shape: {} }], /page-shelf\.json: response\.page\.data\[0\]\.from must name exactly one of `variable`, `script`, `attribute`/],
    [[{ from: { selector: "#app" }, shape: {} }], /page-shelf\.json: response\.page\.data\[0\]\.from must name exactly one of/],
    [[], /page-shelf\.json: response\.page\.data must be a non-empty list of data spots/],
  ] as const) {
    writeFileSync(FIXTURE(), fixture(pageOf(SHELF, SHELF_BOOKS, PAGE), [...data]));
    const refused = await siteKit(copy, ["verify-params"]);
    assert.equal(refused.code, 1);
    assert.match((refused.stdout + refused.stderr).replace(/\\"/g, '"'), problem);
  }
  } finally {
    writeFileSync(FIXTURE(), whole);
    writeFileSync(join(copy.root, BOOKS, "api.ts"), api);
    assert.equal((await runIn(copy, "npm", ["run", "build"])).code, 0);
  }
});

test("the reader finds every assignment form the format names, and only JSON", async () => {
  // The forms are the format's (docs/fixture-format.md); each is served as the page and read by the command.
  const second = await openWorld(copy.root, { log: false });
  try {
    await second.signIn();
    const rest = pageOf({}, SHELF_BOOKS, PAGE).replace(/var SHELF = \{\};/, "/*SPOT*/");
    const value = { id: "s-4", name: "Poetry" };
    const json = JSON.stringify(value);
    for (const form of [
      `const SHELF = ${json};`,
      `let SHELF=${json}`,
      `SHELF = ${json};`,
      `window.SHELF = ${json};`,
      `window["SHELF"] = ${json};`,
      `self.SHELF = ${json};`,
      `globalThis.SHELF = ${json};`,
      `window.SHELF = JSON.parse(${JSON.stringify(json)});`,
      `window.SHELF = JSON.parse('${json.replace(/'/g, "\\'")}');`,
      // Another variable whose name ends the same, and a nested one, come first: neither is the spot.
      `var MY_SHELF = {"id":"x","name":"Wrong"}; app.SHELF = {"id":"y","name":"Wrong"}; var SHELF = ${json};`,
    ]) {
      second.fake.handle("page-shelf", () => ({ body: rest.replace("/*SPOT*/", form), unchecked: true }));
      const result = await second.run(["books", "shelf", "s-4", "--json"]);
      assert.equal(result.code, 0, `${form}\n${result.stdout}`);
      assert.equal(result.json().shelf, "Poetry", form);
    }
    // A JavaScript literal that is not JSON is not a spot.
    second.fake.handle("page-shelf", () => ({ body: rest.replace("/*SPOT*/", `var SHELF = {id: "s-4", name: "Poetry"};`), unchecked: true }));
    const literal = await second.run(["books", "shelf", "s-4"]);
    assert.equal(literal.code, 1);
    assert.match(literal.stdout, /no longer carries the script variable `SHELF`/);
  } finally {
    await second.close();
  }
});
