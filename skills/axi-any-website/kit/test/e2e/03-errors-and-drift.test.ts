import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { after, afterEach, before, test } from "node:test";
import { openWorld, type TestWorld } from "./support.ts";

let world: TestWorld;
const run = (...args: string[]) => world.run(args);
const drift = (): string[] => (existsSync(join(world.state, "drift")) ? readdirSync(join(world.state, "drift")).sort() : []);

before(async () => {
  world = await openWorld();
  await world.signIn();
});

afterEach(() => {
  world.fake.restore();
});

after(async () => {
  assert.deepEqual(world.fake.unmatched.map((r) => `${r.method} ${r.path}`), []);
  assert.deepEqual(world.fake.problems, []);
  await world.close();
});

test("no session: AUTH_REQUIRED, exit 1, the way back in, and nothing is sent", async () => {
  await run("auth", "logout");
  world.fake.clear();
  const result = await run("books");
  assert.equal(result.code, 1);
  assert.match(result.stdout, /code: AUTH_REQUIRED/);
  assert.match(result.stdout, /^retry: after a session is stored again$/m);
  assert.match(result.stdout, /bookshop-axi auth import --file <file>/);
  assert.equal(world.fake.requests.length, 0);
  assert.equal(result.stderr, "");
  await world.signIn();
});

test("a session the site no longer accepts: AUTH_REQUIRED, and the home view says expired", async () => {
  world.fake.override("books-list", { status: 401, body: { message: "sign in" } });
  world.fake.override("shelf-list", { status: 401, body: { message: "sign in" } });
  const result = await run("books");
  assert.equal(result.code, 1);
  assert.match(result.stdout, /code: AUTH_REQUIRED/);
  assert.match(result.stdout, /HTTP 401/);
  const home = (await run("--json")).json();
  assert.equal(home.session, "expired");
  assert.equal(home.user, "Sample Reader");
});

test("signed out behind a redirect to the sign-in page is recognised by the site's hook", async () => {
  world.fake.override("books-list", { status: 302, headers: { location: "/login?next=%2Fapi%2Fbooks" }, body: "" });
  const result = await run("books");
  assert.equal(result.code, 1);
  assert.match(result.stdout, /code: AUTH_REQUIRED/);
});

test("an answer whose numbers cannot be true is refused as CHANGED instead of printed", async () => {
  // The site renamed its total (or sends another one): one row, "0 in all". Printing "1 of 0 books" would be a wrong answer with exit 0.
  world.fake.override("books-list", { body: { total: 0, items: [{ id: "b-101", title: "The Glass Orchard", author: "Mara Lindqvist", year: 1990, price_cents: 900, in_stock: true }] } });
  const result = await run("books");
  assert.equal(result.code, 1, result.stdout);
  assert.match(result.stdout, /code: BOOKSHOP_CHANGED/);
  assert.match(result.stdout, /1 book at position 1, but the site says there are 0 in all/);
  assert.match(result.stdout, /Nothing was printed, because the numbers do not add up/);
  assert.doesNotMatch(result.stdout, /The Glass Orchard|1 of 0/);
  world.fake.restore();
  world.fake.override("books-list", { body: { total: -3, items: [] } });
  const negative = await run("books");
  assert.equal(negative.code, 1);
  assert.match(negative.stdout, /code: BOOKSHOP_CHANGED/);
  assert.match(negative.stdout, /the total the site gave is -3, which is not a count/);
});

test("a short rate limit is waited out politely; the command then succeeds", async () => {
  world.fake.clear();
  world.fake.override("books-list", { status: 429, headers: { "retry-after": "1" }, body: { message: "slow down" } }, 1);
  const started = Date.now();
  const result = await run("books", "--limit", "2");
  const elapsed = Date.now() - started;
  assert.equal(result.code, 0, result.stdout);
  assert.match(result.stdout, /count: 2 of 45 books/);
  assert.equal(world.fake.sent("books-list").length, 2);
  assert.ok(elapsed >= 900, `the retry came after ${elapsed} ms, before the second the site asked for`);
});

