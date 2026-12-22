/**
 * The whole instrument, end to end: a real browser loads the fake site, the
 * shim is pasted into the page as an agent would paste it, the page's features
 * are used one by one, the drains are saved to files and ingested by the CLI,
 * and every claim recon makes about the capture is checked against what the
 * fake site is known to do.
 */
import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { checkFixture, type Fixture } from "../../src/fixture-format.ts";
import { CLOCK_TEXT, CONTENT, SECRETS } from "./fake-site.ts";
import { decodeFrames, filesUnder } from "./harness.ts";
import { ALL_STEPS, captureSession, SITE, type Session } from "./session.ts";

let s: Session;
/** Rows of `list --all`, with the port taken out of every target. */
let rows: { seq: number; action: string; method: string; status: string; target: string; endpoint: string }[];
let endpoints: { id: string; method: string; target: string; operation: string; calls: string; rw: string; actions: string; noise: string }[];

const strip = (text: string): string => text.replaceAll(`:${s.site.port}`, "");
const json = async (args: string[]): Promise<Record<string, any>> => {
  const result = await s.world.recon([...args, "--json"]);
  assert.equal(result.code, 0, `recon ${args.join(" ")} failed: ${result.stdout}${result.stderr}`);
  return result.json();
};
/** Ledger sequence numbers of the API calls (noise left out) of one action. */
const seqsOf = (label: string): number[] => rows.filter((r) => r.action === label && !noiseIds().has(r.endpoint)).map((r) => r.seq);
const seqOf = (label: string, match = ""): number => {
  const found = rows.find((r) => r.action === label && !noiseIds().has(r.endpoint) && r.target.includes(match));
  assert.ok(found, `no request for action "${label}" matching "${match}"`);
  return found.seq;
};
const noiseIds = (): Set<string> => new Set(endpoints.filter((e) => e.noise).map((e) => e.id));
const everySecret = (): string[] => [...Object.values(SECRETS), ...s.site.signatures];

before(async () => {
  s = await captureSession();
  rows = (await json(["list", SITE, "--all", "--limit", "5000"])).requests.map((r: any) => ({ ...r, target: strip(r.target) }));
  endpoints = (await json(["endpoints", SITE, "--all", "--limit", "5000"])).endpoints.map((e: any) => ({ ...e, target: strip(e.target) }));
});

after(async () => {
  await s?.close();
});

test("the shim installs once, refuses a damaged copy, and comes back after a navigation with one line", () => {
  assert.match(s.install.tampered, /^recon shim: corrupted copy/);
  assert.match(s.install.first, /^recon 0\.\d+\.\d+ installed \| capture [0-9a-f]{6} \| http:\/\/app\.shop\.test/);
  assert.match(s.install.first, /wrappers: fetch, XMLHttpRequest, sendBeacon, WebSocket, EventSource, form submit/);
  assert.match(s.install.second, /already installed/);
  assert.equal(/capture ([0-9a-f]{6})/.exec(s.install.second)?.[1], /capture ([0-9a-f]{6})/.exec(s.install.first)?.[1]);
  // After the form post replaced the document: same capture, and the record made by the submit came along.
  assert.match(s.install.reinstall, /^recon 0\.\d+\.\d+ installed/);
  assert.equal(/capture ([0-9a-f]{6})/.exec(s.install.reinstall)?.[1], /capture ([0-9a-f]{6})/.exec(s.install.first)?.[1]);
  assert.match(s.install.reinstall, /[1-9]\d* carried over the last navigation/);
  assert.match(s.install.reinstall, /action: "apply a coupon"/);
});

test("the page works as before under the wrappers", () => {
  assert.equal(s.results.get("watch live prices"), 4, "the socket delivered its four frames");
  assert.equal(s.results.get("follow the price stream"), 3, "the event stream delivered its events");
  assert.equal(s.results.get("open an item that is gone"), 404);
  assert.equal(s.results.get("export all rows"), 9000);
  assert.equal(s.results.get("read the server clock"), CLOCK_TEXT);
  assert.equal(s.results.get("use the legacy widget"), 2);
  assert.equal(s.results.get("record a page view"), true);
  assert.equal((s.results.get("upload a receipt") as any).attachment.item_id, 101);
  assert.equal((s.results.get("save the account settings") as any).ok, true);
  assert.equal((s.results.get("send a transfer of 25") as any).ok, true, "the signed request still verifies on the server");
  assert.equal((s.results.get("ask the partner for a quote") as any).quote.sku, "SKU-1");
});

test("every request is attributed to the action that caused it", () => {
  const noise = noiseIds();
  const api = rows.filter((r) => !noise.has(r.endpoint));
  for (const step of ALL_STEPS) {
    const got = api.filter((r) => r.action === step.label).map((r) => `${r.method} ${r.target}`);
    assert.deepEqual(got.sort(), [...step.expect].sort(), `requests of "${step.label}"`);
  }
  // The one call made before any mark() is background, and nothing else is.
  const background = api.filter((r) => r.action === "-");
  assert.deepEqual(
    background.map((r) => `${r.method} ${r.target}`),
    ["GET app.shop.test/api/users/dave"],
  );
  const labels = new Set(ALL_STEPS.map((x) => x.label));
  assert.deepEqual(
    api.filter((r) => r.action !== "-" && !labels.has(r.action)),
    [],
  );
  // Ledger numbers are dense and in capture order.
  assert.deepEqual(
    rows.map((r) => r.seq),
    rows.map((_, i) => i + 1),
  );
});

test("the compact index shows each action's requests as shapes, never content", () => {
  const search = strip(s.index.get("search for lamp") as string);
  assert.match(search, /^recon index \| capture [0-9a-f]{6} \| \d+ records/);
  assert.ok(search.includes('# action "search for lamp" feature=search'));
  assert.match(search, /\n\d+ fetch GET 200 app\.shop\.test\/api\/search\?q,page,sort -> json\{query:str,hits:\[\{id:num,title:str\}\],page:num\}/);
  const cart = strip(s.index.get("add item 101 to the cart") as string);
  assert.ok(cart.includes('# action "add item 101 to the cart" feature=cart write=true'));
  assert.match(cart, /fetch POST 200 app\.shop\.test\/rpc method=cart\.add json\{method:str,params:\{item_id:num,qty:num\},id:num\} -> json\{id:num,result:\{cart_id:str,count:num\}\}/);
  assert.match(strip(s.index.get("list two products") as string), /fetch POST 200 app\.shop\.test\/graphql gql:query ProductList /);
  assert.match(strip(s.index.get("save the account settings") as string), /xhr POST 200 app\.shop\.test\/account\/settings form\{display_name,password,csrf_token,newsletter\} -> json\{ok:bool,display_name:str\}/);
  assert.match(strip(s.index.get("upload a receipt") as string), /fetch POST 201 app\.shop\.test\/api\/upload multipart\{note,file:file\(23\)\} -> json\{upload_id:str,size:num\}/);
  assert.match(strip(s.index.get("watch live prices") as string), /ws GET 101 app\.shop\.test\/live\?channel .*frames\(out 2, in 4\)/);
  assert.match(strip(s.index.get("open an item that is gone") as string), /fetch GET 404 app\.shop\.test\/api\/items\/\{num\}/);
  // The method that is in the query and in the body is shown once, as the body's. A key that is an id is not
  // printed. (Keys that are plain words cannot be told from field names inside one answer: `fixture` compares answers.)
  assert.match(strip(s.index.get("check stock in the north") as string), /fetch POST 200 app\.shop\.test\/api\/both\?method method=stock\.summary json\{method:str,params:\{region:str\}\} -> json\{result:\{categories:\[str\],per_category:\{[^}]*\},per_warehouse:\{[^}]*\},stores:\{<id>:\{2 keys\}\},totals:\{units:num,value:num\}\}\}/);
  // The call through the saved fetch reference is not there, and the index says where to look.
  assert.ok(!(s.index.get("use the legacy widget") as string).includes("/api/legacy/ping"));
  // An index holds labels, paths and types: no response or request value.
  for (const [label, text] of s.index) {
    for (const value of [...Object.values(CONTENT).filter((v) => typeof v === "string"), ...everySecret(), "SKU-1", "Marguerite", "receipt.txt", "SPRING-SALE", "acct-2"]) assert.ok(!text.includes(value), `index of "${label}" shows ${value}`);
    assert.ok(text.length < 9500, `index of "${label}" is ${text.length} chars`);
  }
});

