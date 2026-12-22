/**
 * End-to-end tests of the capture work an agent does on a real page, against
 * the board site: installing the shim cheaply (a seed page and one line, a
 * file, a loader, an init script), the page's own start-up requests, the data
 * inside the document, "did that action write", what the page showed, the
 * packet a builder works from, downloads, a browser tool's network listing,
 * and a ledger that is read while it is written.
 */
import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { pathToFileURL } from "node:url";
import { checkFixture, violation, type Fixture } from "../../src/fixture-format.ts";
import { INSTALL_LINE } from "../../src/shim/build.ts";
import { BOARD, BOARD_STEPS, boardSession, type BoardSession } from "./board-session.ts";
import { BOARD_CONTENT, startBoardSite } from "./board-site.ts";
import type { Page } from "./browser.ts";
import { asSavedToolResult, CLI, exec, ROOT, SHIM } from "./harness.ts";

let s: BoardSession;
const json = async (args: string[]): Promise<Record<string, any>> => {
  const result = await s.world.recon([...args, "--json"]);
  assert.equal(result.code, 0, `recon ${args.join(" ")} -> ${result.stdout}${result.stderr}`);
  return result.json();
};
/** Port numbers differ from run to run. */
const strip = (text: string): string => text.replace(/(board\.test):\d+/g, "$1");
const everyContent = (): string[] => [...Object.values(BOARD_CONTENT).flat()];
const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));
/** A page of the board site, loaded and started, without the shim. */
const openBoard = async (query = ""): Promise<Page> => {
  const page = await s.browser.newPage();
  await page.goto(`${s.site.origin}/${query}`);
  await page.evaluate("await window.started.then(() => 1)");
  return page;
};
const INSTALLED = /^recon \d+\.\d+\.\d+ installed \| capture [0-9a-f]{6} \| http:\/\/board\.test/;

before(async () => {
  s = await boardSession();
});

after(async () => {
  await s?.close();
});

// ---- installing the shim ------------------------------------------------------

test("install: `recon serve` seeds a tab once; after that one short line installs the shim, on a page whose policy forbids eval", async () => {
  // The server says what it serves and how to use it, and serves only the shim, on the loopback address.
  assert.match(s.serve.head.serving, /^http:\/\/127\.0\.0\.1:\d+\/ until this process is stopped \(the shim, \d+ characters, and nothing else\)$/);
  assert.equal(s.serve.head.install.length, 4);
  assert.ok((s.serve.head.install[0] as string).includes(INSTALL_LINE));
  assert.ok((s.serve.head.install[1] as string).includes(`navigate the tab to ${s.serve.seed} and then to the site`));
  const js = await fetch(`${s.serve.seed}shim.js`);
  assert.equal((await js.text()).trim(), SHIM);
  assert.match(js.headers.get("content-type") ?? "", /^text\/javascript/);
  assert.equal(js.headers.get("access-control-allow-origin"), "*");
  assert.equal(await (await fetch(`${s.serve.seed}shim.txt`)).text(), SHIM);
  assert.equal((await fetch(`${s.serve.seed}etc/passwd`)).status, 404);
  const seedPage = await (await fetch(s.serve.seed)).text();
  assert.ok(seedPage.includes("window.name = ") && seedPage.includes("recon seed"));
  // A second server on the same port is refused with a reason, not a stack trace.
  const port = new URL(s.serve.seed).port;
  const second = await s.world.recon(["serve", "--port", port]);
  assert.equal(second.code, 1);
  assert.match(second.stdout, new RegExp(`port ${port} on 127\\.0\\.0\\.1 is in use`));

  // The line is short, and on a tab that was never seeded it says what to do and installs nothing.
  assert.ok(INSTALL_LINE.length < 260, `${INSTALL_LINE.length} characters`);
  assert.match(s.install.unseeded, /^recon: no shim in this tab\. Run `recon serve`, navigate this tab to its seed URL, navigate back, evaluate this line again$/);
  // Seeded: the same line installs. The page's own scripts may not eval: only the browser tool's evaluation can.
  assert.match(s.install.seeded, INSTALLED);
  assert.match(s.install.seeded, /wrappers: fetch, XMLHttpRequest, sendBeacon, WebSocket, EventSource, form submit, link clicks/);
  assert.ok(s.install.seeded.includes(`after a reload or a navigation, in this tab: ${INSTALL_LINE}`), s.install.seeded);
  assert.equal(await s.page.evaluate('await new Promise((done) => setTimeout(() => { try { (0, eval)("1"); done("eval allowed"); } catch { done("eval blocked"); } }, 0))'), "eval blocked");
});

