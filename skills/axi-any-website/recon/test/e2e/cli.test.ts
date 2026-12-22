/**
 * The command line as an agent meets it, without a browser: the home view,
 * help, errors and exit codes, the shim command, and a small HAR through
 * every read command's empty and non-empty states.
 */
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { INSTALL_LINE } from "../../src/shim/build.ts";
import { createWorld, filesUnder, ROOT, SHIM, type World } from "./harness.ts";

const filesUnderText = (dir: string): string => filesUnder(dir).map((f) => f.text).join("\n");

let w: World;

const entry = (method: string, url: string, status: number, body: unknown, extra: Record<string, unknown> = {}) => ({
  startedDateTime: "2026-03-04T10:00:00.000Z",
  time: 12,
  request: { method, url, headers: [{ name: "Accept", value: "application/json" }], ...extra },
  response: { status, headers: [{ name: "Content-Type", value: "application/json" }], content: { mimeType: "application/json", text: JSON.stringify(body) } },
});
const HAR = JSON.stringify({
  log: {
    version: "1.2",
    creator: { name: "test", version: "1" },
    entries: [entry("GET", "https://notes.example/api/notes?limit=2", 200, { notes: [{ id: 11, title: "a" }] }), entry("GET", "https://notes.example/api/notes/11", 200, { id: 11, title: "a", body: "text" })],
  },
});

before(() => {
  w = createWorld();
});
after(() => w.close());

test("home: an empty ledger says so and says what to do; nothing is created by looking", async () => {
  const home = await w.recon([]);
  assert.equal(home.code, 0);
  assert.equal(home.stderr, "");
  assert.match(home.stdout, /^bin: .*recon\.js\n/);
  assert.match(home.stdout, /description: /);
  assert.match(home.stdout, /sites: "0 sites: nothing has been captured into this ledger yet"/);
  assert.match(home.stdout, /Run `recon shim`/);
  assert.ok(!existsSync(w.ledger));
  const asJson = (await w.recon(["--json"])).json();
  assert.equal(asJson.ledger, w.ledger);
  assert.equal(typeof asJson.description, "string");
  // Without --dir or RECON_DIR the ledger is ./.recon of the folder the command runs in.
  const cwd = join(w.work, "project");
  mkdirSync(cwd);
  const local = (await w.recon(["--json"], { cwd, env: { RECON_DIR: "" } })).json();
  assert.equal(local.ledger, join(cwd, ".recon"));
  const flagged = (await w.recon(["--dir", join(w.work, "elsewhere"), "--json"])).json();
  assert.equal(flagged.ledger, join(w.work, "elsewhere"));
});

