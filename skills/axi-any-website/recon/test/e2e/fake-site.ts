/**
 * The fake site the end-to-end tests capture: one local HTTP server that
 * answers for several host names (the browser maps them to it with
 * `--host-resolver-rules`), so that cross-host calls, an analytics host and a
 * static host are real network requests to distinct origins.
 *
 * It exercises what a capture has to cope with: REST with path ids and
 * pagination, a cross-host JSON POST, RPC through one URL (method in the body,
 * and in the query), GraphQL (named, anonymous, and a body that only looks
 * like it), tRPC, a form-encoded write over XHR, a multipart upload, a
 * WebSocket, an event stream, a page that saved its own `fetch` before the
 * shim, a plain form post that navigates, a CSRF token in a meta tag, bearer
 * tokens in storage, a token issued by a response, an API key in the query, a
 * signed timestamp header, polls, telemetry, analytics and static files.
 *
 * Every secret the site hands out is in `SECRETS` (or, for per-request
 * signatures, recorded in `signatures`), and every JSON answer it gives is
 * recorded in `served`: the tests check that the ledger holds them as they
 * were, and that no fixture holds any of them.
 */
import { createHash, randomBytes } from "node:crypto";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import type { Duplex } from "node:stream";

export const SECRETS = {
  csrf: "csrfTok-7f3a9c2e5b8d4f1a6e0c9b7a",
  bearer: "eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiJ1c2VyLTQyIiwiZXhwIjoxOTk5OTk5OTk5fQ.c2lnbmF0dXJlLWZvci10ZXN0cy0wMTIzNDU2Nzg5",
  apiKey: "ak_live_9d8c7b6a5f4e3d2c1b0a",
  xsrfCookie: "xsrfCookie-51b2c3d4e5f6a7b8c9d0",
  sessionCookie: "sessHttpOnly-aa11bb22cc33dd44ee55",
  issued: "issuedTok-0f1e2d3c4b5a69788796a5b4",
  password: "hunter2-correct-horse-battery",
  signingKey: "signKey-4e5f6a7b8c9d0e1f2a3b",
  wsTicket: "wsTicket-a1b2c3d4e5f60718",
  card: "4111111111111111",
  // A short numeric credential: its digits also occur inside larger numbers of an answer (see CLOCK_TEXT).
  pin: "739105",
} as const;

/**
 * An answer served as these exact characters. It holds the digits of a credential inside a 13-digit
 * number, an integer larger than a double can hold, and a decimal with a trailing zero: a capture that
 * rewrites values, or that stores JSON by parsing and printing it, cannot return this text.
 */
export const CLOCK_TEXT = `{"now":1${SECRETS.pin}882331,"serial":9007199254740993123,"ratio":1.10,"session":{"pin":"${SECRETS.pin}"}}`;

/** Content of the site (names, texts, keys of maps): in the ledger as it is, never in a fixture. */
export const CONTENT = {
  itemName: "Walnut Reading Lamp",
  sellerName: "Marguerite Oyelaran",
  reviewText: "Sturdy base and a warm light, would buy again",
  email: "marguerite.oyelaran@mail.example",
  orderNote: "Leave the parcel with the neighbour at number nine",
  storeId: "st_9x2k4m7q1w8e",
  warehouses: ["northgate", "harbor", "southfield", "depot"],
} as const;

export const HOSTS = { app: "app.shop.test", partner: "api.partner.test", analytics: "api.segment.io", cdn: "cdn.shop.test" } as const;

/** The request signature both the page and the server compute (shipped to the page as source text). */
function sign(text: string): string {
  let out = "";
  for (let round = 0; round < 4; round++) {
    let h = 0x811c9dc5 ^ (round * 0x9e3779b1);
    for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 0x01000193);
    out += (h >>> 0).toString(16).padStart(8, "0");
  }
  return out;
}

export interface Seen {
  host: string;
  method: string;
  path: string;
  headers: Record<string, string>;
  /** The request body as it arrived. */
  body: string;
}