test("install: after a reload, a navigation on the same origin, and on a page that uses window.name itself, the same line brings the shim back with its records", async () => {
  const page = await s.browser.newPage();
  try {
    await page.goto(s.serve.seed);
    await page.goto(`${s.site.origin}/`);
    const first = String(await page.evaluate(INSTALL_LINE));
    assert.match(first, INSTALLED);
    const capture = /capture ([0-9a-f]{6})/.exec(first)?.[1];
    assert.match(String(await page.evaluate(INSTALL_LINE)), /already installed/);
    await page.evaluate('__recon.mark("refresh the feed", {feature: "feed"})');
    await page.evaluate("await board.refresh().then(() => 1)");

    await page.reload();
    assert.equal(await page.evaluate("typeof window.__recon"), "undefined");
    const again = String(await page.evaluate(INSTALL_LINE));
    assert.match(again, INSTALLED);
    assert.equal(/capture ([0-9a-f]{6})/.exec(again)?.[1], capture);
    assert.match(again, /held: 1 record \(.*, 1 carried over the last navigation/);
    assert.match(again, /action: "refresh the feed"/);

    await page.goto(`${s.site.origin}/thread/t-1`);
    assert.equal(await page.evaluate("typeof window.__recon"), "undefined");
    const third = String(await page.evaluate(INSTALL_LINE));
    assert.equal(/capture ([0-9a-f]{6})/.exec(third)?.[1], capture);
    await page.evaluate('__recon.mark("load the thread", {feature: "thread"})');
    await page.evaluate("await thread.load().then(() => 1)");
    assert.match(strip(String(await page.evaluate("await __recon.drain({since: 0, wait: 500})"))), /fetch GET 200 board\.test\/api\/thread\/t-1 -> json\{id:str,posts:num\}/);

    // A page that keeps something of its own in window.name: the shim does not take the name, the copy in sessionStorage serves.
    await page.evaluate('name = "the page\'s own window name"; 1');
    await page.reload();
    assert.match(String(await page.evaluate(INSTALL_LINE)), INSTALLED);
    assert.equal(await page.evaluate("name"), "the page's own window name");
    assert.match(String(await page.evaluate("__recon.status()")), /the shim's text stays in sessionStorage\)/);
  } finally {
    await page.close();
  }
});

test("install: the seed page and the line work under every policy of a page, because the browser tool's own evaluation is exempt from it", async () => {
  for (const policy of ["none", "eval", "locked", "strict"]) {
    const page = await s.browser.newPage();
    try {
      await page.goto(s.serve.seed);
      await page.goto(`${s.site.origin}/?csp=${policy}`);
      await page.evaluate("await window.started.then(() => 1)");
      assert.match(String(await page.evaluate(INSTALL_LINE)), INSTALLED, policy);
      await page.reload();
      assert.equal(await page.evaluate("typeof window.__recon"), "undefined");
      assert.match(String(await page.evaluate(INSTALL_LINE)), INSTALLED, `${policy}, after a reload`);
      // The recorder works there: a request of the page is captured.
      await page.evaluate("await board.refresh().then(() => 1)");
      assert.match(strip(String(await page.evaluate("await __recon.drain({wait: 500})"))), /xhr POST 200 board\.test\/api\/rpc\?method method=feed\.list /, policy);
    } finally {
      await page.close();
    }
  }
});

test("install: the file route puts the shim into a tab without a server and without pasting it", async () => {
  const how = (await json(["shim"])).install as string[];
  const file = /, in (.*shim\.js)$/.exec((await json(["shim"])).shim as string)?.[1] as string;
  assert.equal(readFileSync(file, "utf8").trim(), SHIM);
  const route = how[2] as string;
  const addInput = /a\) evaluate {2}(.*?) {2}b\)/.exec(route)?.[1] as string;
  const readFile = /c\) evaluate {2}(.*?) {2}d\) step 1/.exec(route)?.[1] as string;
  assert.ok(addInput && readFile, route);
  assert.ok(route.includes(`upload ${file} into that input`), route);
  const page = await openBoard();
  try {
    assert.match(String(await page.evaluate(INSTALL_LINE)), /^recon: no shim in this tab/);
    await page.evaluate(`${addInput}; 1`);
    assert.equal(await page.evaluate('document.querySelector(\'input[aria-label="recon shim file"]\').id'), "__recon_in");
    assert.ok(route.includes("find it by its label, recon shim file"));
    await page.setFiles("#__recon_in", [file]);
    await page.evaluate(`${readFile}; 1`);
    assert.equal(await page.evaluate('document.querySelectorAll("#__recon_in").length'), 0);
    assert.match(String(await page.evaluate(INSTALL_LINE)), INSTALLED);
  } finally {
    await page.close();
  }
});

test("install: the loader line loads the shim from the local server by the first way the page's policy allows, and says so when none is allowed", async () => {
  const loader = /evaluate {2}(.*)$/.exec(s.serve.head.install[3] as string)?.[1] as string;
  assert.ok(loader.includes(`${s.serve.seed}`.replace(/\/$/, "")), loader);
  const tryOn = async (query: string): Promise<string> => {
    const page = await s.browser.newPage();
    try {
      await page.goto(`${s.site.origin}/${query}`);
      const answer = String(await page.evaluate(loader));
      assert.equal(await page.evaluate("typeof window.__recon"), /installed/.test(answer) ? "object" : "undefined");
      return answer;
    } finally {
      await page.close();
    }
  };
  // No policy, or a nonce policy with strict-dynamic (a script may load further scripts): a module import.
  // A policy that keeps foreign scripts out but allows fetch and eval: the text is fetched.
  assert.match(await tryOn("?csp=none"), /^recon \d+\.\d+\.\d+ installed by import \|/);
  assert.match(await tryOn("?csp=strict"), /^recon \d+\.\d+\.\d+ installed by import \|/);
  assert.match(await tryOn("?csp=eval"), /^recon \d+\.\d+\.\d+ installed by fetch \|/);
  // A nonce policy without strict-dynamic refuses the import and runs a script element that carries the page's nonce.
  assert.match(await tryOn("?csp=locked"), /^recon \d+\.\d+\.\d+ installed by a script element \|/);
  // Own-origin scripts and requests only, no nonce, no eval: all three are refused. The line answers in words,
  // and the seed page or the file route is the way.
  assert.match(await tryOn("?csp=closed"), /^recon: this page cannot load the shim from http:\/\/127\.0\.0\.1:\d+ \(.*\)\. Use the seed page or the file route: `recon shim`$/);
});

test("install before the page's scripts: a driver's init script takes shim.js as it is, and then nothing of the page's start-up is missed", async () => {
  const page = await s.browser.newPage();
  try {
    await page.addInitScript(SHIM);
    await page.goto(`${s.site.origin}/`);
    await page.evaluate("await window.started.then(() => 1)");
    const missed = String(await page.evaluate("__recon.missed()"));
    assert.match(missed, /^recon missed \| 0 of 3 fetch\/XHR\/beacon calls/);
    assert.ok(missed.includes("nothing missed"));
    const index = strip(String(await page.evaluate("await __recon.drain({wait: 500})")));
    assert.match(index, /fetch POST 200 board\.test\/api\/rpc\?method method=board\.bootstrap json\{method:str,params:\{board:str\}\} -> json/);
    assert.match(index, /fetch POST 200 board\.test\/api\/rpc\?method method=feed\.list /);
    assert.match(index, /fetch GET 200 board\.test\/api\/unread -> json\{unread:num\}/);
    // The page works as before under the wrappers.
    assert.deepEqual(await page.evaluate("await window.started.then((all) => all[2])"), { unread: s.site.state.unread });
  } finally {
    await page.close();
  }
});

// ---- the page's own start-up requests -------------------------------------------