test("a write that met the rate limit was not done, so it is sent again after the pause", async () => {
  world.fake.clear();
  world.fake.override("book-rename", { status: 429, body: { message: "slow down" } }, 2);
  const result = await run("books", "rename", "b-101", "--title", "The Glass Orchard II");
  assert.equal(result.code, 0, result.stdout);
  assert.match(result.stdout, /outcome: applied/);
  assert.equal(world.fake.sent("book-rename").length, 3);
});

test("a long rate limit is reported as RATE_LIMITED with when to retry, without hammering", async () => {
  world.fake.clear();
  world.fake.override("books-list", { status: 429, headers: { "retry-after": "120" }, body: { message: "slow down" } });
  const started = Date.now();
  const result = await run("books");
  assert.equal(result.code, 1);
  assert.match(result.stdout, /code: RATE_LIMITED/);
  assert.match(result.stdout, /retry: "yes: after 120 s"/);
  assert.match(result.stdout, /Wait 120 s, then run the same command again/);
  assert.equal(world.fake.sent("books-list").length, 1);
  assert.ok(Date.now() - started < 5000);
});

const HTML = { "content-type": "text/html; charset=utf-8" };
const page = (status: number, body: string, headers: Record<string, string> = HTML) => ({ status, headers, body });
const BLOCK_PAGES: Record<string, { status: number; headers: Record<string, string>; body: string | Record<string, unknown> }> = {
  "Cloudflare's challenge, by its header": page(403, "<html><title>One moment</title></html>", { ...HTML, "cf-mitigated": "challenge" }),
  "Cloudflare's challenge, by its page": page(503, "<html><title>Just a moment...</title></html>"),
  "Cloudflare's block": page(403, "<html><title>Attention Required! | Cloudflare</title></html>"),
  "AWS WAF, whose challenge has a status of success": page(202, "", { "x-amzn-waf-action": "challenge" }),
  "Vercel, with the status of a limit and no page": page(429, "Checkpoint", { "content-type": "text/plain", "x-vercel-mitigated": "challenge" }),
  "Akamai, with its address written in entities": page(403, "<html><H1>Access Denied</H1>https&#58;&#47;&#47;errors&#46;edgesuite&#46;net&#47;18&#46;a1b2</html>"),
  "Reddit's block at the end of a long page": page(403, `<html>${"<p>style</p>".repeat(15_000)}<div class="a">You've been blocked by network security.</div></html>`),
  "a block with the status of a limit": page(429, "<html><b>You've been blocked by network security.</b></html>", { "content-type": "Text/HTML" }),
  "Reddit's waiting page": page(200, '<html><form hidden><input type="hidden" name="js_challenge" value="1"/></form></html>'),
  "TikTok's waiting page": page(200, '<html><body>Please wait... <p id="wci" class="_wafchallengeid"></p></body></html>'),
  "DataDome's page": page(403, '<html><script src="https://ct.captcha-delivery.com/c.js"></script></html>'),
  "DataDome's answer to a request for JSON": page(403, '{"url":"https://geo.captcha-delivery.com/captcha/?cid=1"}', { "content-type": "application/json" }),
  "HUMAN's answer to a request for JSON": page(403, '{"appId":"PX1","jsClientSrc":"/x.js","blockScript":"/c.js"}', { "content-type": "application/json" }),
  "a page without a content type": page(403, "<html><title>Just a moment...</title></html>", { "content-type": "" }),
  "a redirect to a host that only checks": page(302, "", { location: "https://geo.captcha-delivery.com/captcha/" }),
};

