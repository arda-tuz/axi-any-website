import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { after, afterEach, before, test } from "node:test";
import { openWorld, type TestWorld } from "./support.ts";

let world: TestWorld;
let original: Buffer;
let folder = 0;
const run = (...args: string[]) => world.run(args);
const downloads = () => world.fake.sent("sample-file");
const sha = (bytes: Buffer): string => createHash("sha256").update(bytes).digest("hex");
const out = (): string => join(world.work, `out-${++folder}`);

before(async () => {
  world = await openWorld();
  await world.signIn();
  const fixture = world.fake.fixtures.find((f) => f.id === "sample-file");
  original = Buffer.from(String(fixture?.response.body), "base64");
  assert.ok(original.length > 4000);
});

afterEach(() => {
  world.fake.restore();
  world.fake.clear();
});

after(async () => {
  assert.deepEqual(world.fake.unmatched.map((r) => `${r.method} ${r.path}`), []);
  assert.deepEqual(world.fake.problems, []);
  await world.close();
});

test("a download is streamed to disk byte for byte, with its hash in a manifest, and no cookie leaves the site's own host", async () => {
  const dir = out();
  const result = (await run("books", "sample", "b-101", "--out", dir, "--json")).json();
  assert.equal(result.files[0].status, "downloaded");
  const file = join(dir, result.files[0].file);
  assert.ok(readFileSync(file).equals(original));
  const manifest = JSON.parse(readFileSync(join(dir, "manifest.json"), "utf8"));
  assert.deepEqual(manifest.files["b-101"], { path: result.files[0].file, bytes: original.length, sha256: sha(original), saved_at: manifest.files["b-101"].saved_at });
  assert.equal(downloads().length, 1);
  assert.equal(downloads()[0]?.headers.cookie, undefined);
  assert.equal(downloads()[0]?.headers["x-csrf-token"], undefined);
  assert.deepEqual(readdirSync(dir).sort(), [result.files[0].file, "manifest.json"].sort(), "no .part file is left behind");
});

test("a connection that breaks once is continued in the same run with a Range request", async () => {
  const dir = out();
  world.fake.cut("sample-file", 1000);
  const result = (await run("books", "sample", "b-101", "--out", dir, "--json")).json();
  assert.equal(result.files[0].status, "downloaded");
  assert.ok(readFileSync(join(dir, result.files[0].file)).equals(original));
  assert.equal(downloads().length, 2);
  assert.equal(downloads()[1]?.headers.range, "bytes=1000-");
  assert.equal(downloads()[1]?.headers["if-range"], '"sample-v1"');
});

test("a download that keeps breaking fails, keeps what it has, and the next run resumes from there", async () => {
  const dir = out();
  world.fake.cut("sample-file", 1000, 3);
  const failed = await run("books", "sample", "b-101", "--out", dir, "--json");
  assert.equal(failed.code, 1);
  const first = failed.json();
  assert.equal(first.result, "0 of 1 saved, 1 failed");
  assert.equal(first.files[0].status, "failed");
  assert.match(first.files[0].size, /^NETWORK_ERROR: the download stopped early/);
  assert.match(first.help[0], /Run the same command again/);
  const part = readdirSync(dir).find((name) => name.endsWith(".part"));
  assert.ok(part, "the partial file is kept");
  assert.equal(statSync(join(dir, part)).size, 3000);
  assert.equal(readdirSync(dir).some((name) => name.endsWith(".pdf")), false, "a partial file never has the final name");

  world.fake.clear();
  const resumed = (await run("books", "sample", "b-101", "--out", dir, "--json")).json();
  assert.equal(resumed.files[0].status, "resumed");
  assert.equal(downloads().length, 1);
  assert.equal(downloads()[0]?.headers.range, "bytes=3000-");
  assert.ok(readFileSync(join(dir, resumed.files[0].file)).equals(original));
  assert.equal(readdirSync(dir).some((name) => name.includes(".part")), false);
});

test("a file that changed on the site between two runs is fetched again from the start, never stitched", async () => {
  const dir = out();
  world.fake.cut("sample-file", 1000, 3);
  assert.equal((await run("books", "sample", "b-101", "--out", dir)).code, 1);
  const changed = Buffer.concat([Buffer.from("%PDF-1.7\n% second edition\n"), Buffer.alloc(5000, "new text ")]);
  world.fake.restore();
  world.fake.override("sample-file", { headers: { etag: '"sample-v2"' }, body: changed });
  const result = (await run("books", "sample", "b-101", "--out", dir, "--json")).json();
  assert.equal(result.files[0].status, "downloaded");
  assert.ok(readFileSync(join(dir, result.files[0].file)).equals(changed));
});