test("endpoints: operations that share one URL stay apart, ids fold into one path", () => {
  const api = endpoints.filter((e) => !e.noise);
  const A = "app.shop.test";
  const expected: [string, string, number][] = [
    [`GET ${A}/api/users/{var}`, "", 4],
    [`GET ${A}/api/items`, "", 2],
    [`GET ${A}/api/items/{num}`, "", 4],
    [`GET ${A}/api/items/{num}/reviews`, "", 3],
    [`GET ${A}/api/search`, "", 4],
    ["POST api.partner.test/2/quotes", "", 1],
    [`POST ${A}/rpc`, "method=cart.add", 2],
    [`POST ${A}/rpc`, "method=cart.list", 1],
    [`GET ${A}/api/messages/{num}`, "", 1],
    [`POST ${A}/api/messages/{num}/mark_read`, "", 1],
    [`POST ${A}/rpc`, "method=user.profile", 1],
    [`GET ${A}/api/export`, "", 2],
    // The method is in the query and in the body: the body is where a matcher reads it.
    [`POST ${A}/api/both`, "method=stock.summary", 2],
    [`GET ${A}/api/clock`, "", 1],
    [`POST ${A}/api/call`, "?method=feed.list", 2],
    [`POST ${A}/api/call`, "?method=post.get", 1],
    [`POST ${A}/graphql`, "gql:query ProductList", 2],
    [`POST ${A}/graphql`, "gql:mutation AddReview", 1],
    [`POST ${A}/graphql`, "gql:query {viewer}", 1],
    // A JSON body with a `query` string that is not a GraphQL document is not GraphQL.
    [`POST ${A}/search`, "", 1],
    [`POST ${A}/account/settings`, "", 1],
    [`POST ${A}/api/upload`, "", 1],
    [`POST ${A}/api/attachments`, "", 1],
    [`GET ${A}/live`, "", 1],
    [`POST ${A}/api/session/refresh`, "", 1],
    [`GET ${A}/api/orders`, "", 1],
    [`POST ${A}/api/signed/transfer`, "", 2],
    [`GET ${A}/api/profile`, "", 1],
    [`GET ${A}/trpc/product.byId`, "trpc:product.byId", 2],
    [`GET ${A}/api/stream`, "", 1],
    [`GET ${A}/api/go/item`, "", 1],
    [`POST ${A}/checkout`, "", 1],
    [`GET ${A}/api/orders/{num}`, "", 1],
  ];
  assert.deepEqual(
    api.map((e) => [`${e.method} ${e.target}`, e.operation, Number(e.calls.split(" ")[0])]),
    expected,
  );
  // Ids are stable: the same identity gets the same id in another ledger (checked against the HAR site below).
  assert.ok(api.every((e) => /^[0-9a-f]{6}$/.test(e.id)));
  assert.equal(new Set(api.map((e) => e.id)).size, api.length);

  // Read or write comes from what the request is (method, operation type, operation name) and from {write} on mark(); never from the label's words.
  const rw = (target: string, operation = ""): string => api.find((e) => `${e.method} ${e.target}` === target && e.operation === operation)?.rw ?? "";
  assert.equal(rw(`POST ${A}/rpc`, "method=cart.add"), "write (name)");
  assert.equal(rw(`POST ${A}/rpc`, "method=cart.list"), "read (declared)");
  assert.equal(rw(`GET ${A}/api/items`), "read (method)");
  assert.equal(rw(`POST ${A}/search`), "unknown", "a POST nobody vouched for is neither: the label's verb is not evidence");
  assert.equal(rw(`POST ${A}/graphql`, "gql:mutation AddReview"), "write (operation)");
  assert.equal(rw(`POST ${A}/graphql`, "gql:query ProductList"), "read (operation)");
  assert.equal(rw(`POST ${A}/api/call`, "?method=post.get"), "unknown", "a POST that only fetches stays unknown without {write: false}");
  assert.equal(rw("POST api.partner.test/2/quotes"), "unknown");
  assert.equal(rw(`GET ${A}/api/users/{var}`), "read (method)");
});

test("noise: analytics, telemetry, static files and polls are classified with a reason, and nothing else is", async () => {
  const noise = (await json(["noise", SITE])).noise as { id: string; class: string; calls: number; target: string; why: string }[];
  const byTarget = new Map(noise.map((n) => [strip(n.target), n]));
  assert.deepEqual([...byTarget.keys()].sort(), ["GET app.shop.test/api/heartbeat", "GET cdn.shop.test/assets/icons.svg", "POST api.segment.io/v1/p", "POST app.shop.test/api/telemetry/events"]);
  assert.equal(byTarget.get("POST api.segment.io/v1/p")?.class, "analytics");
  assert.match(byTarget.get("POST api.segment.io/v1/p")?.why ?? "", /analytics host \(segment\.io\)/);
  assert.equal(byTarget.get("POST app.shop.test/api/telemetry/events")?.class, "telemetry");
  assert.equal(byTarget.get("GET cdn.shop.test/assets/icons.svg")?.class, "static");
  // The poll fires while actions are marked and carries their labels; its rhythm gives it away.
  const poll = byTarget.get("GET app.shop.test/api/heartbeat");
  assert.equal(poll?.class, "background");
  assert.match(poll?.why ?? "", /poll: repeats about every \d+ ms with a response that never varies/);
  assert.ok(new Set(rows.filter((r) => r.endpoint === poll?.id).map((r) => r.action)).size > 5, "the poll was recorded under many actions");
  // The partner API is on another host and is not noise: host is never the criterion.
  assert.ok(endpoints.some((e) => e.target === "api.partner.test/2/quotes" && e.noise === ""));

  const plain = await json(["list", SITE, "--limit", "5000"]);
  const hidden = rows.filter((r) => noiseIds().has(r.endpoint)).length;
  assert.ok(hidden > 20);
  assert.equal(plain.requests.length, rows.length - hidden);
  assert.ok(plain.count.includes(`${hidden} noise requests hidden`), plain.count);
  assert.ok(plain.help.some((h: string) => h.includes("--all")));
});