test("help, version and usage errors: stdout, structured, exit code 2 for a wrong invocation", async () => {
  const help = await w.recon(["--help"]);
  assert.equal(help.code, 0);
  for (const name of ["serve", "shim", "ingest", "packet", "page", "list", "show", "endpoints", "diff", "link", "auth", "noise", "fixture", "coverage"]) assert.match(help.stdout, new RegExp(`\\n  ${name}: `));
  const sub = await w.recon(["diff", "--help"]);
  assert.equal(sub.code, 0);
  assert.match(sub.stdout, /usage: "?recon diff <site> <seqA> <seqB> \[<seqC>\]/);
  assert.match(sub.stdout, /examples\[/);
  const version = await w.recon(["--version"]);
  assert.equal(version.stdout.trim(), JSON.parse(readFileSync(join(ROOT, "package.json"), "utf8")).version);

  const unknown = await w.recon(["frobnicate"]);
  assert.equal(unknown.code, 2);
  assert.match(unknown.stdout, /error: "unknown command \\"frobnicate\\""/);
  assert.match(unknown.stdout, /commands: serve, shim, ingest, packet, page, list/);
  const flag = await w.recon(["list", "x", "--bogus"]);
  assert.equal(flag.code, 2);
  assert.match(flag.stdout, /unknown flag --bogus/);
  assert.match(flag.stdout, /valid flags for `list`: --action, --endpoint/);
  const missing = await w.recon(["show", "x"]);
  assert.equal(missing.code, 2);
  const name = await w.recon(["ingest", "Not A Name", "x.har"]);
  assert.equal(name.code, 2);
  assert.match(name.stdout, /is not a usable site name/);
  const asJson = await w.recon(["list", "x", "--bogus", "--json"]);
  assert.equal(asJson.json().code, "VALIDATION_ERROR");
  const update = await w.recon(["update"]);
  assert.equal(update.code, 0);
  assert.match(update.stdout, /npm run build/);
});

test("shim: --raw prints the built shim; without it, the ways to install it (cheapest first) and the calls to use it, never the shim's text", async () => {
  const raw = await w.recon(["shim", "--raw"]);
  assert.equal(raw.code, 0);
  assert.equal(raw.stdout.trim(), SHIM);
  // One expression on one line; the leading comment is how the install line recognises the shim's text in a tab.
  assert.match(SHIM, /^\/\*recon \d+\.\d+\.\d+\*\/\(function R\(/);
  assert.ok(!SHIM.includes("\n"), "one line");
  const full = await w.recon(["shim"]);
  assert.equal(full.code, 0);
  assert.ok(full.stdout.length < 6000, `\`recon shim\` prints ${full.stdout.length} characters`);
  assert.ok(!full.stdout.includes("function R("), "the shim's text is not printed");
  const out = (await w.recon(["shim", "--json"])).json();
  assert.match(out.shim, new RegExp(`^recon shim \\d+\\.\\d+\\.\\d+, one expression, ${SHIM.length} characters, in .*shim\\.js$`));
  assert.equal(out.install.length, 5);
  assert.ok(out.install[0].includes(INSTALL_LINE) && out.install[0].startsWith("1. Every time"), out.install[0]);
  assert.ok(INSTALL_LINE.length < 260, `the install line is ${INSTALL_LINE.length} characters`);
  assert.match(out.install[1], /recon serve.*http:\/\/127\.0\.0\.1:7333\/ and then to the site \(two navigations/);
  assert.match(out.install[2], /recon shim file.*upload .*shim\.js/);
  assert.match(out.install[3], /^4\. .*evaluate {2}await\(async\(\)=>\{const b='http:\/\/127\.0\.0\.1:7333';.*import\(b\+'\/shim\.js'\)/);
  // Every expression an agent copies from this output reads the same in TOON, JSON and a shell's single quotes.
  for (const step of out.install.slice(0, 4)) assert.ok(!/["\\]/.test(step), step);
  assert.ok(full.stdout.includes(INSTALL_LINE), "the line is printed as it is, without escapes");
  assert.match(out.install[4], /recon shim --raw/);
  const use = out.use.join("\n");
  for (const step of ["__recon.mark(", "await __recon.check()", "await __recon.pageload()", "await __recon.pagedata()", '__recon.snap("<row id>"', '__recon.drain({mode:"full"})', "__recon.missed()", "recon ingest <site>", "recon packet <site> <row id>"]) assert.ok(use.includes(step), step);
  // The README shows the same line.
  assert.ok(readFileSync(join(ROOT, "README.md"), "utf8").includes(`\n${INSTALL_LINE}\n`), "README.md holds the current install line");
});

test("the README's shell examples work in bash and in zsh, and it never names a place the ledger is not", async () => {
  const readme = readFileSync(join(ROOT, "README.md"), "utf8");
  const blocks = [...readme.matchAll(/```sh\n([\s\S]*?)```/g)].map((m) => m[1] as string);
  assert.ok(blocks.length >= 2);
  const shells = ["bash", "zsh"].filter((shell) => spawnSync(shell, ["-c", "exit 0"]).status === 0);
  assert.ok(shells.includes("bash"), "bash is needed for this test");
  for (const shell of shells) {
    for (const block of blocks) assert.equal(spawnSync(shell, ["-n", "-c", block]).status, 0, `${shell} cannot parse:\n${block}`);
    // The way to call recon that the README gives, run for real with this checkout's path.
    const define = (blocks.find((b) => b.includes("recon() {")) as string).split("\n").find((l) => l.startsWith("recon() {")) as string;
    assert.ok(define.includes('"<skill>/recon/dist/bin/recon.js" "$@"'), define);
    // An argument with a space arrives as one argument.
    const run = spawnSync(shell, ["-c", `${define.replace("<skill>/recon", ROOT.replace(/\/$/, ""))}\nrecon --version; recon list "no such site" --dir "$1"`, "sh", w.ledger], { encoding: "utf8" });
    assert.match(run.stdout, /^\d+\.\d+\.\d+\n/, `${shell}: ${run.stdout}${run.stderr}`);
    assert.ok(run.stdout.includes('\\"no such site\\" is not a usable site name'), `${shell}: ${run.stdout}`);
  }
  // No variable that holds a command line (zsh does not split it), anywhere in the README or in any example of the CLI.
  const helps = await Promise.all(["shim", "ingest", "packet", "page", "fixture", "list", "show", "serve"].map((c) => w.recon([c, "--help"])));
  for (const text of [readme, ...helps.map((h) => h.stdout)]) assert.equal(/\$\{?[A-Za-z_]\w*\}? +[a-z<-]/.exec(text)?.[0], undefined, "a command line kept in a variable");
  // One statement of where the ledger lives.
  assert.match(readme, /\*\*The ledger\*\* is `\.\/\.recon\/` in the folder you run recon from/);
  assert.ok(!/outside the project/.test(readme));
});

test("ingest: what is not a capture is refused with a reason; a HAR on stdin is taken", async () => {
  const missing = await w.recon(["ingest", "notes", join(w.work, "nope.json")]);
  assert.equal(missing.code, 1);
  assert.match(missing.stdout, /code: IO_ERROR/);
  const junk = join(w.work, "junk.txt");
  writeFileSync(junk, "just some text a tool returned, with no frame in it");
  const refused = await w.recon(["ingest", "notes", junk]);
  assert.equal(refused.code, 1);
  assert.match(refused.stdout, /holds no recon drain frame and is not a HAR file/);
  const empty = await w.recon(["ingest", "notes", "-"], { stdin: "  \n" });
  assert.equal(empty.code, 1);
  assert.ok(!existsSync(join(w.ledger, "notes")), "a refused ingest creates no site");

  const first = await w.recon(["ingest", "notes", "-", "--json"], { stdin: HAR });
  assert.equal(first.code, 0, first.stdout);
  assert.equal(first.json().ingested.added, 2);
  const again = await w.recon(["ingest", "notes", "-", "--json"], { stdin: HAR });
  assert.equal(again.json().ingested.added, 0, "the same HAR again adds nothing");
  assert.equal(statSync(join(w.ledger, "notes", "index.jsonl")).mode & 0o777, 0o600);
  assert.equal(statSync(join(w.ledger, "notes")).mode & 0o777, 0o700);
});

test("home and the read commands on a small site: counts, next steps, definitive empty states", async () => {
  const home = (await w.recon(["--json"])).json();
  assert.equal(home.count, "1 site");
  assert.deepEqual(
    home.sites.map((x: any) => [x.site, x.requests, x.endpoints, x.actions]),
    [["notes", 2, 2, 0]],
  );
  assert.ok(home.help.some((h: string) => h.includes("recon endpoints notes")));

  const endpoints = (await w.recon(["endpoints", "notes", "--json"])).json();
  assert.equal(endpoints.count, "2 of 2 endpoints over 2 requests");
  assert.deepEqual(
    endpoints.endpoints.map((e: any) => `${e.method} ${e.target} ${e.rw} ${e.actions}`),
    ["GET notes.example/api/notes read (method) background", "GET notes.example/api/notes/{num} read (method) background"],
  );
  const noise = (await w.recon(["noise", "notes", "--json"])).json();
  assert.match(noise.noise, /^0 of 2 endpoints classified as noise/);
  const link = (await w.recon(["link", "notes", "--json"])).json();
  assert.equal(link.links.length, 1, "the note id came from the list");
  const none = (await w.recon(["link", "notes", "--seq", "1", "--json"])).json();
  assert.match(none.links, /^0 links for request 1: no request value was found in an earlier captured response/);
  const auth = (await w.recon(["auth", "notes", "--json"])).json();
  assert.match(auth.credentials, /^0 credentials: /);
  assert.match(auth.transport, /^no endpoint carries a per-request signature/);
  const diff = (await w.recon(["diff", "notes", "1", "1", "--json"])).json();
  assert.equal(diff.code, "VALIDATION_ERROR");
  const absent = await w.recon(["endpoints", "other"]);
  assert.equal(absent.code, 1);
  assert.match(absent.stdout, /error: "no site \\"other\\" in /);
  assert.match(absent.stdout, /sites here: notes/);
  // TOON by default: a table with its row count in the header.
  const toon = await w.recon(["list", "notes"]);
  assert.match(toon.stdout, /requests\[2\]\{seq,action,method,status,target,endpoint\}:/);
  assert.match(toon.stdout, /count: 2 of 2 requests; 2 in the ledger/);
});

test("path templates: a leading version number stays literal, an id in the first segment is still a parameter", async () => {
  const har = JSON.stringify({
    log: {
      version: "1.2",
      creator: { name: "test", version: "1" },
      entries: [
        entry("GET", "https://paths.example/2/tags", 200, { tags: ["a"] }),
        entry("GET", "https://paths.example/40213/summary", 200, { total: 1 }),
        entry("GET", "https://paths.example/40214/summary", 200, { total: 2 }),
        entry("GET", "https://paths.example/files/7", 200, { name: "x" }),
      ],
    },
  });
  assert.equal((await w.recon(["ingest", "paths", "-"], { stdin: har })).code, 0);
  const endpoints = (await w.recon(["endpoints", "paths", "--json"])).json();
  assert.deepEqual(endpoints.endpoints.map((e: any) => `${e.target} ${e.calls}`).sort(), ["paths.example/2/tags 1 (200)", "paths.example/files/{num} 1 (200)", "paths.example/{num}/summary 2 (200)"]);
});

const CANARY = {
  mail: "canary.person@uni.example",
  amz: "9f2c1e7ab4d05566e1f0a9b8c7d6e5f4a3b2c1d0e9f8a7b6c5d4e3f2a1b0c9d8",
  cfSig: "Qx7ZpL2mN9vB4kR8sT1wY6uE3oA5cD0f~hJ-gK_iM",
  policy: "eyJTdGF0ZW1lbnQiOlt7IlJlc291cmNlIjoiaHR0cHM6Ly9jZG4iLCJDb25kaXRpb24iOnt9fV19",
  frag: "ya29.A0ARrdaM8xQ2LkP7nV4sT1bY6uE3oW5c",
  code: "4/0AX4XfWhQ7pL2mN9vB4kR8sT1wY6uE3",
  form: "NAcMx3fQ7pL2mN9vB4kR8s:T1wY6uE3oA5cD0f:1702598400",
  short: "AVqbxe3J_YA",
};
const canaryHar = (): string =>
  JSON.stringify({
    log: {
      version: "1.2",
      creator: { name: "test", version: "1" },
      entries: [
        entry("GET", `https://c.example/api/users/${encodeURIComponent(CANARY.mail)}/profile`, 200, {
          email: CANARY.mail,
          members: { "Ada Lovelace": { role: "owner", since: 2019 }, "Grace Hopper": { role: "member", since: 2021 } },
          byUser: { alice: { n: 1, tags: ["a"] }, bob: { n: 2, tags: ["b"] } },
          download: `https://files.example/f/1.pdf?X-Amz-Algorithm=AWS4-HMAC-SHA256&X-Amz-Credential=AKIAIOSFODNN7EXAMPLE%2F20261215&X-Amz-Signature=${CANARY.amz}`,
          cdn: `https://cdn.example/v.mp4?Expires=1702598400&Policy=${CANARY.policy}&Signature=${CANARY.cfSig}&Key-Pair-Id=K2JCJMDEHXQW5F`,
        }),
        entry("GET", `https://c.example/oauth/done?code=${encodeURIComponent(CANARY.code)}&state=open`, 200, { ok: true }),
        {
          ...entry("POST", "https://c.example/api/act", 200, { ok: true }),
          request: { method: "POST", url: "https://c.example/api/act", headers: [{ name: "Content-Type", value: "application/x-www-form-urlencoded" }], postData: { mimeType: "application/x-www-form-urlencoded", text: `dtsg=${encodeURIComponent(CANARY.form)}&lsd=${CANARY.short}&q=lamp` } },
        },
        {
          ...entry("GET", "https://c.example/go", 302, {}),
          response: { status: 302, headers: [{ name: "Location", value: `https://c.example/cb#access_token=${CANARY.frag}&expires_in=3600` }], content: { mimeType: "text/plain", text: "" } },
        },
        entry("GET", "https://c.example/api/search?q=lamp", 200, { hits: [1] }),
        entry("GET", "https://c.example/api/search?q=desk&filter=new", 200, { hits: [2] }),
        entry("GET", "https://c.example/api/search?q=none", 404, { error: "nothing" }),
      ],
    },
  });

test("a HAR is stored raw; what is a credential is classified by name, scheme and look, and never touched", async () => {
  assert.equal((await w.recon(["ingest", "canary", "-"], { stdin: canaryHar() })).code, 0);
  const stored = filesUnderText(join(w.ledger, "canary"));
  assert.ok(!stored.includes("REDACTED"));
  // Every value is there as the HAR had it: in a path, a query, a form body, a redirect, inside a link in an answer.
  for (const [name, value] of Object.entries(CANARY)) assert.ok(stored.includes(value) || stored.includes(encodeURIComponent(value)), `${name} is not in the ledger`);
  assert.ok(stored.includes("AKIAIOSFODNN7EXAMPLE"));
  const show = async (seq: number): Promise<Record<string, any>> => (await w.recon(["show", "canary", String(seq), "--json"])).json();
  const where = (list: { where: string; value: string }[] | undefined): string[] => (list ?? []).map((c) => `${c.where} (${c.value})`);
  // Signed links inside the strings of an answer: the signature, the policy and the key id are the credentials.
  const issued = where((await show(1)).credentials_in_response);
  assert.ok(issued.includes(`query:X-Amz-Signature (hex, ${CANARY.amz.length} chars)`), issued.join("; "));
  assert.ok(issued.includes(`query:Signature (opaque, ${CANARY.cfSig.length} chars)`));
  assert.ok(issued.some((x) => x.startsWith("query:Policy ")));
  assert.ok(!issued.some((x) => /email|members|byUser/.test(x)), "an address and the keys of a map are data, not credentials");
  // An OAuth code in a query, a token in the fragment of a redirect, a form token under a short site-specific name.
  assert.deepEqual(where((await show(2)).credentials), [`query:code (opaque, ${CANARY.code.length} chars)`]);
  assert.deepEqual(where((await show(4)).credentials_in_response), [`fragment:access_token (opaque, ${CANARY.frag.length} chars)`]);
  assert.deepEqual(where((await show(3)).credentials), [`body:dtsg (opaque, ${CANARY.form.length} chars)`]);
  // An 11-character token under a name that says nothing cannot be told from a word: it is not classified. It is in the ledger all the same.
  assert.ok(stored.includes(`["lsd","${CANARY.short}"]`));
  assert.equal((await show(5)).credentials, undefined, "a search word is not a credential");
});

test("fixture: no address or name in a path, a key or a file name; another form is another file; a hand edit is kept", async () => {
  const out = join(w.work, "canary-fx");
  const first = (await w.recon(["fixture", "canary", "1", "5", "--out", out, "--json"])).json();
  const names = readdirSync(out);
  const all = names.join("\n") + names.map((n) => readFileSync(join(out, n), "utf8")).join("\n");
  for (const personal of ["canary.person", "uni.example", "Ada", "Lovelace", "Grace", "Hopper", "alice", "bob", "lamp"]) assert.ok(!all.includes(personal), `"${personal}" is in a fixture or its file name`);
  const profile = JSON.parse(readFileSync(join(out, `${first.fixtures[0].id}.json`), "utf8"));
  assert.equal(profile.request.path, "/api/users/{text}/profile");
  assert.equal(profile.request.effect, "read");
  assert.deepEqual(profile.response.shape.members, { "*": { role: "string", since: "number" } });
  assert.deepEqual(profile.response.shape.byUser, { "*": { n: "number", tags: ["string"] } });
  assert.match(first.fixtures[0].id, /^get-api-users-id-profile-[0-9a-f]{6}$/);

  // The same endpoint with another query, and its error answer: three files, none replaced.
  const more = (await w.recon(["fixture", "canary", "6", "7", "5", "--out", out, "--json"])).json();
  const ids = more.fixtures.map((f: any) => f.id);
  assert.equal(new Set([...ids, first.fixtures[1].id]).size, 3);
  assert.equal(ids[2], first.fixtures[1].id);
  assert.equal(more.fixtures[2].file, "unchanged");
  assert.match(ids[1], /^get-api-search-404-[0-9a-f]{6}$/);
  assert.ok(more.help.some((h: string) => /never an overwrite/.test(h)));
  assert.equal(readdirSync(out).length, 4);

  // A hand edit survives a second export, and the output says so; --force replaces it.
  const file = join(out, `${ids[0]}.json`);
  writeFileSync(file, readFileSync(file, "utf8").replace('"hits"', '"hits_edited"'));
  const again = (await w.recon(["fixture", "canary", "6", "--out", out, "--json"])).json();
  assert.match(again.fixtures[0].file, /^kept: a file of this id exists with other content/);
  assert.match(again.written, /^0 fixtures .*; 1 existing file kept$/);
  assert.ok(readFileSync(file, "utf8").includes("hits_edited"));
  const forced = (await w.recon(["fixture", "canary", "6", "--out", out, "--force", "--json"])).json();
  assert.equal(forced.fixtures[0].file, "replaced (--force)");
  assert.ok(!readFileSync(file, "utf8").includes("hits_edited"));
});