for (const [name, answer] of Object.entries(BLOCK_PAGES)) {
  test(`a check against automation is BLOCKED, no other error and no drift, and is asked once: ${name}`, async () => {
    world.fake.clear();
    const reports = drift().length;
    world.fake.override("books-list", answer);
    const result = await run("books");
    assert.equal(result.code, 1, result.stdout);
    assert.match(result.stdout, /^code: BLOCKED$/m);
    assert.match(result.stdout, /^retry: "no: open the page in a browser"$/m);
    assert.match(result.stdout, /no sign of an expired session/);
    assert.match(result.stdout, /Nothing was changed by this request/);
    assert.equal(world.fake.sent("books-list").length, 1, "a blocked request is not sent again");
    assert.equal(drift().length, reports, "a block is no drift");
    assert.doesNotMatch(result.stdout, /<html|captcha-delivery|blockScript/, "the page itself must not leak into the output");
  });
}

test("what only looks like a check keeps its own code", async () => {
  const script = '<script src="/cdn-cgi/challenge-platform/scripts/jsd/main.js"></script>';
  const cases: Array<[ReturnType<typeof page>, RegExp]> = [
    [page(404, `<html>${script}No such page</html>`), /code: NOT_FOUND/],
    [page(401, `<html>${script}Sign in</html>`), /code: AUTH_REQUIRED/],
    [page(403, '{"message":"The captcha and js_challenge of this page are for members, see captcha-delivery.com"}', { "content-type": "application/json" }), /code: FORBIDDEN/],
    [page(500, "<html>errors.edgesuite.net/11.a1 Service Unavailable</html>"), /code: BOOKSHOP_ERROR/],
    [page(200, "<html><p>What are _wafchallengeid, js_challenge and SlardarWAF?</p></html>"), /code: BOOKSHOP_CHANGED/],
  ];
  for (const [answer, code] of cases) {
    world.fake.override("books-list", answer);
    const { stdout } = await run("books");
    assert.match(stdout, code);
    assert.doesNotMatch(stdout, /BLOCKED/);
  }
  // JSON that a site calls HTML, with a text about such pages.
  world.fake.override("books-list", page(200, JSON.stringify({ total: 1, items: [{ id: "b-101", title: '<p class="_wafchallengeid">', author: "A", year: 1990, price_cents: 900, in_stock: true }] })));
  const quoted = await run("books");
  assert.equal(quoted.code, 0, quoted.stdout);
  await run("doctor", "--clear");
});

test("a write that met a check was not done: it is sent once, nothing is read after it, and the output says so", async () => {
  world.fake.clear();
  world.fake.override("book-rename", BLOCK_PAGES["Cloudflare's block"]!);
  const result = await run("books", "rename", "b-101", "--title", "The Glass Orchard III");
  assert.equal(result.code, 1);
  assert.match(result.stdout, /^code: BLOCKED$/m);
  assert.match(result.stdout, /Nothing was changed by this request/);
  assert.doesNotMatch(result.stdout, /outcome: (applied|unknown)/);
  assert.equal(world.fake.sent("book-rename").length, 1);
  assert.equal(world.fake.requests.at(-1)?.method, "PATCH", "a read follows the blocked write");
});

test("a read is retried over a passing server error; a lasting one is the site's error", async () => {
  world.fake.clear();
  world.fake.override("books-list", { status: 503, body: "busy" }, 1);
  const recovered = await run("books", "--limit", "2");
  assert.equal(recovered.code, 0, recovered.stdout);
  assert.equal(world.fake.sent("books-list").length, 2);

  world.fake.override("books-list", { status: 500, body: "<html>Stack trace: at Server.handle (/srv/app.js:10)</html>" });
  const failed = await run("books");
  assert.equal(failed.code, 1);
  assert.match(failed.stdout, /code: BOOKSHOP_ERROR/);
  assert.match(failed.stdout, /HTTP 500/);
  assert.match(failed.stdout, /retry: "yes: later, as it is"/);
  assert.doesNotMatch(failed.stdout + failed.stderr, /Stack trace|app\.js/, "the site's raw page must not leak into the output");
});