test("diff: parameters, constants and credentials over URL, query, headers and body, with a held-out check", async () => {
  const [lamp, desk, brass, oak] = ["search for lamp", "search for desk", "search for brass", "search for oak, in stock only"].map((l) => seqOf(l));
  const search = await json(["diff", SITE, String(lamp), String(desk), String(brass)]);
  assert.deepEqual(
    search.parameters.map((p: any) => [p.slot, p.a, p.b]),
    [["query.q", "lamp", "desk"]],
  );
  const constants = new Map<string, string>(search.constants.map((c: any) => [c.slot, c.value]));
  assert.equal(constants.get("query.page"), "1");
  assert.equal(constants.get("query.sort"), "price");
  assert.equal(constants.get("header.accept"), "application/json");
  assert.equal(constants.get("path[2]"), "search");
  assert.deepEqual(
    search.credentials.map((c: any) => c.slot),
    ["header.x-csrf-token"],
  );
  assert.match(search.credentials[0].values, /same value in both/);
  assert.match(search.held_out_check, /^pass/);
  // A third example with a slot the first two never had fails the check and names the slot.
  const failed = await json(["diff", SITE, String(lamp), String(desk), String(oak)]);
  assert.equal(failed.held_out_check.result, "fail");
  assert.deepEqual(
    failed.held_out_check.violations.map((v: any) => v.slot),
    ["query.filter"],
  );

  // RPC: the method is a constant of the operation, the parameters sit in the decoded body.
  const [add1, add2] = ["add item 101 to the cart", "add item 104 to the cart"].map((l) => seqOf(l));
  const rpc = await json(["diff", SITE, String(add1), String(add2)]);
  assert.deepEqual(rpc.parameters.map((p: any) => p.slot).sort(), ["body$.id", "body$.params.item_id", "body$.params.qty"]);
  assert.ok(rpc.constants.some((c: any) => c.slot === "body$.method" && c.value === "cart.add"));
  assert.ok(rpc.help.some((h: string) => h.includes("held-out")));

  // The discriminator in the query is a constant; a per-call random query value is a parameter.
  const feed = await json(["diff", SITE, String(seqOf("load the feed")), String(seqOf("load more of the feed"))]);
  assert.deepEqual(feed.parameters.map((p: any) => p.slot).sort(), ["body$.params.offset", "query.rid"]);
  assert.ok(feed.constants.some((c: any) => c.slot === "query.method" && c.value === "feed.list"));
  assert.ok(feed.constants.some((c: any) => c.slot === "body$.params.limit" && c.value === "20"));

  // GraphQL: variables vary, the document does not.
  const gql = await json(["diff", SITE, String(seqOf("list two products")), String(seqOf("list four products"))]);
  assert.deepEqual(
    gql.parameters.map((p: any) => [p.slot, p.a, p.b]),
    [["body$.variables.first", "2", "4"]],
  );
  assert.ok(gql.constants.some((c: any) => c.slot === "body$.operationName" && c.value === "ProductList"));

  // JSON inside a query parameter is opened.
  const trpc = await json(["diff", SITE, String(seqOf("open product 101 in the side panel")), String(seqOf("open product 104 in the side panel"))]);
  assert.deepEqual(
    trpc.parameters.map((p: any) => [p.slot, p.a, p.b]),
    [["query.input$.id", "101", "104"]],
  );

  // A path id that both examples took from the same list is a parameter with its source.
  const items = await json(["diff", SITE, String(seqOf("open item 101", "/api/items/101")), String(seqOf("open item 102", "/api/items/102")), String(seqOf("open item 104", "/api/items/104"))]);
  assert.equal(items.parameters.length, 1);
  assert.equal(items.parameters[0].slot, "path[3]");
  assert.match(items.parameters[0].from_earlier_response, /\$\.items\[\]\.id \(list item\)/);
  assert.match(items.held_out_check, /^pass/);

  // A signature differs without its value being known; the timestamp next to it is a parameter.
  const signed = await json(["diff", SITE, String(seqOf("send a transfer of 25")), String(seqOf("send a transfer of 40"))]);
  assert.deepEqual(signed.parameters.map((p: any) => p.slot).sort(), ["body$.amount", "header.x-timestamp"]);
  const signature = signed.credentials.find((c: any) => c.slot === "header.x-signature");
  assert.match(signature.values, /differs/);

  // Two requests of different endpoints are compared, with a plain warning.
  const mixed = await json(["diff", SITE, String(lamp), String(add1)]);
  assert.match(mixed.diff.endpoint, /^DIFFERENT endpoints/);
  const same = await s.world.recon(["diff", SITE, String(lamp), String(lamp)]);
  assert.equal(same.code, 2);
});

test("link: request values are traced to the earlier response that supplied them", async () => {
  const links = (await json(["link", SITE])).links as { seq: number; slot: string; value: string; kind: string; from_seq: number; at: string }[];
  const find = (seq: number, slot: string) => links.find((l) => l.seq === seq && l.slot === slot);
  // An item of a list: a parameter, and the list is where a client gets the choices.
  const item = find(seqOf("open item 104", "/api/items/104"), "path[3]");
  assert.ok(item);
  assert.match(item.kind, /^parameter/);
  assert.equal(item.at, "$.items[].id");
  assert.equal(item.from_seq, seqOf("go to page 2 of the item list"), "item 104 is on page 2");
  const order = find(seqOf("open order 5001"), "path[3]");
  assert.equal(order?.at, "$.orders[].id");
  assert.equal(order?.from_seq, seqOf("view open orders"));
  // A single generated field: a run-time reference, the earlier call has to be made first.
  const upload = find(seqOf("upload a receipt", "/api/attachments"), "body$.upload_id");
  assert.ok(upload);
  assert.match(upload.kind, /^run-time reference/);
  assert.equal(upload.from_seq, seqOf("upload a receipt", "/api/upload"));
  assert.equal(upload.at, "$.upload_id");
  // A token a response issued and a later request sent: matched by value, reported by kind and length.
  const bearer = find(seqOf("view open orders"), "header:authorization");
  assert.ok(bearer);
  assert.match(bearer.kind, /^credential/);
  assert.equal(bearer.from_seq, seqOf("refresh the session"));
  assert.equal(bearer.value, `opaque, ${SECRETS.issued.length} chars`);
  const scoped = await json(["link", SITE, "--seq", String(seqOf("open order 5001"))]);
  assert.equal(scoped.links.length, 1);
});

test("auth: where each credential comes from, which endpoint needs the page, and the cookie session", async () => {
  const auth = await json(["auth", SITE]);
  const creds = auth.credentials as { where: string; kind: string; calls: number; values: string; source: string }[];
  const sources = (where: string): string[] => creds.filter((c) => c.where === where).map((c) => c.source);
  // Each source is an expression to evaluate in the page: checked here by what it names.
  assert.deepEqual(sources("header:x-csrf-token"), ['document.querySelector("meta[name=\\"csrf-token\\"]").content']);
  assert.deepEqual(sources("header:x-xsrf-token"), ["document.cookie.match(/(?:^|; )XSRF-TOKEN=([^;]*)/)[1]"]);
  assert.deepEqual(sources("header:x-api-key"), ["window.__APP_CONFIG__.apiKey"]);
  assert.deepEqual(sources("query:api_key"), ["window.__APP_CONFIG__.apiKey"]);
  // Two bearer tokens in one header: one from storage, one that a response issued and the page parked in storage.
  const bearers = creds.filter((c) => c.where === "header:authorization");
  assert.equal(bearers.length, 2);
  assert.ok(bearers.some((c) => c.kind === `bearer jwt, ${SECRETS.bearer.length} chars` && c.source === 'localStorage.getItem("auth_token")'));
  const issued = bearers.find((c) => c.source.includes('sessionStorage.getItem("access")'));
  assert.ok(issued);
  assert.match(issued.source, /issued by the response of request \d+ \(response:access_token\)/);
  assert.match(sources("header:x-signature")[0] as string, /computed by page script/);
  assert.match(sources("body:password")[0] as string, /typed by the user/);
  assert.deepEqual(sources("body:authenticity_token"), ['document.querySelector("meta[name=\\"csrf-token\\"]").content'], "the hidden field holds the same token as the meta tag, which was found first");

  const headers = new Map<string, any>(auth.headers_set_by_page.map((h: any) => [h.header, h]));
  assert.equal(headers.get("x-csrf-token").class, "csrf token");
  assert.equal(headers.get("authorization").class, "credential (bearer)");
  assert.equal(headers.get("x-signature").class, "request signature (computed per request)");
  assert.equal(headers.get("x-timestamp").class, "timestamp (new per request)");
  assert.equal(headers.get("accept").class, "content negotiation");
  assert.ok(!headers.has("cookie") && !headers.has("user-agent"), "browser-set headers are never seen by the shim");

  assert.equal(auth.transport.length, 1);
  assert.equal(strip(auth.transport[0].identity), "POST app.shop.test/api/signed/transfer");
  assert.equal(auth.transport[0].transport, "page-context only");

  const sessions = new Map<string, any>(auth.sessions.map((x: any) => [strip(x.host), x]));
  assert.equal(sessions.get("app.shop.test").cookie_session, "inferred");
  assert.match(sessions.get("app.shop.test").evidence, /carried no page-set session credential/);
  assert.equal(sessions.get("api.partner.test").cookie_session, "not inferred");
  // Cookie names only, and only the one a script can read: the HttpOnly session cookie is invisible to the page.
  assert.equal(auth.readable_cookie_names, "XSRF-TOKEN");
});