test("several downloads go into one folder; a second run fetches only what is missing and overwrites nothing", async () => {
  const dir = out();
  world.site.books[2]!.sample_url = null as unknown as string;
  const first = (await run("books", "sample", "b-101", "b-102", "b-103", "--out", dir, "--json")).json();
  assert.equal(first.result, "2 saved");
  assert.deepEqual(first.unavailable, ["b-103: this book has no sample"]);
  assert.equal(downloads().length, 2);
  const names = first.files.map((f: { file: string }) => f.file);
  assert.equal(new Set(names).size, 2);

  // The user edits one file; the tool must not replace it.
  writeFileSync(join(dir, names[0]), "my notes");
  world.fake.clear();
  const again = (await run("books", "sample", "b-101", "b-102", "b-104", "--out", dir, "--json")).json();
  assert.deepEqual(again.files.map((f: { id: string; status: string }) => `${f.id} ${f.status}`), ["b-101 exists", "b-102 exists", "b-104 downloaded"]);
  assert.equal(downloads().length, 1);
  assert.equal(readFileSync(join(dir, names[0]), "utf8"), "my notes");
  const manifest = JSON.parse(readFileSync(join(dir, "manifest.json"), "utf8"));
  assert.deepEqual(Object.keys(manifest.files).sort(), ["b-101", "b-102", "b-104"]);
});

test("a download that the site redirects is followed", async () => {
  const dir = out();
  world.fake.override("sample-file", { status: 302, headers: { location: "/samples/moved-b-101.pdf" }, body: "" }, 1);
  const result = (await run("books", "sample", "b-101", "--out", dir, "--json")).json();
  assert.equal(result.files[0].status, "downloaded");
  assert.ok(readFileSync(join(dir, result.files[0].file)).equals(original));
  assert.deepEqual(downloads().map((r) => r.path), ["/samples/b-101.pdf", "/samples/moved-b-101.pdf"]);
});

test("a web page where a file was expected is an error, not a saved file", async () => {
  const dir = out();
  world.fake.override("sample-file", { headers: { "content-type": "text/html", etag: '"page"' }, body: "<html><body>This sample is no longer available.</body></html>" });
  const result = await run("books", "sample", "b-101", "--out", dir, "--json");
  assert.equal(result.code, 1);
  assert.match(result.json().files[0].size, /^BOOKSHOP_ERROR: Bookshop answered with a web page where a file was expected/);
  assert.equal(existsSync(dir) && readdirSync(dir).some((name) => name.endsWith(".pdf")), false);
});

test("a check against automation in place of a file is BLOCKED with any status, and nothing is saved", async () => {
  const html = { "content-type": "text/html" };
  for (const answer of [
    { status: 202, headers: { "x-amzn-waf-action": "challenge" }, body: "" },
    { status: 200, headers: html, body: '<html><p id="wci" class="_wafchallengeid"></p></html>' },
    { status: 403, headers: html, body: "<html><title>Just a moment...</title></html>" },
  ]) {
    const dir = out();
    world.fake.clear();
    world.fake.override("sample-file", answer);
    const result = await run("books", "sample", "b-101", "--out", dir, "--json");
    assert.equal(result.code, 1);
    assert.match(result.json().files[0].size, /^BLOCKED: a check against automation/);
    assert.equal(downloads().length, 1);
    assert.equal(existsSync(dir) && readdirSync(dir).some((name) => /\.pdf|\.part/.test(name)), false);
  }
});

test("a file without a content type is looked into and still saved byte for byte", async () => {
  const dir = out();
  const big = Buffer.alloc(200_000, "a page < of > bytes \u00ff");
  world.fake.override("sample-file", { headers: { "content-type": "" }, body: big });
  const result = (await run("books", "sample", "b-101", "--out", dir, "--json")).json();
  assert.equal(result.files[0].status, "downloaded");
  assert.ok(readFileSync(join(dir, result.files[0].file)).equals(big));
});

test("after a check stopped one file, the host is not asked for the rest", async () => {
  world.fake.override("sample-file", { status: 403, headers: { "content-type": "text/html" }, body: "<html><title>Just a moment...</title></html>" });
  const ids = Array.from({ length: 24 }, (_, i) => `b-${104 + i}`);
  const result = (await run("books", "sample", ...ids, "--out", out(), "--json")).json();
  assert.equal(result.files.length, ids.length);
  assert.ok(result.files.every((f: { size: string }) => f.size.startsWith("BLOCKED: ")));
  assert.ok(result.files.some((f: { size: string }) => f.size.includes("not asked for")));
  assert.ok(downloads().length <= 8, `${downloads().length} requests`);
});