export interface FakeSite {
  port: number;
  origin: string;
  partner: string;
  analytics: string;
  cdn: string;
  hostRules: string;
  /** Every request the server received, in order. */
  seen: Seen[];
  /** Every JSON answer the app host gave: path with query, and the characters sent. */
  served: { path: string; text: string }[];
  /** Every signature header value the page sent: secrets that only exist at run time. */
  signatures: Set<string>;
  close: () => Promise<void>;
}

const ITEMS = [
  { id: 101, name: CONTENT.itemName, price: 84.5, tags: ["lighting", "walnut"], owner: { id: 7001, name: CONTENT.sellerName } },
  { id: 102, name: "Linen Desk Organizer", price: 23, tags: ["desk"] },
  { id: 103, name: "Cast Iron Bookend Pair", price: 41.25, tags: [] },
  { id: 104, name: "Brass Page Holder", price: 17.9, tags: ["brass", "reading"], owner: { id: 7002, name: "Teodoro Bianchi" } },
  { id: 105, name: "Felt Cable Tray", price: 12, tags: ["desk"] },
  { id: 106, name: "Oak Monitor Riser", price: 59, tags: ["oak", "desk"] },
];

function appPage(site: { port: number }, title: string, onLoad: string): string {
  const base = (host: string): string => `http://${host}:${site.port}`;
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<title>${title}</title>
<meta name="csrf-token" content="${SECRETS.csrf}">
<meta name="viewport" content="width=device-width, initial-scale=1">
</head>
<body>
<h1>${title}</h1>
<form id="coupon" method="post" action="/checkout">
  <input name="coupon" value="SPRING-SALE">
  <input name="card_number" value="${SECRETS.card}">
  <input type="hidden" name="authenticity_token" value="${SECRETS.csrf}">
  <button type="submit">Apply</button>
</form>
<script>
// The page keeps its own reference to fetch, as bundled HTTP clients do: calls through it never reach a later wrapper.
const nativeFetch = window.fetch.bind(window);
const sign = ${sign.toString()};
const cfg = window.__APP_CONFIG__ = { apiKey: "${SECRETS.apiKey}", signingKey: "${SECRETS.signingKey}", partner: "${base(HOSTS.partner)}", analytics: "${base(HOSTS.analytics)}", cdn: "${base(HOSTS.cdn)}" };
if (!localStorage.getItem("auth_token")) localStorage.setItem("auth_token", "${SECRETS.bearer}");
const csrf = () => document.querySelector('meta[name="csrf-token"]').content;
const cookie = (name) => (document.cookie.split("; ").find((c) => c.startsWith(name + "=")) || "").slice(name.length + 1);
const api = (path, opts = {}) => fetch(path, { ...opts, headers: { accept: "application/json", "x-csrf-token": csrf(), ...(opts.headers || {}) } }).then((r) => r.json());
const post = (path, body, headers = {}) => api(path, { method: "POST", headers: { "content-type": "application/json", ...headers }, body: JSON.stringify(body) });
let rpcId = 0;
window.app = {
  listItems: (page) => api("/api/items?page=" + page + "&limit=3"),
  openItem: async (id) => { const item = await api("/api/items/" + id); await api("/api/items/" + id + "/reviews?page=1"); return item; },
  search: (q, extra = "") => api("/api/search?q=" + encodeURIComponent(q) + "&page=1&sort=price" + extra),
  quote: (sku, qty) => fetch(cfg.partner + "/2/quotes", { method: "POST", headers: { "content-type": "application/json", "x-api-key": cfg.apiKey }, body: JSON.stringify({ sku, qty }) }).then((r) => r.json()),
  rpc: (method, params) => post("/rpc", { method, params, id: ++rpcId }),
  openMessage: async (id) => { const m = await api("/api/messages/" + id); await post("/api/messages/" + id + "/mark_read", {}); return m; },
  call: (method, params) => post("/api/call?method=" + method + "&rid=" + Math.random().toString(36).slice(2, 10), { params }),
  // The method both in the query (for the server's logs) and in the body (what the server reads).
  both: (method, params) => post("/api/both?method=" + method, { method, params }),
  clock: () => fetch("/api/clock", { headers: { "x-auth-token": "${SECRETS.pin}" } }).then((r) => r.text()),
  gql: (query, variables, operationName) => post("/graphql", operationName ? { operationName, query, variables } : { query, variables }),
  plainSearch: (q) => post("/search", { query: q }),
  saveSettings: (name) => new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("POST", "/account/settings");
    xhr.setRequestHeader("content-type", "application/x-www-form-urlencoded");
    xhr.setRequestHeader("x-requested-with", "XMLHttpRequest");
    xhr.onload = () => resolve(JSON.parse(xhr.responseText));
    xhr.onerror = reject;
    xhr.send(new URLSearchParams({ display_name: name, password: "${SECRETS.password}", csrf_token: csrf(), newsletter: "on" }).toString());
  }),
  upload: async (name, text, itemId) => {
    const form = new FormData();
    form.append("note", "receipt for the order");
    form.append("file", new File([text], name, { type: "text/plain" }));
    const up = await fetch("/api/upload", { method: "POST", headers: { "x-csrf-token": csrf() }, body: form }).then((r) => r.json());
    return post("/api/attachments", { upload_id: up.upload_id, item_id: itemId });
  },
  live: () => new Promise((resolve, reject) => {
    const ws = new WebSocket("ws://" + location.host + "/live?channel=prices");
    let got = 0;
    ws.onopen = () => ws.send(JSON.stringify({ type: "subscribe", channel: "prices", ticket: "${SECRETS.wsTicket}" }));
    ws.onmessage = () => { if (++got === 4) { ws.send(JSON.stringify({ type: "unsubscribe", channel: "prices" })); ws.close(); } };
    ws.onclose = () => resolve(got);
    ws.onerror = reject;
  }),
  legacy: () => Promise.all([nativeFetch("/api/items?page=1&limit=3").then((r) => r.json()), nativeFetch("/api/legacy/ping").then((r) => r.json())]).then((all) => all.length),
  refresh: async () => {
    const r = await fetch("/api/session/refresh", { method: "POST", headers: { "x-xsrf-token": cookie("XSRF-TOKEN") } }).then((x) => x.json());
    sessionStorage.setItem("access", r.access_token);
    return true;
  },
  orders: () => fetch("/api/orders?status=open", { headers: { authorization: "Bearer " + sessionStorage.getItem("access") } }).then((r) => r.json()),
  order: (id) => fetch("/api/orders/" + id, { headers: { authorization: "Bearer " + localStorage.getItem("auth_token") } }).then((r) => r.json()),
  transfer: (amount) => {
    const ts = String(Date.now());
    const body = JSON.stringify({ amount, to: "acct-2" });
    return post("/api/signed/transfer", { amount, to: "acct-2" }, { "x-timestamp": ts, "x-signature": sign(cfg.signingKey + ts + body) });
  },
  plan: () => api("/api/profile?api_key=" + cfg.apiKey + "&fields=plan"),
  user: (name) => api("/api/users/" + name),
  trpc: (id) => api("/trpc/product.byId?input=" + encodeURIComponent(JSON.stringify({ id }))),
  stream: () => new Promise((resolve) => {
    const es = new EventSource("/api/stream");
    let n = 0;
    es.addEventListener("tick", () => { if (++n === 3) { es.close(); resolve(n); } });
  }),
  pageView: () => navigator.sendBeacon(cfg.analytics + "/v1/p?writeKey=wk-public-1234", JSON.stringify({ anonymousId: "555.777", name: "Shop" })),
  icons: () => fetch(cfg.cdn + "/assets/icons.svg").then((r) => r.text()).then((t) => t.length),
  redirect: () => api("/api/go/item"),
  missing: () => fetch("/api/items/999999").then((r) => r.status),
  big: () => api("/api/export?rows=9000").then((r) => r.rows.length),
  applyCoupon: () => document.querySelector("#coupon button").click(),
};
// Background traffic the user never asked for.
setInterval(() => fetch("/api/heartbeat").then((r) => r.json()), 300);
setInterval(() => fetch("/api/telemetry/events", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ events: [{ name: "tick", at: Date.now() }] }) }), 700);
${onLoad}
</script>
</body>
</html>`;
}

function readBody(req: IncomingMessage): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    req.on("data", (c: Buffer) => chunks.push(c));
    req.on("end", () => resolve(Buffer.concat(chunks)));
    req.on("error", reject);
  });
}

export async function startFakeSite(): Promise<FakeSite> {
  const seen: Seen[] = [];
  const served: { path: string; text: string }[] = [];
  const signatures = new Set<string>();
  const sockets = new Set<Duplex>();
  let port = 0;
  const base = (host: string): string => `http://${host}:${port}`;

  const handle = async (req: IncomingMessage, res: ServerResponse): Promise<void> => {
    const host = (req.headers.host ?? "").replace(/:\d+$/, "");
    const url = new URL(req.url ?? "/", `http://${req.headers.host}`);
    const path = url.pathname;
    const method = req.method ?? "GET";
    const header = (name: string): string => String(req.headers[name] ?? "");
    const raw = method === "GET" || method === "HEAD" ? Buffer.alloc(0) : await readBody(req);
    const text = raw.toString("utf8");
    seen.push({ host, method, path: `${path}${url.search}`, headers: Object.fromEntries(Object.entries(req.headers).map(([k, v]) => [k, String(v)])), body: text });
    const json = (res: ServerResponse, status: number, body: unknown, headers: Record<string, string> = {}): void => {
      const out = JSON.stringify(body);
      if (host === HOSTS.app) served.push({ path: `${path}${url.search}`, text: out });
      res.writeHead(status, { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", ...headers });
      res.end(out);
    };
    const body = (): any => {
      try {
        return JSON.parse(text);
      } catch {
        return {};
      }
    };

    if (host === HOSTS.partner) {
      const cors = { "access-control-allow-origin": base(HOSTS.app), "access-control-allow-headers": "content-type, x-api-key", "access-control-allow-methods": "POST, OPTIONS", vary: "origin" };
      if (method === "OPTIONS") {
        res.writeHead(204, cors);
        res.end();
        return;
      }
      if (method === "POST" && path === "/2/quotes") {
        if (header("x-api-key") !== SECRETS.apiKey) return json(res, 401, { error: "bad api key" }, cors);
        const b = body();
        return json(res, 200, { quote: { id: `q_${randomBytes(6).toString("hex")}`, sku: b.sku, qty: b.qty, unit_price: 19.75, currency: "EUR" } }, cors);
      }
      return json(res, 404, { error: "not found" }, cors);
    }
    if (host === HOSTS.analytics) {
      res.writeHead(204, { "access-control-allow-origin": "*" });
      res.end();
      return;
    }
    if (host === HOSTS.cdn) {
      res.writeHead(200, { "content-type": "image/svg+xml", "access-control-allow-origin": "*" });
      res.end('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 8 8"><circle cx="4" cy="4" r="3"/></svg>');
      return;
    }
    if (host !== HOSTS.app) return json(res, 421, { error: `unknown host ${host}` });

    const cookies = [`XSRF-TOKEN=${SECRETS.xsrfCookie}; Path=/`, `sid=${SECRETS.sessionCookie}; Path=/; HttpOnly`];
    const html = (page: string): void => {
      res.writeHead(200, { "content-type": "text/html; charset=utf-8", "set-cookie": cookies, "cache-control": "no-store" });
      res.end(page);
    };
    const session = (): boolean => header("cookie").includes(`sid=${SECRETS.sessionCookie}`);

    if (method === "GET" && path === "/") return html(appPage({ port }, "Shop", 'api("/api/items?page=1&limit=3"); api("/api/categories");'));
    if (method === "POST" && path === "/checkout") {
      const form = new URLSearchParams(text);
      if (form.get("authenticity_token") !== SECRETS.csrf) return json(res, 403, { error: "csrf" });
      return html(appPage({ port }, "Checkout", 'fetch("/api/orders?status=open", { headers: { authorization: "Bearer " + localStorage.getItem("auth_token") } });'));
    }
    if (path === "/favicon.ico") {
      res.writeHead(204);
      res.end();
      return;
    }

    if (path === "/api/heartbeat") return json(res, 200, { ok: true });
    if (path === "/api/telemetry/events") {
      res.writeHead(204);
      res.end();
      return;
    }
    if (path === "/api/categories") return json(res, 200, { categories: ["lighting", "desk", "reading"] });
    if (path === "/api/legacy/ping") return json(res, 200, { pong: true });
    if (!session()) return json(res, 401, { error: "no session" });

    if (method === "GET" && path === "/api/items") {
      const page = Number(url.searchParams.get("page") ?? "1");
      const limit = Number(url.searchParams.get("limit") ?? "3");
      const items = ITEMS.slice((page - 1) * limit, page * limit);
      return json(res, 200, { items, page, total: ITEMS.length, next_page: page * limit < ITEMS.length ? page + 1 : null }, { "x-total-count": String(ITEMS.length) });
    }
    const item = /^\/api\/items\/(\d+)$/.exec(path);
    if (method === "GET" && item) {
      const found = ITEMS.find((i) => i.id === Number(item[1]));
      if (!found) return json(res, 404, { error: "no such item" });
      return json(res, 200, { ...found, description: `About the ${found.name}`, stock: found.id % 7, seller: { id: 7000 + (found.id % 3), name: CONTENT.sellerName, email: CONTENT.email } });
    }
    const reviews = /^\/api\/items\/(\d+)\/reviews$/.exec(path);
    if (method === "GET" && reviews) {
      return json(res, 200, { reviews: [{ id: Number(reviews[1]) * 10 + 1, rating: 5, text: CONTENT.reviewText, author: CONTENT.sellerName }], page: Number(url.searchParams.get("page") ?? "1") });
    }
    if (method === "GET" && /^\/api\/messages\/\d+$/.test(path)) return json(res, 200, { id: 7, subject: "Hello", unread: true });
    if (method === "POST" && /^\/api\/messages\/\d+\/mark_read$/.test(path)) return json(res, 200, { ok: true });
    if (method === "GET" && path === "/api/search") {
      const q = url.searchParams.get("q") ?? "";
      return json(res, 200, { query: q, hits: ITEMS.filter((i) => i.name.toLowerCase().includes(q.toLowerCase())).map((i) => ({ id: i.id, title: i.name })), page: 1 });
    }
    if (method === "POST" && path === "/rpc") {
      if (header("x-csrf-token") !== SECRETS.csrf) return json(res, 403, { error: "csrf" });
      const b = body();
      if (b.method === "cart.add") return json(res, 200, { id: b.id, result: { cart_id: "cart-88", count: b.params.qty } });
      if (b.method === "cart.list") return json(res, 200, { id: b.id, result: { items: [{ item_id: 101, qty: 2 }], total: 169 } });
      if (b.method === "user.profile") return json(res, 200, { id: b.id, result: { name: CONTENT.sellerName, email: CONTENT.email } });
      return json(res, 400, { error: "unknown method" });
    }
    if (method === "POST" && path === "/api/call") {
      const m = url.searchParams.get("method");
      if (m === "feed.list") return json(res, 200, { result: { feed: [{ id: "p1", subject: "Welcome" }], more: false } });
      if (m === "post.get") return json(res, 200, { result: { id: body().params?.postId, body: "<p>Hello</p>", history: [] } });
      return json(res, 400, { error: "unknown method" });
    }
    if (method === "POST" && path === "/api/both") {
      const b = body();
      if (b.method !== url.searchParams.get("method")) return json(res, 400, { error: "method mismatch" });
      if (b.method === "stock.summary") {
        const [north, harbor, south, depot] = CONTENT.warehouses;
        return json(res, 200, {
          result: {
            // Three objects whose keys are data: named by a list next to it, different in every answer, an id.
            categories: ["lighting", "desk", "reading"],
            per_category: { lighting: 3, desk: 5, reading: 1 },
            per_warehouse: b.params?.region === "north" ? { [north]: 4, [harbor]: 2 } : { [south]: 1, [harbor]: 7, [depot]: 3 },
            stores: { [CONTENT.storeId]: { open: true, city: "Lund" } },
            // And one whose keys are field names.
            totals: { units: 12, value: 310.5 },
          },
        });
      }
      return json(res, 400, { error: "unknown method" });
    }
    if (method === "GET" && path === "/api/clock") {
      if (header("x-auth-token") !== SECRETS.pin) return json(res, 401, { error: "pin" });
      served.push({ path, text: CLOCK_TEXT });
      res.writeHead(200, { "content-type": "application/json", "cache-control": "no-store" });
      res.end(CLOCK_TEXT);
      return;
    }
    if (method === "POST" && path === "/graphql") {
      const b = body();
      const q = String(b.query ?? "");
      if (/ProductList/.test(q)) return json(res, 200, { data: { products: ITEMS.slice(0, b.variables?.first ?? 2).map((i) => ({ id: String(i.id), name: i.name })) } });
      if (/AddReview/.test(q)) return json(res, 200, { data: { addReview: { id: "rev-1", rating: b.variables?.rating } } });
      if (/viewer/.test(q)) return json(res, 200, { data: { viewer: { id: "user-42", name: CONTENT.sellerName } } });
      return json(res, 400, { errors: [{ message: "unknown operation" }] });
    }
    if (method === "POST" && path === "/search") return json(res, 200, { hits: [{ objectID: "9", title: `Result for ${body().query}` }], nbHits: 1 });
    if (method === "POST" && path === "/account/settings") {
      const form = new URLSearchParams(text);
      if (form.get("csrf_token") !== SECRETS.csrf) return json(res, 403, { error: "csrf" });
      return json(res, 200, { ok: true, display_name: form.get("display_name") });
    }
    if (method === "POST" && path === "/api/upload") {
      if (!/multipart\/form-data/.test(header("content-type"))) return json(res, 415, { error: "multipart expected" });
      return json(res, 201, { upload_id: `up_${randomBytes(8).toString("hex")}`, size: raw.length });
    }
    if (method === "POST" && path === "/api/attachments") {
      const b = body();
      return json(res, 201, { attachment: { id: `att_${randomBytes(4).toString("hex")}`, upload_id: b.upload_id, item_id: b.item_id } });
    }
    if (method === "POST" && path === "/api/session/refresh") {
      if (header("x-xsrf-token") !== SECRETS.xsrfCookie) return json(res, 403, { error: "xsrf" });
      // `note` repeats a secret under a name that says nothing.
      return json(res, 200, { access_token: SECRETS.issued, expires_in: 3600, note: SECRETS.csrf });
    }
    if (method === "GET" && path === "/api/orders") {
      const auth = header("authorization");
      if (auth !== `Bearer ${SECRETS.issued}` && auth !== `Bearer ${SECRETS.bearer}`) return json(res, 401, { error: "bearer" });
      return json(res, 200, { orders: [{ id: 5001, total: 84.5, status: "open", note: CONTENT.orderNote }] });
    }
    const order = /^\/api\/orders\/(\d+)$/.exec(path);
    if (method === "GET" && order) {
      if (header("authorization") !== `Bearer ${SECRETS.bearer}`) return json(res, 401, { error: "bearer" });
      return json(res, 200, { id: Number(order[1]), total: 84.5, status: "open", lines: [{ item_id: 101, qty: 1 }], note: CONTENT.orderNote });
    }
    if (method === "POST" && path === "/api/signed/transfer") {
      const sig = header("x-signature");
      signatures.add(sig);
      if (sig !== sign(SECRETS.signingKey + header("x-timestamp") + text)) return json(res, 401, { error: "bad signature" });
      return json(res, 200, { ok: true, transfer_id: `tr_${randomBytes(4).toString("hex")}` });
    }
    if (method === "GET" && path === "/api/profile") {
      if (url.searchParams.get("api_key") !== SECRETS.apiKey) return json(res, 401, { error: "api key" });
      return json(res, 200, { name: CONTENT.sellerName, plan: "pro" });
    }
    const user = /^\/api\/users\/([a-z]+)$/.exec(path);
    if (method === "GET" && user) return json(res, 200, { handle: user[1], joined: "2021-03-04", followers: (user[1] as string).length });
    if (method === "GET" && path === "/trpc/product.byId") {
      const input = JSON.parse(url.searchParams.get("input") ?? "{}");
      return json(res, 200, { result: { data: { id: input.id, name: CONTENT.itemName } } });
    }
    if (method === "GET" && path === "/api/go/item") {
      res.writeHead(302, { location: "/api/items/101" });
      res.end();
      return;
    }
    if (method === "GET" && path === "/api/export") {
      const rows = Number(url.searchParams.get("rows") ?? "10");
      return json(res, 200, { rows: Array.from({ length: rows }, (_, i) => ({ row: i, label: `row number ${i} of the export`, ok: i % 2 === 0, ref: i % 5 === 0 ? null : `ref-${i}` })) });
    }
    if (method === "GET" && path === "/api/stream") {
      res.writeHead(200, { "content-type": "text/event-stream", "cache-control": "no-store" });
      let n = 0;
      const timer = setInterval(() => {
        res.write(`event: tick\ndata: ${JSON.stringify({ n: ++n, price: 10 + n })}\n\n`);
        if (n >= 6) {
          clearInterval(timer);
          res.end();
        }
      }, 30);
      req.on("close", () => clearInterval(timer));
      return;
    }
    return json(res, 404, { error: "not found" });
  };

  const server = createServer((req, res) => {
    handle(req, res).catch((error) => {
      if (!res.headersSent) res.writeHead(500, { "content-type": "text/plain" });
      res.end(String(error));
    });
  });
  server.on("connection", (socket) => {
    sockets.add(socket);
    socket.on("close", () => sockets.delete(socket));
  });

  // A minimal WebSocket endpoint (text frames only), enough for one subscription.
  server.on("upgrade", (req: IncomingMessage, socket: Duplex) => {
    seen.push({ host: (req.headers.host ?? "").replace(/:\d+$/, ""), method: "GET", path: req.url ?? "", headers: Object.fromEntries(Object.entries(req.headers).map(([k, v]) => [k, String(v)])), body: "" });
    const accept = createHash("sha1").update(`${req.headers["sec-websocket-key"]}258EAFA5-E914-47DA-95CA-C5AB0DC85B11`).digest("base64");
    socket.write(`HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${accept}\r\n\r\n`);
    const send = (value: unknown): void => {
      const payload = Buffer.from(JSON.stringify(value));
      const head = payload.length < 126 ? Buffer.from([0x81, payload.length]) : Buffer.from([0x81, 126, payload.length >> 8, payload.length & 0xff]);
      socket.write(Buffer.concat([head, payload]));
    };
    let buffer = Buffer.alloc(0);
    socket.on("data", (chunk: Buffer) => {
      buffer = Buffer.concat([buffer, chunk]);
      for (;;) {
        if (buffer.length < 2) return;
        const opcode = (buffer[0] as number) & 0x0f;
        let length = (buffer[1] as number) & 0x7f;
        let offset = 2;
        if (length === 126) {
          if (buffer.length < 4) return;
          length = buffer.readUInt16BE(2);
          offset = 4;
        }
        if (buffer.length < offset + 4 + length) return;
        const mask = buffer.subarray(offset, offset + 4);
        const payload = Buffer.from(buffer.subarray(offset + 4, offset + 4 + length));
        for (let i = 0; i < payload.length; i++) payload[i] = (payload[i] as number) ^ (mask[i % 4] as number);
        buffer = buffer.subarray(offset + 4 + length);
        if (opcode === 8) {
          socket.write(Buffer.from([0x88, 0]));
          socket.end();
          return;
        }
        if (opcode !== 1) continue;
        const message = JSON.parse(payload.toString("utf8"));
        if (message.type === "subscribe") {
          send({ type: "subscribed", channel: message.channel });
          send({ type: "price", sku: "SKU-1", price: 12.5 });
          send({ type: "price", sku: "SKU-2", price: 7.25 });
          // A secret repeated in a frame, under a name that says nothing.
          send({ type: "debug", echo: SECRETS.csrf });
        }
      }
    });
    socket.on("error", () => undefined);
  });

  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  port = (server.address() as AddressInfo).port;
  return {
    port,
    origin: base(HOSTS.app),
    partner: base(HOSTS.partner),
    analytics: base(HOSTS.analytics),
    cdn: base(HOSTS.cdn),
    hostRules: Object.values(HOSTS)
      .map((h) => `MAP ${h} 127.0.0.1`)
      .join(", "),
    seen,
    served,
    signatures,
    close: () =>
      new Promise<void>((resolve) => {
        for (const socket of sockets) socket.destroy();
        server.close(() => resolve());
      }),
  };
}