test("the site's own error envelope becomes FORBIDDEN or the site's error code, with its message", async () => {
  world.fake.override("books-list", { status: 403, body: { error: { code: "not_allowed", message: "your plan does not include the catalogue" } } });
  const forbidden = await run("books");
  assert.equal(forbidden.code, 1);
  assert.match(forbidden.stdout, /code: FORBIDDEN/);
  assert.match(forbidden.stdout, /your plan does not include the catalogue/);

  world.fake.override("books-search", { status: 422, body: { error: { code: "bad_query", message: "the search text is too short" } } });
  const refused = await run("books", "--q", "a");
  assert.equal(refused.code, 1);
  assert.match(refused.stdout, /code: BOOKSHOP_ERROR/);
  assert.match(refused.stdout, /the search text is too short/);
  assert.match(refused.stdout, /retry: /);
});

test("a connection that keeps breaking is NETWORK_ERROR without a stack trace", async () => {
  world.fake.clear();
  world.fake.cut("books-list", 0, 10);
  const result = await run("books");
  assert.equal(result.code, 1);
  assert.match(result.stdout, /code: NETWORK_ERROR/);
  assert.match(result.stdout, /^retry: "yes: later, as it is"$/m);
  assert.equal(world.fake.sent("books-list").length, 3, "a read is tried three times, then given up");
  assert.doesNotMatch(result.stdout + result.stderr, /ECONNRESET|UND_ERR|at .*\(node:|TypeError/);
});

test("a stored session is never sent to another address than the one it was made for", async () => {
  const result = await world.run(["books"], { env: { BOOKSHOP_AXI_BASE_URL: "http://127.0.0.1:9" } });
  assert.equal(result.code, 1);
  assert.match(result.stdout, /code: AUTH_REQUIRED/);
  assert.match(result.stdout, /belongs to a different Bookshop address/);
});

test("the override of the site address takes any address; the session of another address is not the session of this one", async () => {
  // A staging instance, for example: it needs its own sign-in, and no request goes out before that.
  const result = await world.run(["books"], { env: { BOOKSHOP_AXI_BASE_URL: "https://staging.bookshop.example" } });
  assert.equal(result.code, 1);
  assert.match(result.stdout, /code: AUTH_REQUIRED/);
  assert.match(result.stdout, /belongs to a different Bookshop address/);
  const bad = await world.run(["books"], { env: { BOOKSHOP_AXI_BASE_URL: "not a url" } });
  assert.equal(bad.code, 2);
  assert.match(bad.stdout, /BOOKSHOP_AXI_BASE_URL is not a valid URL/);
});

test("an answer with new members, or without ones the command does not read, changes nothing", async () => {
  world.fake.override("books-list", {
    body: { total: 1, page_token: "x", items: [{ id: "b-1", title: "Only the two members the command needs", badge: { kind: "new" } }] },
  });
  const result = await run("books", "--json");
  assert.equal(result.code, 0, result.stdout);
  assert.equal(result.json().books[0].title, "Only the two members the command needs");
  assert.deepEqual(drift(), []);
});

test("a changed answer stops the command with the site's CHANGED code and writes a drift report", async () => {
  world.fake.override("books-search", { body: { count: 45, rows: [{ id: "b-101", name: "A Title" }] } });
  const result = await run("books", "--q", "two words");
  assert.equal(result.code, 1);
  assert.match(result.stdout, /code: BOOKSHOP_CHANGED/);
  assert.match(result.stdout, /^retry: "no: the tool needs the maintain flow"$/m);
  assert.match(result.stdout, /bookshop-axi-maintain/);

  const reports = drift();
  assert.equal(reports.length, 1);
  const text = readFileSync(join(world.state, "drift", reports[0] as string), "utf8");
  const report = JSON.parse(text);
  assert.equal(report.where, "books-list");
  assert.deepEqual(report.observedShape, { count: "number", rows: [{ id: "string", name: "string" }] });
  assert.ok(report.violations.some((v: { path: string }) => v.path === "total"));
  // The command line that ran into it, so that the maintain flow can run it again.
  assert.deepEqual(report.invocation, { command: "books list", argv: ["--q", "two words"] });

  const config = (await run("config", "--json")).json();
  assert.equal(config.drift_reports, 1);
});

test("a kind change in a member the command reads is drift too; an RPC method that is gone as well", async () => {
  world.fake.override("books-list", { body: { total: "45", items: [] } });
  const kind = await run("books");
  assert.match(kind.stdout, /code: BOOKSHOP_CHANGED/);

  world.fake.restore();
  world.fake.override("shelf-list", { body: { error: { code: -32601, message: "Method not found" } } });
  const gone = await run();
  assert.equal(gone.code, 1);
  assert.match(gone.stdout, /code: BOOKSHOP_CHANGED/);
  assert.equal(drift().length, 3);
});

test("doctor runs the full check on demand: green on an unchanged site, then clears the reports", async () => {
  world.fake.clear();
  const ok = await run("doctor");
  assert.equal(ok.code, 0, ok.stdout);
  assert.match(ok.stdout, /result: all 6 checks passed/);
  assert.match(ok.stdout, /contract shelf-list,ok,matches the stored contract/);
  assert.ok(world.fake.requests.every((r) => r.method === "GET" || r.fixture === "shelf-list"), "doctor only reads");
  const cleared = await run("doctor", "--clear");
  assert.match(cleared.stdout, /drift_reports: 3 deleted/);
  assert.deepEqual(drift(), []);
  assert.match((await run("doctor", "--clear")).stdout, /none to delete \(no-op\)/);
});

test("doctor names the contract that no longer matches, and exits 1", async () => {
  world.fake.override("shelf-list", { body: { result: { shelves: [{ id: 7, name: "Fiction" }] } } });
  const result = await run("doctor", "--json");
  assert.equal(result.code, 1);
  const out = result.json();
  const shelf = out.checks.find((c: { check: string }) => c.check === "contract shelf-list");
  assert.equal(shelf.status, "FAIL");
  assert.match(shelf.detail, /result\.shelves\[\]\.count/);
  assert.match(shelf.detail, /result\.shelves\[\]\.id/);
  assert.equal(out.checks.find((c: { check: string }) => c.check === "contract me").status, "ok");
  assert.ok(out.help.some((line: string) => line.includes("bookshop-axi-maintain")));
});

test("doctor and discover notice when the site's client code drops an endpoint the tool uses", async () => {
  world.fake.override("asset-app", { headers: { "content-type": "text/javascript" }, body: 'get("/api/me");get("/api/books");get("/api/books/"+id);post("/account/newsletter");post("/api/rpc");rpc("shelf.all",{});gql("/graphql","BookReviews");' });
  const discover = await run("discover", "--json");
  assert.equal(discover.code, 1);
  const out = discover.json();
  assert.deepEqual(out.breaking, ["shelf.list is gone from the site's client code: operation shelf-list (the shelves and how many books each holds)"]);
  assert.ok(out.notes.some((note: string) => note === "new in the site's client code: shelf.all"));
  assert.deepEqual(out.used_but_not_found, ["shelf.list"]);

  const doctor = (await run("doctor", "--json")).json();
  const code = doctor.checks.find((c: { check: string }) => c.check === "client code");
  assert.equal(code.status, "FAIL");
  assert.match(code.detail, /shelf\.list is gone/);
});

test("discover reports a marker that no longer holds", async () => {
  world.fake.override("page-home", { headers: { "content-type": "text/html" }, body: "<html><body>We are rebuilding.</body></html>" });
  const result = await run("discover", "--json");
  assert.equal(result.code, 1);
  assert.deepEqual(result.json().breaking, ["no longer true: the start page loads an app bundle from /assets/"]);
});

test("without a session doctor skips what needs the account and still checks the public client code", async () => {
  await run("auth", "logout");
  const result = await run("doctor", "--json");
  const out = result.json();
  assert.equal(out.checks.find((c: { check: string }) => c.check === "session").status, "skipped");
  assert.equal(out.checks.find((c: { check: string }) => c.check === "contract me").status, "skipped");
  await world.signIn();
});
