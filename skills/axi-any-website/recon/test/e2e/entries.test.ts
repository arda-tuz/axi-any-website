/**
 * End-to-end tests against a site of the kind the first two are not: a social
 * feed. Its GraphQL operations are named in the path, its lists hold entries of
 * several kinds, it refuses with status 200, it plays videos and measures while
 * one looks, its scripts are larger than an answer may be, its tables are long
 * and its switches are drawn by the page. What an agent captures there has to
 * reach the ledger, the packet and the fixtures without being mixed up or cut
 * in silence.
 */
import assert from "node:assert/strict";
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { checkFixture } from "../../src/fixture-format.ts";
import { launchBrowser, type Browser, type Page } from "./browser.ts";
import { asSavedToolResult, createWorld, SHIM, type World } from "./harness.ts";

const SITE = "feed";
const SCRIPT_CHARS = 700_000;

const post = (id: number): Record<string, unknown> => ({ __typename: "Post", rest_id: String(1000 + id), text: `Harriet wrote post ${id}`, likes: 7, replies: 7, views: 90 + id });
const answers: Record<string, (v: Record<string, any>) => unknown> = {
  HomeFeed: (v) => ({
    data: {
      feed: {
        entries: [
          { entryId: "post-5501", sortIndex: "1", content: { __typename: "FeedItem", itemType: "FeedPost", post: post(1) } },
          { entryId: "promoted-post-5502", sortIndex: "2", content: { __typename: "FeedItem", itemType: "FeedPost", post: post(2) } },
          { entryId: "who-to-follow-9", sortIndex: "3", content: { __typename: "FeedModule", itemType: "FeedPeople", people: v.cursor ? null : [] } },
          { entryId: "cursor-bottom-77", sortIndex: "4", content: { __typename: "FeedCursor", cursorType: "Bottom", value: "abc" } },
        ],
        pinned: v.cursor ? [post(3)] : [],
      },
    },
  }),
  PostById: (v) => ({ data: { post: post(Number(v.id)) } }),
  LikePost: (v) => (v.id === "9" ? { errors: [{ message: "You already liked this post" }], data: null } : { data: { like: "Done" } }),
  Folders: () => ({ data: { folders: [{ id: "f1", name: "Harriet's list" }] } }),
};

const PAGE = `<!doctype html><html><head><meta charset="utf-8"><title>Feed</title></head><body>
<h1>Settings</h1>
<table id="classes"><tr><th>Name</th><th>State</th></tr>${Array.from({ length: 52 }, (_, i) => `<tr><td>Circle ${i + 1}</td><td>inactive</td></tr>`).join("")}</table>
<section id="switches">
  <div role="switch" aria-checked="true" aria-label="Show previews">x</div>
  <div role="switch" aria-checked="false" aria-label="Autoplay">x</div>
  <label><input type="checkbox" name="mail" checked style="display:none"><span>Mail me</span></label>
  <ul><li>Weekly digest <input type="checkbox" name="digest"></li></ul>
</section>
<script>
const gql = (id, name, variables) => fetch("/i/api/graphql/" + id + "/" + name + "?variables=" + encodeURIComponent(JSON.stringify(variables))).then((r) => r.json());
const send = (id, name, variables) => fetch("/i/api/graphql/" + id + "/" + name, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ variables, queryId: id }) }).then((r) => r.json());
window.app = {
  feed: (cursor) => gql("aBcDeFgHiJkLmNoP", "HomeFeed", cursor ? { count: 20, cursor } : { count: 20 }),
  post: (id, id2 = "Zx81QwErTyUiOp33") => gql(id2, "PostById", { id }),
  folders: () => gql("Qq11Ww22Ee33Rr44", "Folders", {}),
  like: (id) => send("Ll55Mm66Nn77Oo88", "LikePost", { id }),
  save: (body) => fetch("/api/save", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }).then((r) => r.json()),
  video: () => Promise.all([1, 2, 3].map((n) => fetch("/media/seg" + n + ".m4s").then((r) => r.arrayBuffer()))),
  code: () => fetch("/assets/app.js").then((r) => r.text()),
  measure: () => navigator.sendBeacon("/api/telemetry", "{}"),
};
</script></body></html>`;