test("pageload(): what the page sent before the shim existed, through a fetch reference it saved, is recorded with method and body; missed() names operation, method and path", async () => {
  // Before: the browser's list knows the URLs of the start-up calls, not their methods.
  const before = strip(s.missedBefore).split("\n");
  assert.match(before[0] as string, /^recon missed \| 3 of 3 fetch\/XHR\/beacon calls .* \(0 bypassed the wrappers, 3 made before install\)$/);
  assert.ok(before.some((l) => /^before-install fetch 200 \? board\.test\/api\/rpc\?method \?method=board\.bootstrap at -/.test(l)), s.missedBefore);
  assert.ok(before.some((l) => /^before-install fetch 200 \? board\.test\/api\/rpc\?method \?method=feed\.list at -/.test(l)));
  assert.ok(before.some((l) => /^before-install fetch 200 \? board\.test\/api\/unread at -/.test(l)));
  assert.ok(s.missedBefore.includes("`await __recon.pageload()`"));

  // pageload(): the same three, now with method, body shape and answer shape, under one action.
  const load = strip(s.pageload).split("\n");
  assert.match(load[0] as string, /^recon pageload \| board\.test\/ \| 3 requests sent by the page's own start-up, recorded with method and body \(seq 2-4\)$/);
  assert.equal(load[1], '# action "page load"');
  assert.ok(load.includes("2 fetch POST 200 board.test/api/rpc?method method=board.bootstrap json{method:str,params:{board:str}} -> json{result:{board:{id:str,title:str},members:{<id>:{2 keys}}}}"), s.pageload);
  assert.ok(load.includes("3 fetch POST 200 board.test/api/rpc?method method=feed.list json{method:str,params:{board:str,limit:num}} -> json{result:{feed:[{6 keys}],unread:num}}"));
  assert.ok(load.includes("4 fetch GET 200 board.test/api/unread -> json{unread:num}"));
  assert.match(load.at(-1) as string, /ran the page's start-up a second time, in a hidden frame/);
  // The copy ran under the page's own policy: its scripts carry a nonce the server never gave to this document.
  const nonces = s.site.documents.map((d) => /nonce="([^"]+)"/.exec(d)?.[1]).filter((n) => n !== undefined);
  assert.ok(nonces.length >= 3 && new Set(nonces).size === nonces.length, "every response has its own nonce");
  // Nothing is left of the frame, and the page was not touched.
  assert.equal(await s.page.evaluate('document.querySelectorAll("iframe").length'), 0);
  assert.equal(await s.page.evaluate("document.title"), "Board");

  // After: each missed call names the captured request that has its method and body.
  const afterLoad = strip(s.missedAfter).split("\n");
  assert.match(afterLoad[0] as string, /\| 3 of them have a captured request of the same operation \(seq given\)$/);
  assert.ok(afterLoad.includes("before-install fetch 200 POST board.test/api/rpc?method ?method=board.bootstrap = seq 2 at -0.0s") || afterLoad.some((l) => /^before-install fetch 200 POST board\.test\/api\/rpc\?method \?method=board\.bootstrap = seq 2 at -\d/.test(l)), s.missedAfter);
  assert.ok(afterLoad.some((l) => /^before-install fetch 200 POST board\.test\/api\/rpc\?method \?method=feed\.list = seq 3 at -/.test(l)));
  assert.ok(afterLoad.some((l) => /^before-install fetch 200 GET board\.test\/api\/unread = seq 4 at -/.test(l)));
  // The shim's own request for the document is not a missed call.
  assert.ok(!afterLoad.some((l) => / board\.test\/ /.test(l) && !l.startsWith("recon missed")), s.missedAfter);
  // At the end of the session: the one call that went through the saved reference after install.
  const end = strip(s.missedEnd).split("\n");
  assert.equal(end.filter((l) => l.startsWith("bypassed ")).length, 1);
  assert.ok(end.some((l) => /^bypassed fetch 200 \? board\.test\/api\/me at \+/.test(l)), s.missedEnd);

  // In the ledger: the three requests as they were sent, labelled as a repeated load.
  const boot = await json(["show", BOARD, "2", "--body"]);
  assert.equal(boot.request.method, "POST");
  assert.match(boot.request.capture, /seq 2 \(shim; sent while pageload\(\) repeated the page's start-up in a frame\)/);
  const sent = s.site.seen.filter((r) => r.path === "/api/rpc?method=board.bootstrap");
  assert.equal(boot.request_body, sent[0]?.body);
  assert.ok(boot.response_body.includes(BOARD_CONTENT.userId), "the answer is stored raw");
  // The warnings count what the ledger lacks: the call through the saved reference, not the three that were captured after all.
  const warnings = s.ingest.json().warnings as string[];
  assert.equal(warnings.length, 2, JSON.stringify(warnings));
  assert.match(warnings[0] as string, /^1 call went around the wrappers .* NOT in the ledger/);
  assert.match(warnings[1] as string, /^3 calls the recorder did not see have a captured request of the same operation/);
});

test("pageload() repeats the page's start-up and nothing else: the site received the document and the start-up calls, no action of the page", async () => {
  const site = await startBoardSite();
  const page = await s.browser.newPage();
  try {
    await page.goto(s.serve.seed);
    await page.goto(`${site.origin}/`);
    await page.evaluate("await window.started.then(() => 1)");
    await page.evaluate(INSTALL_LINE);
    const from = site.seen.length;
    await page.evaluate('__recon.mark("load the board", {feature: "board-load"})');
    const text = String(await page.evaluate("await __recon.pageload()"));
    // Under a marked action, the repeated load belongs to that inventory row.
    assert.ok(text.includes('# action "load the board" feature=board-load'), text);
    // (The icon is the browser's own request for the tab, whenever it gets to it.)
    const got = site.seen.slice(from).filter((r) => r.path !== "/favicon.ico").map((r) => `${r.method} ${r.path}`).sort();
    assert.deepEqual(got, ["GET /", "GET /api/unread", "GET /assets/app.4f2a.js", "POST /api/rpc?method=board.bootstrap", "POST /api/rpc?method=feed.list"]);
    assert.deepEqual(site.state, { unread: 3, drafts: 0, starred: [] });
  } finally {
    await page.close();
    await site.close();
  }
});

test("ingest --from-network-log: a browser tool's network listing adds the requests the ledger lacks, as method, URL and status", async () => {
  const o = s.site.origin;
  // As the desktop app's browser prints it; in a saved tool result the text sits inside JSON.
  const listing = [
    `[1193.5] GET ${o}/ → 200 OK (from an earlier page load)`,
    `[1193.9] POST ${o}/api/rpc?method=board.bootstrap → 200 OK (from an earlier page load)`,
    `[1194.2] POST ${o}/api/rpc?method=feed.search → 200 OK`,
    `[1194.3] GET ${o}/api/me?v=REDACTED → 200 OK`,
    `[1194.4] GET ${o}/api/unread → 200 OK`,
    `[1194.5] POST ${o}/api/rpc?method=feed.search → 200 OK`,
    `[1194.6] GET ${o}/api/slow → pending`,
  ].join("\n");
  const file = join(s.world.work, "network.json");
  writeFileSync(file, asSavedToolResult(listing, o));
  const world = s.world;
  const copy = async (args: string[]): Promise<Record<string, any>> => (await world.recon([...args, "--json"])).json();
  // Into a copy of the site, so that the other tests keep their ledger.
  await world.recon(["ingest", "board-net", s.drainFile]);
  const first = await copy(["ingest", "board-net", file, "--from-network-log"]);
  assert.equal(first.ingested.source, "network listing (methods, URLs and statuses; no bodies)");
  // The document, the bootstrap call and the unread count are in the ledger with their bodies: not added again.
  assert.match(first.ingested.already_captured, /^3 rows of the listing are requests the ledger already holds/);
  assert.equal(first.ingested.added, 4);
  assert.ok((first.warnings as string[]).some((w) => /^1 URL of the listing carries query values the browser tool masked \(REDACTED\)/.test(w)), JSON.stringify(first.warnings));
  const rows = (await copy(["list", "board-net", "--all", "--fields", "kind", "--limit", "500"])).requests as any[];
  const listed = rows.filter((r) => r.kind === "listed").map((r) => `${r.method} ${r.status} ${strip(r.target)}`);
  assert.deepEqual(listed, ["POST 200 board.test/api/rpc?method ?method=feed.search", "GET 200 board.test/api/me?v", "POST 200 board.test/api/rpc?method ?method=feed.search", "GET ERR board.test/api/slow"]);
  // The operation the capture never saw is an endpoint now, with its method.
  const endpoints = (await copy(["endpoints", "board-net"])).endpoints as any[];
  assert.ok(endpoints.some((e) => e.method === "POST" && e.operation === "?method=feed.search" && String(e.calls).startsWith("2 ")), JSON.stringify(endpoints.map((e) => e.operation)));
  const shown = await copy(["show", "board-net", String(rows.find((r) => r.kind === "listed").seq)]);
  assert.match(shown.request.note, /^from a browser network listing: the method, URL and status only, no headers and no bodies$/);
  // The same listing again changes nothing; the flag is not needed when the file holds nothing else.
  const again = await copy(["ingest", "board-net", file]);
  assert.equal(again.ingested.added, 0);
  assert.equal(again.ingested.duplicates, 4);
  // A file with no listing in it is refused.
  const junk = join(s.world.work, "not-a-listing.txt");
  writeFileSync(junk, "nothing here");
  const refused = await world.recon(["ingest", "board-net", junk, "--from-network-log"]);
  assert.equal(refused.code, 1);
  assert.match(refused.stdout, /holds no row of a network listing/);
});

// ---- did that action write? -------------------------------------------------------

test("check(): after each action, whether its requests arrived and which of them look state-changing, in two or three lines", () => {
  const check = (label: string): string[] => strip(s.checks.get(label) as string).split("\n");
  for (const step of BOARD_STEPS) assert.ok(check(step.label).length <= 3, `${step.label}: ${s.checks.get(step.label)}`);

  // A POST that only fetches: named, not called a write.
  assert.deepEqual(check("refresh the feed"), ['recon check | action "refresh the feed" | 1 request (seq 5-5): all answered', "writes: none by method or name | 1 non-GET named like a fetch (feed.list)"]);
  // A write by its name, in the path and in an RPC method.
  assert.deepEqual(check("star post p-2"), ['recon check | action "star post p-2" | 1 request (seq 8-8): all answered', 'writes: 1 state-changing: seq 8 POST /api/posts/p-2/star (the name "star" reads like a mutation)']);
  assert.equal(check("save a draft")[1], 'writes: 1 state-changing: seq 9 POST /api/rpc method=draft.update (the name "draft.update" reads like a mutation)');
  assert.deepEqual(check("count unread"), ['recon check | action "count unread" | 1 request (seq 10-10): all answered', "writes: none by method or name"]);
  // A neutral name that does write: the request is named as one that may, telemetry is left out, and the answer
  // of a request that was sent before the action and again during it gives the change away.
  assert.deepEqual(check("tidy the feed"), [
    'recon check | action "tidy the feed" | 3 requests (seq 11-13): all answered',
    "writes: none by method or name | 1 that may write (a non-GET whose name says nothing): seq 11 POST /api/rpc method=feed.touch | 1 telemetry-like left out",
    "re-read: seq 12 /api/unread answers differently than seq 10 did before this action: state changed in between (by this action, or by someone else)",
  ]);
  assert.equal(s.site.state.unread, 0, "the site did change");
  // An action that sends nothing, and one whose request went around the recorder: told apart at once.
  assert.deepEqual(check("look at the folders"), ['recon check | action "look at the folders" | 0 requests: none arrived: the action sent nothing (the data was in the page already), or the page has not reacted yet', "writes: nothing was sent"]);
  assert.equal(check("use the old client")[0], 'recon check | action "use the old client" | 0 requests: none through the recorder | 1 more went around the recorder (/api/me): __recon.missed()');
  // Three link clicks: the check waits until each is known to have left the page in place.
  assert.equal(check("download the files")[0], 'recon check | action "download the files" | 3 requests (seq 14-16): all answered');

  // mark() itself confirms the action before it in one clause (feedback: a silent capture must be noticed at once).
  const mark = (label: string): string => s.marks.get(label) as string;
  assert.equal(mark("refresh the feed"), 'recon: action "refresh the feed" from seq 5 | previous "page load": 3 requests, all answered');
  assert.equal(mark("look at the folders"), 'recon: action "look at the folders" from seq 14 | previous "tidy the feed": 3 requests, all answered');
  assert.equal(mark("use the old client"), 'recon: action "use the old client" from seq 14 | previous "look at the folders": 0 requests (nothing was sent)');
  assert.equal(mark("download the files"), 'recon: action "download the files" from seq 14 | previous "use the old client": 0 requests, 1 more went around the recorder (__recon.missed())');
  assert.equal(s.lastMark, 'recon: no action; requests are recorded as background | previous "download the files": 3 requests, all answered');
});

// ---- data inside the document -------------------------------------------------------

test("pagedata(): the data inside the page's HTML by name, size and shape, without a value; the document goes to the ledger", async () => {
  const lines = strip(s.pagedata).split("\n");
  assert.match(lines[0] as string, /^recon pagedata \| board\.test\/ \| document \d+ chars, stored as seq 1 \| 7 data spots$/);
  assert.match(lines[1] as string, /^variable __BOOT__ \| json \d+ chars \| \{user:\{id:str,name:str,role:str\},board:\{id:str,title:str,unread:num\},labels:\{<id>:\{2 keys\}\},token:str\}$/);
  assert.match(lines[2] as string, /^variable SETTINGS \| json \d+ chars \| \{theme:str,folders:\[str\],owner:str\}$/);
  // A JavaScript literal is listed, and said not to be a spot; the page's own API object (functions) is not data.
  assert.match(lines[3] as string, /^variable CONFIG \| not JSON \d+ chars \(a JavaScript literal: no page-fixture spot\) \| keys apiBase,flags,build$/);
  assert.match(lines[4] as string, /^script __DATA__ \| json \d+ chars \| \{props:\{pageProps:\{2 keys\}\},buildId:str\}$/);
  // JSON scripts without an id: no locator names them, and each is listed, by its place among them.
  assert.match(lines[5] as string, /^script #1 \(application\/json, no id\) \| json \d+ chars \(a script without an id: no page-fixture spot\) \| \{tour:\{step:num,owner:str\}\}$/);
  assert.match(lines[6] as string, /^script #2 \(application\/json, no id\) \| json \d+ chars \(a script without an id: no page-fixture spot\) \| \{payload:\{board:str,count:num\}\}$/);
  assert.match(lines[7] as string, /^attribute data-page \(element app\) \| json \d+ chars \| \{component:str,props:\{count:num,owner:str\}\}$/);
  assert.ok(!s.pagedata.includes("variable board"));
  // Names and kinds only: nothing the document says is in the listing.
  for (const value of everyContent()) assert.ok(!s.pagedata.includes(value), `pagedata() printed "${value}"`);
  // One value, when asked for.
  assert.ok(s.pagedataShow.includes(`"owner":"${BOARD_CONTENT.userName}"`), s.pagedataShow);

  // The ledger holds the document as the server sent it: with this response's nonce, character for character.
  const stored = JSON.parse(readFileSync(join(s.world.ledger, BOARD, "bodies", "1.json"), "utf8")).response.text as string;
  assert.ok(s.site.documents.includes(stored), "the stored document is one the site served");

  const docs = await json(["page", BOARD]);
  assert.equal(docs.count, "1 document");
  assert.deepEqual({ ...docs.documents[0], url: strip(docs.documents[0].url) }, { seq: 1, url: "board.test/", chars: stored.length, spots: 4, other: 3, names: "__BOOT__, SETTINGS, __DATA__, data-page (element app)" });
  const one = await json(["page", BOARD, "1"]);
  assert.equal(one.count, "7 data spots (4 a page fixture can name)");
  assert.deepEqual(one.spots.map((x: any) => `${x.name}: ${x.kind}`), ["variable __BOOT__: json", "variable SETTINGS: json", "variable CONFIG: not JSON", "script __DATA__: json", "script #1 (application/json, no id): json, no locator", "script #2 (application/json, no id): json, no locator", "attribute data-page (element app): json"]);
  const anonymous = await json(["page", BOARD, "1", "--show", "script #2"]);
  assert.deepEqual(JSON.parse(anonymous.value), { payload: { board: BOARD_CONTENT.boardTitle, count: 3 } });
  for (const value of everyContent()) assert.ok(!JSON.stringify(one).includes(value), `\`recon page\` printed "${value}"`);
  // A value only when asked, whole or at a path.
  const posts = await json(["page", BOARD, "1", "--show", "__DATA__@props.pageProps.posts"]);
  assert.deepEqual(JSON.parse(posts.value).map((p: any) => p.subject), BOARD_CONTENT.subjects.slice(0, 2));
  const literal = await json(["page", BOARD, "1", "--show", "CONFIG"]);
  assert.match(literal.value, /^\{apiBase: "\/api", flags: \{beta: true, owner: '/);
  const nothing = await s.world.recon(["page", BOARD, "1", "--show", "NOPE"]);
  assert.equal(nothing.code, 1);
  assert.match(nothing.stdout, /no data spot named \\"NOPE\\"/);
});

test("fixture --page: a document fixture in the kit's format, the real structure around each spot, invented values inside, readable by a browser", async () => {
  const out = join(s.world.work, "page-fixtures");
  const written = await json(["fixture", BOARD, "--page", "1", "--out", out]);
  assert.equal(written.fixtures.length, 1);
  assert.match(written.fixtures[0].response, /^200 document with 4 data spots: variable __BOOT__, variable SETTINGS, script __DATA__, attribute data-page \(element app\)$/);
  const files = readdirSync(out);
  assert.equal(files.length, 1);
  const text = readFileSync(join(out, files[0] as string), "utf8");
  const fixture = JSON.parse(text) as Fixture;
  assert.equal(checkFixture(fixture), null);
  assert.match(fixture.id, /^page-root-[0-9a-f]{6}$/);
  assert.equal(`${fixture.id}.json`, files[0]);
  // An ordinary fixture of the navigation request, plus response.page.
  assert.deepEqual({ method: fixture.request.method, path: fixture.request.path, body: fixture.request.body, effect: fixture.request.effect }, { method: "GET", path: "/", body: { kind: "none", shape: null }, effect: "read" });
  assert.equal(fixture.request.origin.replace(/:\d+$/, ""), "http://board.test");
  assert.deepEqual({ status: fixture.response.status, kind: fixture.response.body_kind, shape: fixture.response.shape }, { status: 200, kind: "text", shape: null });
  assert.match(fixture.response.headers["content-type"] as string, /^text\/html/);
  const page = fixture.response.page as NonNullable<Fixture["response"]["page"]>;
  assert.deepEqual(page.data.map((d) => d.from), [{ variable: "__BOOT__" }, { variable: "SETTINGS" }, { script: "__DATA__" }, { attribute: "data-page", element: "app" }]);
  // The shapes are those of the real values; keys that are ids are a map, never required keys.
  assert.deepEqual(page.data[0]?.shape, { user: { id: "string", name: "string", role: "string" }, board: { id: "string", title: "string", unread: "number" }, labels: { "*": { name: "string", color: "string" } }, token: "string" });
  assert.deepEqual(page.data[1]?.shape, { theme: "string", folders: ["string"], owner: "string" });
  assert.deepEqual(page.data[2]?.shape, { props: { pageProps: { posts: [{ id: "string", subject: "string", unread: "boolean" }], cursor: "null" } }, buildId: "string" });
  assert.deepEqual(page.data[3]?.shape, { component: "string", props: { count: "number", owner: "string" } });
  // Nothing the document said: no name, title, id, token, or key of the map.
  for (const value of [...everyContent(), "Folder", "Guest", "dark", "hw1", "r1024", "x9k2"]) assert.ok(!text.includes(value), `the page fixture contains "${value}"`);
  // What is not a spot is said, and the script the document loads stays (without its nonce).
  assert.ok(
    fixture.x_recon.notes?.some((n) => n === "not written as spots: variable CONFIG (a JavaScript literal, not JSON), script #1 (application/json, no id) (a JSON script without an id: no locator names it), script #2 (application/json, no id) (a JSON script without an id: no locator names it)"),
    JSON.stringify(fixture.x_recon.notes),
  );
  assert.ok(fixture.x_recon.notes?.some((n) => /^maps .*variable __BOOT__: \$\.labels$/.test(n)));
  const body = fixture.response.body as string;
  assert.ok(body.includes('<script src="/assets/app.4f2a.js"></script>') && !body.includes("nonce"), body);
  // The real structure: the same assignment forms, script id and type, element and attribute.
  assert.match(body, /<script>window\.__BOOT__ = \{"user":/);
  assert.match(body, /<script>var SETTINGS = JSON\.parse\("\{\\"theme\\":/);
  assert.match(body, /<script id="__DATA__" type="application\/json">\{"props":/);
  assert.match(body, /<div id="app" data-page="\{&quot;component&quot;:/);

  // The proof that the locators work: a browser loads the document and reads each spot the way the format says.
  const tab = await s.browser.newPage();
  try {
    await tab.evaluate(`document.open(); document.write(${JSON.stringify(body)}); document.close(); 1`);
    const read: unknown[] = [
      await tab.evaluate("window.__BOOT__"),
      await tab.evaluate("SETTINGS"),
      await tab.evaluate('JSON.parse(document.querySelector("script#__DATA__").textContent)'),
      await tab.evaluate('JSON.parse(document.querySelector("#app").getAttribute("data-page"))'),
    ];
    read.forEach((value, i) => {
      assert.ok(value && typeof value === "object", `spot ${i} is readable`);
      assert.equal(violation(value, page.data[i]?.shape as never), null, `spot ${i}`);
    });
    // Invented, in the format of the real thing: an id stays an id-like text, a count stays a number.
    assert.equal(typeof (read[0] as any).board.unread, "number");
    assert.equal(Object.keys((read[0] as any).labels).length, 2);
  } finally {
    await tab.close();
  }

  // One spot at a path: the shape is the one at the path, the body keeps only the way down to it.
  const narrow = join(s.world.work, "page-fixtures-narrow");
  await json(["fixture", BOARD, "--page", "1", "--spot", "__DATA__@props.pageProps", "--out", narrow]);
  const one = JSON.parse(readFileSync(join(narrow, readdirSync(narrow)[0] as string), "utf8")) as Fixture;
  assert.deepEqual(one.response.page?.data, [{ from: { script: "__DATA__" }, at: "props.pageProps", shape: { posts: [{ id: "string", subject: "string", unread: "boolean" }], cursor: "null" } }]);
  assert.match(one.response.body as string, /<script id="__DATA__" type="application\/json">\{"props":\{"pageProps":\{"posts":\[/);
  assert.ok(!(one.response.body as string).includes("buildId") && !(one.response.body as string).includes("__BOOT__"));
  assert.notEqual(one.id, fixture.id);
  // What cannot be a spot is refused with the reason.
  const literal = await s.world.recon(["fixture", BOARD, "--page", "1", "--spot", "CONFIG", "--out", narrow]);
  assert.equal(literal.code, 1);
  assert.match(literal.stdout, /cannot be a page-fixture spot: its text is a JavaScript literal, not JSON/);
  const notDoc = await s.world.recon(["fixture", BOARD, "--page", "5", "--out", narrow]);
  assert.equal(notDoc.code, 1);
  assert.match(notDoc.stdout, /request 5 holds no data spot a page fixture can name/);
});

test("the kit's own loader reads what recon writes: request fixtures, a map, and a page fixture whose spots its reader finds", async (t) => {
  // The reader of the fixture format is the kit, next to this folder in the skill. recon used alone has no kit.
  const kitSource = join(ROOT, "..", "kit", "packages", "site-kit", "src");
  if (!existsSync(join(kitSource, "fixtures.ts"))) return t.skip("no kit next to this folder");
  const kit: { loadFixtures: (dir: string) => Fixture[] } = await import(pathToFileURL(join(kitSource, "fixtures.ts")).href);
  const reader: { readSpot: (html: unknown, spot: object) => unknown } = await import(pathToFileURL(join(kitSource, "page-data.ts")).href);
  const out = join(s.world.work, "kit-fixtures");
  // Every request of the board except the downloads (no body to describe), and the document.
  const requests = (await json(["list", BOARD, "--all", "--limit", "500", "--fields", "kind"])).requests as { seq: number; kind: string }[];
  const seqs = requests.filter((r) => r.kind !== "document" && r.kind !== "link").map((r) => String(r.seq));
  assert.equal((await s.world.recon(["fixture", BOARD, ...seqs, "--out", out])).code, 0);
  assert.equal((await s.world.recon(["fixture", BOARD, "--page", "1", "--out", out])).code, 0);
  const written = readdirSync(out);
  const loaded = kit.loadFixtures(out);
  assert.equal(loaded.length, written.length);
  assert.deepEqual(loaded.map((f) => `${f.id}.json`).sort(), [...written].sort());
  // A map survives the kit's reading as a map.
  const bootstrap = loaded.find((f) => f.request.discriminator?.value === "board.bootstrap");
  assert.deepEqual((bootstrap?.response.shape as any).result.members, { "*": { name: "string", role: "string" } });
  assert.deepEqual(bootstrap?.request.discriminator, { in: "body", key: "method", value: "board.bootstrap" });
  // The page fixture: the kit's reader finds every spot in the document by its locator.
  const page = loaded.find((f) => f.response.page);
  assert.equal(page?.response.page?.data.length, 4);
  for (const spot of page?.response.page?.data ?? []) {
    const value = reader.readSpot(page?.response.body, { ...spot.from, ...(spot.at ? { at: spot.at } : {}) });
    assert.equal(violation(value, spot.shape as never), null, JSON.stringify(spot.from));
  }
});

// ---- what the page showed, and the packet ---------------------------------------------

test("snap(): the visible text of a region with its structure and states, stored under the inventory row", async () => {
  assert.match(s.snaps.feed, /^recon snap "feed" \| \d+ chars, 3 lines \| 3 items, 1 unread, 1 pinned, 1 selected \| goes to the ledger with the next full drain/);
  assert.match(s.snaps.board, /^recon snap "board" \| \d+ chars, \d+ lines \| 3 headings, 10 items, 1 unread, 1 pinned, 2 selected, 1 tables, 3 rows, 1 disabled \|/);
  assert.equal(s.snaps.none, 'recon snap: no element matches "#no-such-region". Nothing stored.');
  assert.match(s.snaps.noId, /^recon snap: give the inventory row id/);
  // The answers hold counts only; the text is in the ledger, raw.
  for (const value of everyContent()) assert.ok(!s.snaps.board.includes(value));
  const stored = readFileSync(join(s.world.ledger, BOARD, "snaps.jsonl"), "utf8").trim().split("\n").map((l) => JSON.parse(l));
  assert.deepEqual(stored.map((x) => [x.id, x.selector ?? null]), [["feed", "#feed"], ["board", null]]);
  const [s1, s2, s3] = BOARD_CONTENT.subjects;
  assert.equal(stored[0].text, `- ${s1} 2 answers [unread]\n- ${s2} 0 answers [pinned]\n- ${s3} 5 answers [selected]`);
  assert.equal(stored[0].title, "Board");
  // The whole page: headings, the list in order with its states, the table row by row, the cards; nothing hidden.
  const text = stored[1].text as string;
  assert.ok(text.startsWith(`# Board\n## Feed\n- ${s1} 2 answers [unread]\n`), text);
  assert.ok(text.includes(`## Members\n| Name | Role |\n| ${BOARD_CONTENT.userName} | member |\n| Guest | reader | [disabled]\n- Folder hw1 [selected]\n- Folder exam\n- Folder misc\n`), text);
  assert.ok(!text.includes("not shown to anyone"));
  assert.equal(s.ingest.json().ingested.snapshots, 2);
});

test("packet: one document holds what a builder needs for a row, and needs neither the page nor the capture", async () => {
  const post = await json(["packet", BOARD, "post"]);
  assert.equal(post.row, "post");
  assert.deepEqual(post.actions, ["open post p-1: 1 request", "open post p-2: 1 request"]);
  assert.equal(post.requests.length, 1);
  const r = post.requests[0];
  assert.match(strip(r.endpoint), /^[0-9a-f]{6} POST board\.test\/api\/rpc method=post\.get$/);
  assert.equal(r.samples, "seq 6,7 | status 200");
  // Whether it writes: a POST nothing vouches for is unknown, and the packet says what would settle it.
  assert.match(r.effect, /^unknown: a POST named like a fetch \("post\.get"\)\./);
  // What the page sets, and where it gets its credential.
  assert.deepEqual(r.headers, ["content-type: application/json"]);
  assert.deepEqual(r.credentials, [`header:x-board-token (opaque, ${BOARD_CONTENT.token.length} chars): the page reads it from window.__BOOT__.token`]);
  // The parameter, its two examples, and the earlier response the page took the value from.
  assert.equal(r.parameters.length, 1);
  assert.deepEqual({ ...r.parameters[0], from: strip(r.parameters[0].from) }, { slot: "body$.params.id", type: "string", examples: "p-1 | p-2", from: "POST board.test/api/rpc method=feed.list at $.result.feed[].id (an item of a list)" });
  assert.deepEqual(r.constants, ["path[1] = api", "path[2] = rpc", "query.method = post.get", "header.content-type = application/json", "body$.method = post.get"]);
  assert.equal(r.response, "200 json | {result:{id:str,subject:str,body:str,history:[{by:str,at:str}]}}");
  assert.match(r.samples_differ, /^2 answers, 2 different \(\d+-\d+ chars\); the same keys in every answer$/);
  assert.equal(r.fixture, "recon fixture board 6 --out fixtures");
  assert.match(strip(post.writes), /^none by method, name or declaration \| not known: POST board\.test\/api\/rpc method=post\.get$/);
  // The fixture command it names works as it is.
  const fixtures = join(s.world.work, "packet-fixtures");
  const made = await s.world.recon(["fixture", BOARD, "6", "--out", fixtures]);
  assert.equal(made.code, 0, made.stdout);
  assert.equal(readdirSync(fixtures).length, 1);

  // A row with a snapshot: what the page showed, and the page data that holds what was shown.
  const feed = await json(["packet", BOARD, "feed"]);
  const [s1, s2, s3] = BOARD_CONTENT.subjects;
  assert.deepEqual(feed.shown.map((x: any) => ({ ...x, page: strip(x.page) })), [{ region: "#feed", page: "board.test/", counts: "3 items, 1 unread, 1 pinned, 1 selected", text: `- ${s1} 2 answers [unread]\n- ${s2} 0 answers [pinned]\n- ${s3} 5 answers [selected]` }]);
  assert.deepEqual(feed.page_data.map((x: any) => `${x.spot}: ${x.involved}`), ["variable __BOOT__: sent by this row: $.token = header:x-board-token", "script __DATA__: the page shows $.props.pageProps.posts[].subject (2)"]);
  assert.match(feed.page_fixture[0], /^recon fixture board --page 1 --out fixtures$/);
  // Its request was also sent by the page's start-up: both samples count, and an optional key is named.
  assert.match(feed.requests[0].samples, /^seq 5; 1 more under other rows \| status 200$/);
  assert.equal(feed.requests[0].response, "200 json | {result:{feed:[{id:str,subject:str,unread:bool,pinned:bool,tags:[str],answer?:{by:str}}],unread:num}}");
  assert.equal(feed.requests[0].samples_differ, "2 answers, all identical; keys not in every answer: answer");

  // A row that has a snapshot and no request still gets the data of the page the snapshot was taken on.
  const board = await json(["packet", BOARD, "board"]);
  assert.match(board.requests, /^0 requests were captured under row "board"$/);
  assert.deepEqual(board.page_data.map((x: any) => `${x.spot}: ${x.involved}`), [
    // The keys of the labels are ids: the path names the map, never a key.
    "variable __BOOT__: the page shows $.user.name (1), $.user.role (1), $.labels{}.name (1)",
    "variable SETTINGS: the page shows $.folders[] (1), $.owner (1)",
    "script __DATA__: the page shows $.props.pageProps.posts[].subject (2)",
    "script #1 (application/json, no id): the page shows $.tour.owner (1)",
    "attribute data-page (element app): the page shows $.component (1), $.props.owner (1)",
  ]);
  for (const key of BOARD_CONTENT.labelKeys) assert.ok(!JSON.stringify(board).includes(key), "a packet prints no key of a map");
  // Writes are said plainly, with the reason.
  const draft = await json(["packet", BOARD, "draft"]);
  assert.equal(draft.requests[0].effect, 'WRITES (its name, "draft.update", reads like a mutation)');
  assert.match(strip(draft.writes), /^yes: POST board\.test\/api\/rpc method=draft\.update$/);
  assert.match(draft.requests[0].parameters, /^1 sample \(seq 9\): parameters cannot be told from constants/);
  // A row whose data needed no request, and a row that does not exist.
  const folders = await json(["packet", BOARD, "folders"]);
  assert.match(folders.requests, /^0 requests were captured under row "folders"$/);
  assert.match(folders.open[0], /^1 marked action sent no request \(look at the folders\)/);
  const none = await s.world.recon(["packet", BOARD, "no-such-row"]);
  assert.equal(none.code, 1);
  assert.match(none.stdout, /nothing was captured for row \\"no-such-row\\"/);
  assert.match(none.stdout, /rows with captures: feed, post, star, draft, unread, tidy, files, board/);
  // Several rows in one call, and few tokens: a packet is smaller than the bodies it stands for.
  const two = await s.world.recon(["packet", BOARD, "post", "star"]);
  assert.equal(two.code, 0);
  assert.match(two.stdout, /^packets\[2\]:/);
  assert.ok(two.stdout.length < 4000, `two packets are ${two.stdout.length} characters`);
});

test("downloads: a link that leaves the page in place is recorded with what a HEAD request says about the file, so the builder knows the host", async () => {
  const files = await json(["packet", BOARD, "files"]);
  const rows = (files.downloads as string[]).map(strip);
  assert.equal(rows.length, 3);
  // A same-origin download: type, disposition (the file's name is content: not printed) and size.
  assert.equal(rows[0], "seq 14 board.test/files/a1/report.csv | HEAD 200, text/csv; charset=utf-8, attachment; filename=<name>, 19 bytes | a download link was clicked");
  // Another host that does not let the page read it: the link itself is what there is.
  assert.equal(rows[1], "seq 15 files.board.test/f/k3/notes.pdf | headers not readable from the page (another origin) | a download link was clicked");
  // A link without the download attribute that started a download behind a redirect.
  assert.match(rows[2] as string, /^seq 16 board\.test\/files\/go\/\{num\} \| HEAD 200, redirected to board\.test, text\/csv; charset=utf-8, attachment; filename=<name>, 19 bytes \| a link was clicked and 1\.5 s later the page was still here/);
  assert.ok(!JSON.stringify(files).includes(BOARD_CONTENT.fileName));
  // The ledger has it raw, and the note says how the status was obtained.
  const shown = await json(["show", BOARD, "14"]);
  assert.equal(shown.request.kind, "link");
  assert.equal(shown.received.headers["content-disposition"], `attachment; filename="${BOARD_CONTENT.fileName}"`);
  assert.match(shown.request.note, /sent by the browser itself; its response is not visible to the page; status and headers are those of a HEAD request the shim sent to the same URL$/);
  const other = await json(["show", BOARD, "15"]);
  assert.match(other.request.note, /a HEAD request to it failed \(.*\): another origin that does not allow this page to read it, or a redirect to one$/);
  // The site got the HEAD requests, and a click on a link that navigates the tab is not a download.
  assert.equal(s.site.seen.filter((r) => r.method === "HEAD" && r.path === "/files/a1/report.csv").length, 2);
  const page = await s.browser.newPage();
  try {
    await page.goto(s.serve.seed);
    await page.goto(`${s.site.origin}/`);
    await page.evaluate(INSTALL_LINE);
    await page.evaluate('__recon.mark("open the thread", {feature: "thread"})');
    await page.evaluate('document.querySelector("#thread").click(); 1');
    await page.waitFor('document.title === "Thread" && document.readyState === "complete"');
    await sleep(100);
    const back = String(await page.evaluate(INSTALL_LINE));
    assert.match(back, /held: 0 records/);
  } finally {
    await page.close();
  }
});

// ---- the ledger under concurrent use ------------------------------------------------------

test("the ledger is safe for one writer and several readers at once: every read succeeds and sees a complete state", async () => {
  const site = "board-busy";
  assert.equal((await s.world.recon(["ingest", site, s.drainFile])).code, 0);
  // Six more captures to write, each its own capture id: the same drain with the id changed inside the frame.
  const env = JSON.parse(Buffer.from(/RECON1:\d+:[0-9a-f]{8}:([A-Za-z0-9_-]+):1NOCER/.exec(s.drain)?.[1] as string, "base64url").toString("utf8"));
  const fnv = (text: string): string => {
    let h = 0x811c9dc5;
    for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 0x01000193);
    return (h >>> 0).toString(16).padStart(8, "0");
  };
  const files = [1, 2, 3, 4, 5, 6].map((i) => {
    const b64 = Buffer.from(JSON.stringify({ ...env, cap: `c0ffe${i}`, t: env.t + i })).toString("base64url");
    const file = join(s.world.work, `busy-${i}.txt`);
    writeFileSync(file, `RECON1:${b64.length}:${fnv(b64)}:${b64}:1NOCER`);
    return file;
  });
  const envVars = { RECON_DIR: s.world.ledger, NO_COLOR: "1" };
  const run = (args: string[]) => exec(process.execPath, [CLI, ...args], { env: envVars });
  // The writers all at once (they must queue on the lock), and readers of every kind while they write.
  const writers = files.map((file) => run(["ingest", site, file, "--json"]));
  const readers: ReturnType<typeof run>[] = [];
  const kinds = [["list", site, "--all", "--limit", "5000", "--json"], ["endpoints", site, "--json"], ["packet", site, "post", "--json"], ["show", site, "6", "--body", "--json"], ["page", site, "1", "--json"], ["auth", site, "--json"]];
  for (let round = 0; round < 6; round++) {
    for (const args of kinds) readers.push(run(args));
    await sleep(40);
  }
  const wrote = await Promise.all(writers);
  const read = await Promise.all(readers);
  for (const w of wrote) assert.equal(w.code, 0, w.stdout + w.stderr);
  // No writer lost a number to another: 7 captures of 16 records, numbered without a gap or a repeat.
  for (const w of wrote) assert.equal(w.json().ingested.added, 16);
  const all = (await run(["list", site, "--all", "--limit", "5000", "--json"])).json();
  assert.deepEqual(all.requests.map((r: any) => r.seq), Array.from({ length: 112 }, (_, i) => i + 1));
  const ranges = wrote.map((w) => w.json().ingested.seq as string).sort((a, b) => Number(a.split("-")[0]) - Number(b.split("-")[0]));
  assert.deepEqual(ranges, ["17-32", "33-48", "49-64", "65-80", "81-96", "97-112"]);
  // Every reader got an answer, and a complete one: a count that is a whole number of captures, and never a missing body.
  for (const r of read) assert.equal(r.code, 0, `${r.stdout}${r.stderr}`);
  const of = (kind: number): typeof read => read.filter((_r, i) => i % kinds.length === kind);
  const counts = of(0).map((r) => (r.json().requests as unknown[]).length);
  assert.equal(counts.length, 6);
  for (const n of counts) assert.ok(n >= 16 && n % 16 === 0, `a reader saw ${n} requests`);
  for (const r of of(3)) assert.ok(r.json().request_body.includes('"post.get"'));
  for (const r of of(2)) assert.equal(r.json().requests[0].parameters[0].slot, "body$.params.id");
  // Nothing of the writers is left behind.
  const left = readdirSync(join(s.world.ledger, site)).filter((name) => name.endsWith(".tmp") || name.startsWith(".lock"));
  assert.deepEqual(left, []);
  assert.ok(existsSync(join(s.world.ledger, site, "snaps.jsonl")));
});