test("the ledger is raw: what the page sent and received, value for value, and nothing is masked anywhere", async () => {
  const dir = join(s.world.ledger, SITE);
  const index = readFileSync(join(dir, "index.jsonl"), "utf8");
  const bodyOf = (label: string, match = ""): any => JSON.parse(readFileSync(join(dir, "bodies", `${seqOf(label, match)}.json`), "utf8"));
  // Credentials are in the ledger as they were sent: headers, the URL, a form field, a socket frame, an answer.
  assert.ok(index.includes(`"authorization":"Bearer ${SECRETS.bearer}"`));
  assert.ok(index.includes(`"authorization":"Bearer ${SECRETS.issued}"`));
  assert.ok(index.includes(`"x-csrf-token":"${SECRETS.csrf}"`));
  assert.ok(index.includes(`"x-api-key":"${SECRETS.apiKey}"`));
  assert.ok(index.includes(`api_key=${SECRETS.apiKey}&fields=plan`));
  assert.equal(s.site.signatures.size, 2);
  for (const signature of s.site.signatures) assert.ok(index.includes(`"x-signature":"${signature}"`));
  assert.deepEqual(bodyOf("save the account settings").request.body.fields, [
    ["display_name", "Marguerite O."],
    ["password", SECRETS.password],
    ["csrf_token", SECRETS.csrf],
    ["newsletter", "on"],
  ]);
  assert.deepEqual(bodyOf("apply a coupon").request.body.fields, [
    ["coupon", "SPRING-SALE"],
    ["card_number", SECRETS.card],
    ["authenticity_token", SECRETS.csrf],
  ]);
  assert.equal(bodyOf("refresh the session").response.text, JSON.stringify({ access_token: SECRETS.issued, expires_in: 3600, note: SECRETS.csrf }));
  const frames = bodyOf("watch live prices").frames as { d: string; text: string }[];
  assert.equal(frames[0]?.text, JSON.stringify({ type: "subscribe", channel: "prices", ticket: SECRETS.wsTicket }));
  assert.ok(frames.some((f) => f.d === "in" && f.text === JSON.stringify({ type: "debug", echo: SECRETS.csrf })));

  // The answer that broke the old capture: the digits of a credential inside a larger number, an integer
  // beyond a double, a decimal with a trailing zero. The stored text is the served text, character for character.
  const clock = bodyOf("read the server clock");
  assert.equal(clock.response.text, CLOCK_TEXT);
  assert.equal(clock.request.headers["x-auth-token"], SECRETS.pin);
  assert.ok(CLOCK_TEXT.includes(`1${SECRETS.pin}882331`) && CLOCK_TEXT.includes("9007199254740993123") && CLOCK_TEXT.includes("1.10"));
  const shown = await s.world.recon(["show", SITE, String(seqOf("read the server clock")), "--body"]);
  assert.ok(shown.stdout.includes("9007199254740993123") && shown.stdout.includes(`1${SECRETS.pin}882331`), shown.stdout);

  // Every stored JSON answer is one the site gave for that URL, every stored JSON request body is one it
  // received, and every header the page set arrived with the stored value.
  let answers = 0;
  let requests = 0;
  for (const line of index.trim().split("\n")) {
    const rec = JSON.parse(line);
    if (rec.host !== `app.shop.test:${s.site.port}` || !["fetch", "xhr"].includes(rec.kind)) continue;
    const body = JSON.parse(readFileSync(join(dir, "bodies", `${rec.n}.json`), "utf8"));
    const sentTo = rec.url.slice(rec.url.indexOf("/", 8));
    // An answer that came through a redirect is the answer of where the redirect led.
    const followed = body.response?.redirected as string | undefined;
    const path = followed ? followed.slice(followed.indexOf("/", 8)) : sentTo;
    const arrived = s.site.seen.filter((x) => x.host === "app.shop.test" && x.method === rec.method && x.path === sentTo);
    assert.ok(arrived.length > 0, `the site never received ${rec.method} ${sentTo}`);
    for (const [name, value] of Object.entries(body.request.headers)) assert.ok(arrived.some((x) => x.headers[name] === value), `request ${rec.n}: header ${name} was not sent as stored`);
    if (body.request.body.kind === "json") {
      assert.ok(arrived.some((x) => x.body === body.request.body.text), `request ${rec.n}: the stored request body is not what the site received`);
      requests++;
    }
    if (body.response?.kind === "json" && !body.response.truncated && body.response.text !== undefined) {
      assert.ok(s.site.served.some((x) => x.path === path && x.text === body.response.text), `request ${rec.n}: the stored answer of ${path} is not what the site sent`);
      answers++;
    }
    assert.equal(body.response?.value, undefined, "the parsed value is derived on read, never stored");
  }
  assert.ok(answers > 80 && requests > 15, `${answers} answers and ${requests} request bodies compared`);

  // Nothing anywhere stands in for a value.
  const haystacks: [string, string][] = [];
  s.outputs.forEach((text, i) => haystacks.push([`page output ${i}`, text]));
  s.fullDrains.forEach((text, i) => haystacks.push([`decoded full drain ${i}`, decodeFrames(text)]));
  for (const file of filesUnder(dir).filter((f) => !f.dir)) haystacks.push([file.path, file.text]);
  for (const args of [
    ["list", SITE, "--all", "--limit", "5000", "--fields", "req,res,page"],
    ["auth", SITE],
    ["link", SITE],
    ...[seqOf("save the account settings"), seqOf("refresh the session"), seqOf("watch live prices"), seqOf("view my plan"), seqOf("apply a coupon")].map((n) => ["show", SITE, String(n), "--body", "--full"]),
  ]) {
    const result = await s.world.recon(args);
    assert.equal(result.code, 0, result.stdout);
    haystacks.push([`recon ${args.join(" ")}`, result.stdout]);
  }
  for (const [name, text] of haystacks) assert.ok(!/REDACTED|\[redacted/i.test(text), `${name} holds a redaction marker`);
  // The drain carries the capture to the ledger whole: the decoded frames hold the same values.
  const drained = s.fullDrains.map(decodeFrames).join("\n");
  for (const value of [SECRETS.bearer, SECRETS.csrf, SECRETS.apiKey, SECRETS.password, SECRETS.card, SECRETS.wsTicket, SECRETS.issued, CONTENT.sellerName]) assert.ok(drained.includes(value), `the drains lack ${value.slice(0, 12)}`);
  assert.ok(drained.includes(CLOCK_TEXT.replaceAll('"', '\\"')), "the clock answer travels as its own text");
  // `show --body` prints what was sent, as it was sent.
  const settings = await json(["show", SITE, String(seqOf("save the account settings")), "--body"]);
  assert.ok(settings.request_body.includes(`password=${SECRETS.password}`));
  // What a credential is stays known (by its name, its scheme word or its look), without touching the value.
  const creds = new Map<string, string>(settings.credentials.map((c: any) => [c.where, c.value]));
  assert.equal(creds.get("body:password"), `opaque, ${SECRETS.password.length} chars`);
  assert.equal(creds.get("body:csrf_token"), `opaque, ${SECRETS.csrf.length} chars`);
  // The flags that masked are gone, not ignored.
  const flag = await s.world.recon(["ingest", "other", s.drainFiles[0] as string, "--redact-key", "display_name"]);
  assert.equal(flag.code, 2);
  assert.match(flag.stdout, /unknown flag --redact-key/);
  assert.ok(s.api.length > 3 && !s.api.includes("redact"), `the in-page API is ${s.api.join(", ")}`);
});

test("missed(): calls through a saved fetch reference and calls made before install are reported, one for one", () => {
  const text = strip(s.missed);
  assert.match(text, /^recon missed \| 6 of \d+ fetch\/XHR\/beacon calls .* \(2 bypassed the wrappers, 4 made before install\) \| 4 of them have a captured request of the same operation \(seq given\)/);
  const lines = text.split("\n");
  const count = (re: RegExp): number => lines.filter((l) => re.test(l)).length;
  // A row is: why, type, status, METHOD, host/path?query-keys, discriminator, and the captured request of the same
  // operation when there is one. The browser's list has no methods: `?` unless such a request tells it.
  assert.equal(count(/^bypassed fetch 200 \? app\.shop\.test\/api\/legacy\/ping at \+/), 1);
  // The same URL was requested three times: before install, through the wrapper, and through the saved reference.
  // Only the wrapped call is accounted for; the other two are told apart by when they happened.
  assert.equal(count(/^bypassed fetch 200 GET app\.shop\.test\/api\/items\?page,limit = seq \d+ at \+/), 1);
  assert.equal(count(/^before-install fetch 200 GET app\.shop\.test\/api\/items\?page,limit = seq \d+ at -/), 1);
  assert.equal(count(/^before-install fetch 200 \? app\.shop\.test\/api\/categories at -/), 1);
  // Two polls before install are one row, counted.
  assert.equal(count(/^before-install fetch 200 GET app\.shop\.test\/api\/heartbeat = seq \d+ \(x2\) at -/), 1);
  assert.ok(text.includes("saved before install"));
  assert.ok(text.includes("method ?: the browser's timing list has no HTTP methods and no bodies. `await __recon.pageload()`"));
  // The ledger does not hold what bypassed the shim, and the ingest says so.
  assert.ok(!rows.some((r) => r.target.includes("/api/legacy/ping") || r.target.includes("/api/categories")));
  const warnings = s.ingests.at(-2)?.json().warnings as string[];
  // What the warnings count is what the ledger lacks: a missed call whose operation another request captured is named apart.
  assert.ok(warnings.some((w) => /^1 call went around the wrappers .* NOT in the ledger/.test(w)), JSON.stringify(warnings));
  assert.ok(warnings.some((w) => /^1 call made before the shim was installed, with no captured request of the same operation/.test(w)), JSON.stringify(warnings));
  assert.ok(warnings.some((w) => /^4 calls the recorder did not see have a captured request of the same operation/.test(w)), JSON.stringify(warnings));
});

test("a full drain is a padded, self-checking frame; ingest takes it in any wrapper and refuses a damaged one", async () => {
  const first = s.fullDrains[0] as string;
  assert.ok(first.length >= 64000, `the first full drain is ${first.length} chars`);
  assert.match(first, /^recon-drain 2 \| capture [0-9a-f]{6} \| \d+ records \(seq 1-\d+\) \| 0 remaining/);
  assert.ok(!first.slice(0, 2050).includes("RECON1:"), "the preview a harness shows holds no payload");
  const envelope = JSON.parse(decodeFrames(first));
  assert.equal(envelope.format, "recon-drain");
  assert.equal(envelope.v, 2);
  // Small chunks: several drains, each one a whole frame, the last one says nothing is left.
  assert.ok(s.fullDrains.length >= 5, `${s.fullDrains.length} full drains`);
  assert.match(s.fullDrains[1] as string, /\| [1-9]\d* remaining \(call __recon\.drain\(\{mode:"full"\}\) again/);
  assert.match(s.fullDrains.at(-2) as string, /\| 0 remaining/);
  for (const ingest of s.ingests) assert.equal(ingest.code, 0, ingest.stdout);
  assert.ok(s.ingests[1]?.json().help.some((h: string) => /records are still in the page/.test(h)));
  // Three wrappers were used: the desktop app's JSON array, raw text, and a generic JSON object.
  assert.ok(readFileSync(s.drainFiles[0] as string, "utf8").startsWith('[{"type":"text","text":"\\"recon-drain'));
  assert.ok(readFileSync(s.drainFiles[1] as string, "utf8").startsWith("recon-drain 2"));
  assert.ok(readFileSync(s.drainFiles[2] as string, "utf8").startsWith('{"result":'));

  // Ingesting a capture again changes nothing.
  const total = rows.length;
  const again = (await json(["ingest", SITE, s.drainFiles[0] as string])).ingested;
  assert.equal(again.added, 0);
  assert.equal(again.updated, 0);
  assert.ok(again.duplicates > 10);
  assert.ok(again.total.startsWith(`${total} requests`));

  // A file cut short, and a frame with a changed character, are refused whole.
  const whole = readFileSync(s.drainFiles[1] as string, "utf8");
  const cut = join(s.world.work, "cut.txt");
  writeFileSync(cut, whole.slice(0, Math.floor(whole.length / 2)));
  const refused = await s.world.recon(["ingest", SITE, cut]);
  assert.equal(refused.code, 1);
  assert.match(refused.stdout, /code: BAD_INPUT/);
  assert.match(refused.stdout, /cut off|incomplete|truncated/i);
  const at = whole.indexOf(":", whole.indexOf("RECON1:") + 20) + 400;
  const flipped = join(s.world.work, "flipped.txt");
  writeFileSync(flipped, `${whole.slice(0, at)}${whole[at] === "A" ? "B" : "A"}${whole.slice(at + 1)}`);
  const damaged = await s.world.recon(["ingest", SITE, flipped]);
  assert.equal(damaged.code, 1);
  assert.match(damaged.stdout, /checksum/);
  assert.equal((await json(["list", SITE, "--all", "--limit", "1"])).count.split(" of ")[1].split(" ")[0], String(total), "a refused ingest wrote nothing");
});

test("the ledger is private, one index line and one body file per request", () => {
  const all = filesUnder(s.world.ledger);
  for (const entry of all) assert.equal(entry.mode, entry.dir ? 0o700 : 0o600, `${entry.path} has mode ${entry.mode.toString(8)}`);
  const index = readFileSync(join(s.world.ledger, SITE, "index.jsonl"), "utf8").trim().split("\n");
  assert.equal(index.length, rows.length);
  assert.equal(readdirSync(join(s.world.ledger, SITE, "bodies")).length, rows.length);
  const meta = JSON.parse(readFileSync(join(s.world.ledger, SITE, "meta.json"), "utf8"));
  assert.equal(meta.format, 2);
  assert.equal(Object.keys(meta.captures).length, 1, "one capture, across the navigation");
});

test("show: one request with shapes; bodies on request, cut with a size and a way to the rest", async () => {
  const big = seqOf("export all rows");
  const shown = await json(["show", SITE, String(big)]);
  assert.equal(shown.received.stored, "cut: the first 524288 of 710602 characters");
  assert.ok(shown.received.size > 524288);
  assert.equal(shown.received.shape, "{rows:[{row:num,label:str,ok:bool,ref:null|str}]}", "the shape is taken from the whole body, before the cut");
  assert.ok(shown.help.some((h: string) => h.includes("--body")));
  assert.equal(shown.response_body, undefined);
  const body = await json(["show", SITE, String(big), "--body"]);
  assert.match(body.response_body, /\.\.\. \(truncated, \d+ chars total\)$/);
  assert.ok(body.response_body.length < 1700);
  assert.ok(body.help.some((h: string) => h.includes("--body --full")));
  // No flag prints a large body whole into the conversation: --full is capped, and the complete stored body goes to a file.
  const full = await json(["show", SITE, String(big), "--body", "--full"]);
  assert.ok(full.response_body.length > 7000 && full.response_body.length < 8200, String(full.response_body.length));
  assert.ok(full.help.some((h: string) => h.includes("--out <file>")));
  const outFile = join(s.world.work, "body.txt");
  const toFile = await s.world.recon(["show", SITE, String(big), "--body", "--out", outFile]);
  assert.equal(toFile.code, 0);
  assert.ok(toFile.stdout.length < 3000, "nothing of the body is printed");
  assert.match(toFile.stdout, /bodies_written: "?\d+ characters to /);
  assert.ok(readFileSync(outFile, "utf8").length >= 524288);
  assert.equal(statSync(outFile).mode & 0o777, 0o600);
  // A record too large for the chunk size the agent asked for arrives without bodies, and says so.
  const again = await json(["show", SITE, String(seqOf("export all rows again"))]);
  assert.match(again.request.note, /bodies dropped: this record alone exceeds the drain chunk size/);
  assert.equal(again.received.shape, "{rows:[{row:num,label:str,ok:bool,ref:null|str}]}");

  const upload = await json(["show", SITE, String(seqOf("upload a receipt", "/api/upload")), "--body"]);
  assert.equal(upload.sent.kind, "multipart");
  assert.match(upload.request_body, /note=receipt for the order\nfile: file "receipt\.txt" \(text\/plain, 23 bytes\)/);
  const socket = await json(["show", SITE, String(seqOf("watch live prices")), "--body"]);
  assert.equal(socket.frames, "2 sent, 4 received");
  assert.match(socket.frame_log, /^> \+\d+ms \{"type":"subscribe"/);
  const redirect = await json(["show", SITE, String(seqOf("follow the item shortcut"))]);
  assert.equal(strip(redirect.received.redirected_to), "http://app.shop.test/api/items/101");
  const form = await json(["show", SITE, String(seqOf("apply a coupon"))]);
  assert.equal(form.request.kind, "form");
  assert.equal(form.request.status, "none");
  const missing = await s.world.recon(["show", SITE, "99999"]);
  assert.equal(missing.code, 1);
  assert.match(missing.stdout, /code: NOT_FOUND/);
});

test("list: by action, by endpoint, with definitive empty states", async () => {
  const byAction = await json(["list", SITE, "--action", "open item 101"]);
  assert.equal(byAction.requests.length, 2);
  assert.match(byAction.count, /^2 of 2 requests for action "open item 101"/);
  const partial = await json(["list", SITE, "--action", "COUPON"]);
  assert.equal(partial.requests.length, 1);
  const none = await json(["list", SITE, "--action", "delete everything"]);
  assert.match(none.requests, /^0 requests: no action label in site "shop" matches "delete everything"/);
  assert.match(none.help[0], /^Actions here: /);
  const background = await json(["list", SITE, "--action", "none"]);
  assert.deepEqual(
    background.requests.map((r: any) => strip(r.target)),
    ["app.shop.test/api/users/dave"],
  );
  const cartAdd = endpoints.find((e) => e.operation === "method=cart.add");
  const byEndpoint = await json(["list", SITE, "--endpoint", cartAdd?.id as string, "--fields", "req,res"]);
  assert.equal(byEndpoint.requests.length, 2);
  assert.equal(byEndpoint.requests[0].req, "json{method:str,params:{item_id:num,qty:num},id:num}");
  const paged = await json(["list", SITE, "--all", "--limit", "10"]);
  assert.equal(paged.requests.length, 10);
  assert.ok(paged.help.some((h: string) => h.includes("--offset 10")));
  const unknown = await s.world.recon(["list", SITE, "--endpoint", "ffffff"]);
  assert.equal(unknown.code, 1);
});

test("fixture: files in the kit's format, with shapes and invented values, and nothing from the capture", async () => {
  const out = join(s.world.work, "fixtures");
  const picks: [string, string][] = [
    ["open the item list", ""],
    ["open item 101", "/api/items/101"],
    ["add item 101 to the cart", ""],
    ["load the feed", ""],
    ["list two products", ""],
    ["open the account menu", ""],
    ["save the account settings", ""],
    ["upload a receipt", "/api/upload"],
    ["refresh the session", ""],
    ["export all rows again", ""],
    ["open product 101 in the side panel", ""],
    ["view open orders", ""],
    ["view my profile", ""],
    ["check stock in the north", ""],
    ["read the server clock", ""],
  ];
  const seqs = picks.map(([label, match]) => String(seqOf(label, match)));
  const written = await json(["fixture", SITE, ...seqs, "--out", out]);
  assert.equal(written.fixtures.length, picks.length);
  const files = readdirSync(out).sort();
  assert.equal(files.length, picks.length);
  const fixtures = new Map<string, Fixture>();
  for (const file of files) {
    const text = readFileSync(join(out, file), "utf8");
    const fixture = JSON.parse(text) as Fixture;
    assert.equal(checkFixture(fixture), null, `${file}: ${checkFixture(fixture)}`);
    assert.equal(`${fixture.id}.json`, file);
    assert.equal(fixture.fixture_version, 1);
    assert.equal(fixture.x_recon.values, "synthesized");
    assert.ok(fixture.request.headers.every((h) => typeof h === "string" && h === h.toLowerCase()), "header names only");
    // Nothing the site said or was told: no content, no secret, no key of a map.
    for (const value of [...Object.values(CONTENT).flat(), ...everySecret(), "REDACTED", "Linen", "Brass", "cart-88", "SKU-1", "Marguerite", "receipt", "Welcome", "user-42", "up_", "wk-public", "Lund", "9007199254740993123"]) {
      assert.ok(!text.includes(value), `${file} contains "${value}"`);
    }
    fixtures.set(fixture.id, fixture);
  }
  // An id is a readable name plus six hex digits of the request's form.
  const get = (name: string): Fixture => {
    const hits = [...fixtures.values()].filter((f) => f.id.startsWith(`${name}-`) && /^[0-9a-f]{6}$/.test(f.id.slice(name.length + 1)));
    assert.equal(hits.length, 1, `fixture ${name} among ${[...fixtures.keys()].join(", ")}`);
    return hits[0] as Fixture;
  };
  // What sending the request does travels with the fixture; a POST nobody vouched for is unknown, never read.
  assert.equal(get("get-api-items").request.effect, "read");
  assert.equal(get("post-rpc-cart.add").request.effect, "write");
  assert.equal(get("post-api-upload").request.effect, "write");
  assert.equal(get("post-api-call-feed.list").request.effect, "unknown");
  assert.equal(get("post-graphql-productlist").request.effect, "read");

  const list = get("get-api-items");
  assert.equal(strip(list.request.origin), "http://app.shop.test");
  assert.equal(list.request.path, "/api/items");
  assert.deepEqual(list.request.query, { page: "string", limit: "string" });
  assert.equal(list.request.discriminator, null);
  assert.deepEqual(list.request.headers, ["accept", "x-csrf-token"]);
  assert.deepEqual(list.request.body, { kind: "none", shape: null });
  assert.equal(list.response.status, 200);
  assert.equal(list.response.headers["content-type"], "application/json; charset=utf-8");
  // The contract is merged over both captured pages: an optional key and a nullable field.
  assert.deepEqual(list.response.shape, { items: [{ id: "number", name: "string", price: "number", tags: ["string"], "owner?": { id: "number", name: "string" } }], page: "number", total: "number", next_page: "null|number" });
  assert.equal((list.response.body as any).items.length, 3);

  assert.equal(get("get-api-items-id").request.path, "/api/items/{num}");
  assert.deepEqual(get("post-rpc-cart.add").request.discriminator, { in: "body", key: "method", value: "cart.add" });
  assert.deepEqual(get("post-rpc-cart.add").request.body, { kind: "json", shape: { method: "string", params: { item_id: "number", qty: "number" }, id: "number" } });
  assert.deepEqual(get("post-api-call-feed.list").request.discriminator, { in: "query", key: "method", value: "feed.list" });
  assert.deepEqual(get("post-graphql-productlist").request.discriminator, { in: "body", key: "operationName", value: "ProductList" });
  // An anonymous operation has no name to match on: the document itself is the discriminator.
  assert.deepEqual(get("post-graphql-op").request.discriminator, { in: "body", key: "query", value: "{ viewer { id name } }" });
  assert.deepEqual(get("post-account-settings").request.body, { kind: "form", shape: { display_name: "string", password: "string", csrf_token: "string", newsletter: "string" } });
  assert.deepEqual(get("post-api-upload").request.body, { kind: "multipart", shape: { note: "string", file: "file" } });
  assert.equal(get("post-api-upload").response.status, 201);
  assert.deepEqual(get("post-api-session-refresh").response.shape, { access_token: "string", expires_in: "number", note: "string" });
  // A body that was not stored is invented from its shape alone, and the file says so.
  const big = get("get-api-export");
  assert.deepEqual(big.response.shape, { rows: [{ row: "number", label: "string", ok: "boolean", ref: "null|string" }] });
  assert.ok(big.x_recon.notes?.some((n) => /invented from the shape alone/.test(n)));
  assert.equal(get("get-trpc-product.byid").request.discriminator, null, "a tRPC procedure is part of the path");
  assert.deepEqual(get("get-trpc-product.byid").request.query, { input: "string" });
  // Invented values keep the format of the real ones.
  assert.match((get("post-rpc-user.profile").response.body as any).result.email, /^user\d+@example\.test$/);

  // The method that is in the query and in the body is written where a matcher reads it: the body.
  const stock = get("post-api-both-stock.summary");
  assert.deepEqual(stock.request.discriminator, { in: "body", key: "method", value: "stock.summary" });
  assert.deepEqual(stock.request.query, { method: "string" });
  // An object whose keys are data is a map: {"*": S} in the contract, invented keys in the body. Three ways to tell:
  // the keys are named by a list in the same answer, the two captured answers disagree about them, a key is an id.
  const result = (stock.response.shape as any).result;
  assert.deepEqual(result.per_category, { "*": "number" });
  assert.deepEqual(result.per_warehouse, { "*": "number" });
  assert.deepEqual(result.stores, { "*": { open: "boolean", city: "string" } });
  assert.deepEqual(result.totals, { units: "number", value: "number" }, "an object of field names keeps them");
  assert.deepEqual(result.categories, ["string"]);
  const invented = (stock.response.body as any).result;
  for (const map of ["per_category", "per_warehouse", "stores"]) {
    const keys = Object.keys(invented[map]);
    assert.ok(keys.length > 0 && keys.every((k) => /^key-\d+$/.test(k)), `${map} has the keys ${keys.join(", ")}`);
  }
  assert.deepEqual(Object.keys(invented.stores[Object.keys(invented.stores)[0] as string]), ["open", "city"], "the entries of a map keep their structure");
  assert.ok(stock.x_recon.notes?.some((n) => n.startsWith("maps (keys are data") && n.includes("$.result.per_category") && n.includes("$.result.per_warehouse") && n.includes("$.result.stores")));
  const stockRow = written.fixtures.find((f: any) => f.id === stock.id);
  assert.match(stockRow.maps, /\$\.result\.per_category/);
  // The rules can be corrected by hand, both ways.
  const byHand = join(s.world.work, "fixtures-by-hand");
  const corrected = await json(["fixture", SITE, String(seqOf("check stock in the north")), String(seqOf("view open orders")), "--out", byHand, "--struct", "$.result.per_category", "--map", "$.orders[]"]);
  const stock2 = JSON.parse(readFileSync(join(byHand, `${corrected.fixtures[0].id}.json`), "utf8")) as Fixture;
  assert.deepEqual((stock2.response.shape as any).result.per_category, { lighting: "number", desk: "number", reading: "number" });
  const orders2 = JSON.parse(readFileSync(join(byHand, `${corrected.fixtures[1].id}.json`), "utf8")) as Fixture;
  assert.deepEqual(orders2.response.shape, { orders: [{ "*": "number|string" }] });
  // A number keeps its kind and loses its value; the clock's numbers are not in the file (checked above for every file).
  assert.deepEqual(get("get-api-clock").response.shape, { now: "number", serial: "number", ratio: "number", session: { pin: "string" } });
  // There is no way to write captured values into a fixture.
  const keep = await s.world.recon(["fixture", SITE, seqs[0] as string, "--out", out, "--keep-values"]);
  assert.equal(keep.code, 2);
  assert.match(keep.stdout, /unknown flag --keep-values/);

  const socket = await s.world.recon(["fixture", SITE, String(seqOf("watch live prices")), "--out", out]);
  assert.equal(socket.code, 1);
  assert.match(socket.stdout, /only HTTP requests can be written as fixtures/);
  const noOut = await s.world.recon(["fixture", SITE, seqs[0] as string]);
  assert.equal(noOut.code, 2);
});

test("coverage: inventory features against what was captured", async () => {
  const inventory = join(s.world.work, "inventory.md");
  writeFileSync(inventory, ["# Features of the shop", "- items: the item list with pagination", "- item-detail: one item with its reviews", "- search: full-text search", "- cart", "- legacy-widget: the old widget", "- page-view: analytics", "- wishlist: save an item for later", ""].join("\n"));
  const report = await json(["coverage", SITE, "--inventory", inventory]);
  assert.equal(report.coverage, "4 of 7 features captured, 3 open");
  const byFeature = new Map<string, any>(report.features.map((f: any) => [f.feature.split(" ")[0], f]));
  assert.equal(byFeature.get("items").status, "captured");
  assert.equal(byFeature.get("items").requests, 2);
  assert.equal(byFeature.get("item-detail").requests, 7);
  // The feature given to mark() decides: "search with the header box" was marked as another feature.
  assert.equal(byFeature.get("search").requests, 4);
  assert.equal(byFeature.get("cart").requests, 3);
  assert.equal(byFeature.get("legacy-widget").status, "marked, no request");
  assert.equal(byFeature.get("page-view").status, "only noise");
  assert.equal(byFeature.get("wishlist").status, "not captured");
  assert.ok(report.actions_outside_inventory.includes("view my profile"));
  assert.ok(!report.actions_outside_inventory.includes("open the item list"));
  assert.ok(report.help[0].includes('{feature: "wishlist"}'));

  const asJson = join(s.world.work, "inventory.json");
  writeFileSync(asJson, JSON.stringify({ features: [{ id: "checkout", name: "Checkout", actions: ["apply a coupon"] }, "orders"] }));
  const second = await json(["coverage", SITE, "--inventory", asJson]);
  assert.equal(second.coverage, "2 of 2 features captured, 0 open");
  const missing = await s.world.recon(["coverage", SITE, "--inventory", join(s.world.work, "nope.md")]);
  assert.equal(missing.code, 1);
  assert.equal((await s.world.recon(["coverage", SITE])).code, 2);
});

test("a ledger that starts in the middle of a capture: ingest prints the mapping, a page number is answered with its ledger number", async () => {
  // The page's index numbers requests per capture; a ledger numbers them per site.
  const late = await json(["ingest", "late", s.drainFiles[s.drainFiles.length - 1] as string]);
  const map = /its seq (\d+)-(\d+) is stored as 1-(\d+)/.exec(late.captures[0]);
  assert.ok(map, late.captures[0]);
  const [first, last, stored] = [Number(map[1]), Number(map[2]), Number(map[3])];
  assert.ok(first > 1 && stored === last - first + 1);
  const lost = await s.world.recon(["show", "late", String(last)]);
  assert.equal(lost.code, 1);
  assert.match(lost.stdout, new RegExp(`shows a request ${last}: the ledger stores it as request ${stored}`));
  assert.match((await s.world.recon(["show", "late", String(stored)])).stdout, new RegExp(`capture: \\S+ seq ${last} `));
});

test("a HAR file ingests into the same ledger and analysis, raw, with the browser's own headers kept apart", async () => {
  const har = readFileSync(s.harFile, "utf8");
  // The recording holds what no page script can see: the session cookie the browser attached.
  assert.ok(har.includes(SECRETS.sessionCookie) && har.includes(SECRETS.bearer) && har.includes(SECRETS.csrf));
  const ingested = await json(["ingest", "shophar", s.harFile]);
  assert.equal(ingested.ingested.source, "HAR file");
  assert.ok(ingested.ingested.added > 100);
  const ledger = filesUnder(join(s.world.ledger, "shophar")).filter((f) => !f.dir);
  for (const file of ledger) {
    assert.equal(file.mode, 0o600);
    assert.ok(!/REDACTED/.test(file.text), `${file.path} holds a redaction marker`);
  }
  const harText = ledger.map((f) => f.text).join("\n");
  for (const value of [SECRETS.sessionCookie, SECRETS.bearer, SECRETS.csrf, SECRETS.password, SECRETS.wsTicket, ...s.site.signatures]) assert.ok(harText.includes(value), `the HAR ledger lacks ${value.slice(0, 12)}`);
  const harEndpoints = ((await json(["endpoints", "shophar", "--all", "--limit", "5000"])).endpoints as typeof endpoints).map((e) => ({ ...e, target: strip(e.target) }));
  const identity = (e: (typeof endpoints)[number]): string => `${e.method} ${e.target} ${e.operation}`.trim();
  const fromHar = new Set(harEndpoints.map(identity));
  // Everything the shim captured as API is in the HAR under the same identity and the same id
  // (the form post is a document navigation there, and still the same endpoint).
  for (const e of endpoints.filter((x) => !x.noise)) {
    assert.ok(fromHar.has(identity(e)), `the HAR site lacks ${identity(e)}`);
    assert.equal(harEndpoints.find((h) => identity(h) === identity(e))?.id, e.id);
  }
  // And it holds what went around the shim.
  assert.ok(fromHar.has("GET app.shop.test/api/legacy/ping"));
  assert.ok(fromHar.has("GET app.shop.test/api/categories"));
  const preflight = harEndpoints.find((e) => e.method === "OPTIONS");
  assert.equal(preflight?.noise, "preflight");
  // A HAR marks no actions, so "nobody asked for it" is never a reason there.
  assert.equal(harEndpoints.find((e) => e.target === "app.shop.test/api/export")?.noise, "");
  assert.equal(harEndpoints.find((e) => e.target === "app.shop.test/api/heartbeat")?.noise, "background");

  const list = (await json(["list", "shophar", "--all", "--limit", "5000"])).requests as { seq: number; target: string; method: string }[];
  const socket = list.find((r) => r.target.includes("/live"));
  assert.ok(socket);
  const shown = await json(["show", "shophar", String(socket.seq), "--body"]);
  assert.equal(shown.frames, "2 sent, 4 received");
  assert.ok(shown.frame_log.includes(SECRETS.wsTicket));
  const settings = list.find((r) => r.target.includes("/account/settings"));
  const form = await json(["show", "shophar", String(settings?.seq), "--body"]);
  assert.ok(form.request_body.includes(`password=${SECRETS.password}`));
  // `headers_set_by_page` means the same in every capture; what the browser added is stored next to it.
  assert.ok(!Object.keys(form.headers_set_by_page).some((h) => ["cookie", "user-agent", "host", "origin", "referer"].includes(h)));
  const settingsBody = JSON.parse(readFileSync(join(s.world.ledger, "shophar", "bodies", `${settings?.seq}.json`), "utf8"));
  assert.ok(settingsBody.request.browser.cookie.includes(`sid=${SECRETS.sessionCookie}`));
  assert.ok("user-agent" in settingsBody.request.browser);
  // The document is in a HAR, and its text is kept: the page's own HTML may hold the data.
  const document = list.find((r) => r.method === "GET" && /app\.shop\.test(:\d+)?\/$/.test(r.target));
  assert.ok(document);
  const page = JSON.parse(readFileSync(join(s.world.ledger, "shophar", "bodies", `${document.seq}.json`), "utf8"));
  assert.equal(page.response.kind, "html");
  assert.ok(page.response.text.includes("window.__APP_CONFIG__"));
  const auth = await json(["auth", "shophar"]);
  assert.ok(auth.help.some((h: string) => h.includes("HAR")));
  assert.equal(auth.transport.length, 1);
  assert.ok(existsSync(join(s.world.ledger, "shophar", "meta.json")));
});

test("a recording that stops in the middle of a poll still shows the poll: a request without its answer says nothing about the answer", async () => {
  // What a HAR holds for a request that was under way when it was saved: no status and no body (cut before the
  // answer), or a status and no body (cut before the body was read). The session's own recording, cut that way.
  const cut = (last: (entry: any) => void, name: string): string => {
    const har = JSON.parse(readFileSync(s.harFile, "utf8"));
    const beats = har.log.entries.filter((e: any) => e.request.url.endsWith("/api/heartbeat"));
    assert.ok(beats.length >= 6);
    last(beats.at(-1));
    const file = join(s.world.work, name);
    writeFileSync(file, JSON.stringify(har));
    return file;
  };
  const unanswered = cut((e) => (e.response = { status: 0, headers: [], content: { mimeType: "", size: 0 } }), "cut-before-answer.har");
  const bodiless = cut((e) => delete e.response.content.text, "cut-before-body.har");
  for (const [site, file] of [["shopcut1", unanswered], ["shopcut2", bodiless]] as const) {
    assert.equal((await s.world.recon(["ingest", site, file])).code, 0);
    const rows = (await json(["noise", site, "--limit", "5000"])).noise as { target: string; class: string; why: string }[];
    const beat = rows.find((r) => r.target.endsWith("/api/heartbeat"));
    assert.equal(beat?.class, "background", `${site}: ${JSON.stringify(beat)}`);
    assert.match(beat?.why ?? "", /^poll: repeats about every 300 ms with a response that never varies \(\d+ calls\), whatever action is marked$/);
  }
  // An answer that does vary is still not a poll: one heartbeat that says something else.
  const varied = cut((e) => (e.response.content.text = '{"ok":false}'), "varied.har");
  assert.equal((await s.world.recon(["ingest", "shopvaried", varied])).code, 0);
  const rows = (await json(["noise", "shopvaried", "--limit", "5000"])).noise as { target: string }[];
  assert.ok(!rows.some((r) => r.target.endsWith("/api/heartbeat")));
});

test("side-effects: a state-changing request inside an action labelled as a read is named; auth never asks for a value", async () => {
  const fx = await json(["side-effects", SITE]);
  const rows = fx.side_effects as { seq: number; strength: string; action: string; method: string; target: string; why: string }[];
  const hit = rows.find((r) => r.action === "open message 7");
  assert.ok(hit, JSON.stringify(rows));
  assert.equal(hit.strength, "likely");
  assert.equal(hit.method, "POST");
  assert.match(hit.target, /\/api\/messages\/7\/mark_read/);
  assert.match(hit.why, /mark_read.*reads like a mutation/);
  // The GET of the same action is not one, and a read whose POST is named like a fetch is left out.
  assert.ok(!rows.some((r) => r.method === "GET" && r.action === "open message 7"));
  assert.ok(!rows.some((r) => r.action === "view the cart"));
  assert.match(fx.count, /likely/);
  // The endpoint itself is a write by its name, whatever the label said.
  const eps = (await json(["endpoints", SITE])).endpoints as any[];
  assert.equal(eps.find((e) => /mark_read$/.test(e.target)).rw, "write (name)");
  // A ledger with no declared read says that it cannot judge, instead of "none found".
  const none = await json(["side-effects", "shophar"]);
  assert.match(none.side_effects, /^nothing to judge: no captured action was labelled as a read/);

  const auth = await s.world.recon(["auth", SITE]);
  const help = await s.world.recon(["auth", "--help"]);
  for (const text of [auth.stdout, help.stdout]) {
    assert.ok(!/read the value|to read a value|evaluated in the page \(javascript_tool\)/i.test(text), text);
  }
  assert.match(auth.stdout, /Never evaluate it to bring a value into your context/);
  assert.match(auth.stdout, /session comes from the user's sign-in or a session the user imports/);
});