let server: Server;
let origin: string;
let browser: Browser;
let page: Page;
let w: World;
const say = async (expression: string): Promise<string> => String(await page.evaluate(expression));
const act = async (feature: string, js: string, write = false): Promise<void> => {
  await say(`__recon.mark(${JSON.stringify(js)}, {feature: ${JSON.stringify(feature)}, write: ${write}})`);
  await page.evaluate(`await (async () => { await ${js}; return 1; })()`);
  await say("await __recon.check()");
};
let files = 0;
const ingest = async (drain: string): Promise<Record<string, any>> => {
  const file = join(w.work, `drain-${++files}.json`);
  writeFileSync(file, asSavedToolResult(drain, origin));
  const result = await w.recon(["ingest", SITE, file, "--json"]);
  assert.equal(result.code, 0, result.stdout);
  return result.json();
};
const json = async (...args: string[]): Promise<Record<string, any>> => {
  const result = await w.recon([...args, "--json"]);
  assert.equal(result.code, 0, result.stdout);
  return result.json();
};
/** The number the ledger gave the n-th capture of an operation. */
const seqOf = async (operation: string, nth = 0): Promise<string> => {
  const rows = readFileSync(join(w.ledger, SITE, "index.jsonl"), "utf8").trim().split("\n").map((l) => JSON.parse(l)).filter((r) => r.path.endsWith(`/${operation}`));
  return String(rows[nth].n);
};

before(async () => {
  w = createWorld();
  server = createServer((req, res) => {
    const url = new URL(req.url as string, "http://x");
    const name = url.pathname.split("/").pop() as string;
    let body = "";
    req.on("data", (chunk) => (body += chunk));
    req.on("end", () => {
      const reply = (type: string, text: string | Buffer): void => void res.writeHead(200, { "content-type": type }).end(text);
      if (url.pathname === "/") return reply("text/html; charset=utf-8", PAGE);
      if (url.pathname.startsWith("/media/")) return reply("video/mp4", Buffer.alloc(2000));
      if (url.pathname === "/assets/app.js") return reply("text/javascript", `//${"x".repeat(SCRIPT_CHARS - 2)}`);
      if (url.pathname === "/api/save") return reply("application/json", '{"ok":true}');
      const answer = answers[name];
      if (!answer) return void res.writeHead(204).end();
      return reply("application/json", JSON.stringify(answer(req.method === "POST" ? JSON.parse(body).variables : JSON.parse(url.searchParams.get("variables") ?? "{}"))));
    });
  });
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  browser = await launchBrowser({ hostRules: "" });
  page = await browser.newPage();
  await page.addInitScript(SHIM);
  await page.goto(`${origin}/`);
  await act("feed", "app.feed()");
  await act("feed", 'app.feed("c2")');
  await act("post", 'app.post("1")');
  // The same operation after a new build of the site: another document id.
  await act("post", 'app.post("2", "NewBuildIdWithoutDigits")');
  await act("folders", "app.folders()");
  await act("like", 'app.like("9")', true);
  await act("like", 'app.like("4")', true);
  await act("save", 'app.save({ title: "a", body: "b" })', true);
  await act("save", 'app.save({ title: "a", draft: true })', true);
});

after(async () => {
  await browser?.close();
  server?.close();
  w?.close();
});

test("drain({skip}) leaves out media, scripts, telemetry and hosts, says how many, and `all` still brings them", async () => {
  await act("feed", "app.video()");
  await act("feed", "app.measure()");
  const drained = await say('__recon.drain({mode: "full", skip: true})');
  assert.match(drained, /\| 9 records \(seq 1-9\) \| 4 left out by skip \| 0 remaining/);
  const first = await ingest(drained);
  assert.equal(first.ingested.added, 9);
  assert.match(await say('__recon.drain({mode: "full", minChars: 0})'), /\| 0 records \(nothing new\)/);
  assert.match(await say('__recon.drain({mode: "full", all: true, minChars: 0, skip: {types: ["telemetry"]}})'), /\| 12 records .*\| 1 left out by skip/);
  assert.match(await say('__recon.drain({mode: "full", all: true, minChars: 0, skip: {hosts: ["0.0.1"]}})'), /\| 0 records \(nothing new\) \| 13 left out by skip/);
});

test("a drain that never reached the ledger is named by the next ingest, with the call that fetches it again", async () => {
  await act("feed", "app.feed()");
  // Drained, and the result is lost: the page counts the record as delivered.
  await say('__recon.drain({mode: "full"})');
  await act("feed", 'app.feed("c3")');
  const next = await ingest(await say('__recon.drain({mode: "full"})'));
  const warning = next.warnings.find((x: string) => /never ingested/.test(x));
  assert.match(warning, /seq 10-12, 14 left the page in an earlier drain that was never ingested/);
  const call = /__recon\.drain\(\{.*?\}\)/.exec(warning)?.[0] as string;
  assert.equal(call, '__recon.drain({mode:"full",all:true,since:10})');
  const again = await ingest(await say(call));
  assert.equal(again.ingested.added, 5);
  assert.ok(!(again.warnings ?? []).some((x: string) => /never ingested/.test(x)));

  // A result the harness cut: the refusal names the records to fetch again.
  await act("feed", "app.feed()");
  const whole = await say('__recon.drain({mode: "full"})');
  const file = join(w.work, "cut.txt");
  writeFileSync(file, whole.slice(0, 2600));
  const cut = await w.recon(["ingest", SITE, file]);
  assert.equal(cut.code, 1);
  assert.match(cut.stdout, /__recon\.drain\(\{mode:\\"full\\",all:true,since:16,maxChars:200000\}\)/);
});

test("a script over the cap says that it is cut, how much is stored and where the whole is", async () => {
  await act("code", "app.code()");
  const got = await ingest(await say('__recon.drain({mode: "full"})'));
  assert.match(got.warnings.join("\n"), /1 answer is stored in part, cut at the capture cap: seq \d+ \(683\.6K of 127\.0\.0\.1:\d+\/assets\/app\.js\)/);
  const shown = await json("show", SITE, await seqOf("app.js"));
  assert.equal(shown.received.stored, `cut: the first 524288 of ${SCRIPT_CHARS} characters`);
  assert.match(shown.request.note, /answer cut: 524288 of 700000 characters are stored\. A script is a public file: fetch its URL/);
});

test("GraphQL operations named in the path stay apart, whatever document id stands before the name", async () => {
  const { endpoints } = await json("endpoints", SITE);
  const ids = JSON.stringify(endpoints);
  for (const name of ["HomeFeed", "PostById", "Folders", "LikePost"]) assert.equal(ids.split(`gql:persisted ${name}`).length - 1, 1, `${name} in ${ids}`);
  const packet = await json("packet", SITE, "post");
  assert.equal(packet.requests.length, 1);
  assert.deepEqual(packet.calls.map((x: any) => [x.operation, x.status, x.sent]), [["PostById", "200", '{"id":"1"}'], ["PostById", "200", '{"id":"2"}']]);
  assert.match((await json("packet", SITE, "like")).requests[0].endpoint, /POST .*\/i\/api\/graphql\/\{token\}\/LikePost gql:persisted LikePost$/);
});

test("a refusal with status 200 stands for nothing: the packet and the fixture command take the capture that worked", async () => {
  const refused = await seqOf("LikePost", 0);
  const worked = await seqOf("LikePost", 1);
  const { requests, calls } = await json("packet", SITE, "like");
  assert.deepEqual(requests[0].refused, [`seq ${refused}: status 200, the site's answer is an error: You already liked this post`]);
  assert.equal(requests[0].response, "200 json | {data:{like:str}}");
  assert.equal(requests[0].fixture, `recon fixture ${SITE} ${worked} ${refused} --out fixtures`);
  assert.deepEqual(calls.map((x: any) => x.status), ["200 refused", "200"]);
  const out = join(w.work, "like");
  await json("fixture", SITE, worked, refused, "--out", out);
  const made = readdirSync(out).sort().map((name) => JSON.parse(readFileSync(join(out, name), "utf8")));
  assert.deepEqual(made.map((x) => x.response.refused).sort(), [true, undefined]);
  assert.deepEqual(made.find((x) => !x.response.refused).response.shape, { data: { like: "string" } });
  assert.match(made.find((x) => x.response.refused).id, /-refused-[0-9a-f]{6}$/);
});

test("a packet names the kinds of a list's entries, and with --src those the code never reads", async () => {
  const src = join(w.work, "src");
  mkdirSync(src);
  writeFileSync(join(src, "feed.ts"), 'if (type === "FeedItem" || entry.startsWith("post")) {} // FeedPost, Post, cursor-bottom, Bottom, FeedCursor\n');
  const { requests } = await json("packet", SITE, "feed", "--src", src);
  const feed = requests[0];
  assert.ok(feed.kinds.some((x: string) => /^\$\.data\.feed\.entries\[\]\.content\.__typename: FeedItem \(\d+\), FeedModule \(\d+\), FeedCursor \(\d+\)$/.test(x)), JSON.stringify(feed.kinds));
  const unread = feed.kinds_unread.map((x: string) => x.split(" ")[0]).sort();
  assert.deepEqual(unread, ["FeedModule", "FeedPeople", "promoted-post-<n>", "who-to-follow-<n>"]);
});

test("a packet leaves out what --skip names, and one row without a capture does not stop the others", async () => {
  const { packets } = await json("packet", SITE, "feed", "no-such-row", "--skip", "HomeFeed");
  assert.match(packets[0].skipped, /^\d+ requests by --skip$/);
  assert.ok(!JSON.stringify(packets[0]).includes("HomeFeed"));
  assert.deepEqual(packets[1], { row: "no-such-row", captured: "nothing: no mark(), no request and no snapshot names this row" });
  assert.equal((await w.recon(["packet", SITE, "no-such-row"])).code, 1);
});

test("fixtures keep type tags and entry kinds, invent the rest, give equal numbers different values, and survive a list that is empty here and null there", async () => {
  const out = join(w.work, "feed");
  await json("fixture", SITE, await seqOf("HomeFeed"), "--out", out);
  const text = readFileSync(join(out, readdirSync(out)[0] as string), "utf8");
  const fixture = JSON.parse(text);
  assert.equal(checkFixture(fixture), null);
  assert.ok(!text.includes("Harriet"));
  assert.match(fixture.request.path, /^\/i\/api\/graphql\/\{token\}\/HomeFeed$/);
  const entries = fixture.response.body.data.feed.entries;
  assert.deepEqual(entries.map((x: any) => [x.content.__typename, x.content.itemType]), [["FeedItem", "FeedPost"], ["FeedItem", "FeedPost"], ["FeedModule", "FeedPeople"]]);
  assert.match(entries[0].entryId, /^post-\d{4}$/);
  assert.notEqual(entries[0].entryId, "post-5501");
  const { likes, replies, views } = entries[0].content.post;
  assert.equal(new Set([likes, replies, views]).size, 3);
  // One answer has `people: []`, the other `people: null`; `pinned` is empty in one and filled in the other.
  const shape = fixture.response.shape.data.feed;
  assert.deepEqual(shape.entries[0].content["people?"], []);
  assert.equal(shape.pinned[0].likes, "number");
});

test("fixture --union: one fixture for every form of a request, its missing names optional", async () => {
  const first = await seqOf("save", 0);
  const packet = await json("packet", SITE, "save");
  assert.equal(packet.requests[0].fixture, `recon fixture ${SITE} ${first} --union --out fixtures`);
  const out = join(w.work, "save");
  const { fixtures } = await json("fixture", SITE, first, await seqOf("save", 1), "--union", "--out", out);
  assert.match(fixtures[1].file, /^same form as request/);
  const names = readdirSync(out);
  assert.equal(names.length, 1);
  assert.deepEqual(JSON.parse(readFileSync(join(out, names[0] as string), "utf8")).request.body.shape, { title: "string", "body?": "string", "draft?": "boolean" });
});

test("snap() keeps every row of a long table, says what it cut, and prints the state of a control the page draws itself", async () => {
  await say('__recon.snap("classes", "#classes")');
  await say('__recon.snap("switches", "#switches")');
  assert.match(await say('__recon.snap("short", "#classes", {maxChars: 200})'), /\(CUT from \d+: pass a selector, or \{maxChars\}\)/);
  await ingest(await say('__recon.drain({mode: "full"})'));
  const classes = await json("packet", SITE, "classes");
  assert.equal(classes.shown[0].text.split("\n").length, 53);
  assert.ok(classes.shown[0].text.endsWith("| Circle 52 | inactive |"));
  const switches = await json("packet", SITE, "switches");
  assert.equal(switches.shown[0].text, "[switch] Show previews: on\n[switch] Autoplay: off\n[checkbox] Mail me: checked\n- Weekly digest [checkbox] digest: not checked");
  const short = await json("packet", SITE, "short");
  assert.match(short.shown[0].cut, /^the page's text was cut at \d+ of \d+ characters/);
  assert.match(short.open.join("\n"), /a snapshot of this row is cut/);
});
